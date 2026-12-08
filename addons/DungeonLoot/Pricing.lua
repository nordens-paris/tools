-- DungeonLoot: item valuation.
-- BoP / quest items and greys are worth their vendor price. Everything a player could sell on the
-- auction house (BoE, BoU and, by default, unbound trade goods) is worth its auction price when
-- that is clearly above vendor. The auction price comes from TSM or Auctionator (see AuctionValue).
-- Optionally, gear is worth its TSM disenchant value when that is higher still (see Evaluate).
local _, ns = ...
local P = ns:NewModule("Pricing")

local GetItemInfo = (C_Item and C_Item.GetItemInfo) or GetItemInfo
local GetItemInfoInstant = (C_Item and C_Item.GetItemInfoInstant) or GetItemInfoInstant

local BIND_NONE, BIND_PICKUP, BIND_EQUIP, BIND_USE, BIND_QUEST = 0, 1, 2, 3, 4
local AH_CUT = 0.05 -- the auction house keeps 5% of the sale
P.BIND_LABEL = { [0] = "Unbound", [1] = "BoP", [2] = "BoE", [3] = "BoU", [4] = "Quest" }

local function API()
	local api = Auctionator and Auctionator.API and Auctionator.API.v1
	return api and api.GetAuctionPriceByItemID and api or nil
end

function P:HasAuctionator()
	return API() ~= nil
end

local function TSM()
	return TSM_API and TSM_API.GetCustomPriceValue and TSM_API.ToItemString and TSM_API or nil
end

function P:HasTSM()
	return TSM() ~= nil
end

function P:HasAnyAH()
	return API() ~= nil or TSM() ~= nil
end

P.SOURCE_LABEL = { TSM = "TSM", AUCTIONATOR = "Auctionator" }
P.TSM_SOURCES = {
	{ value = "dbmarket", label = "Market value (DBMarket)" },
	{ value = "dbminbuyout", label = "Min buyout (DBMinBuyout)" },
	{ value = "dbhistorical", label = "Historical (DBHistorical)" },
	{ value = "dbregionmarketavg", label = "Region market avg (DBRegionMarketAvg)" },
}

-- Random-suffix gear ("... of the Bear"): the suffix id in the link is not 0.
function P.IsSuffixItem(link)
	if type(link) ~= "string" then return false end
	local suffix = tonumber(link:match("item:%-?%d*:%-?%d*:%-?%d*:%-?%d*:%-?%d*:%-?%d*:(%-?%d+)"))
	return suffix ~= nil and suffix ~= 0
end

-- TSM price for the item from the chosen TSM price source, or nil.
function P:TSMPrice(link)
	local api = TSM()
	if not api or type(link) ~= "string" then return nil end
	local okStr, itemString = pcall(api.ToItemString, link)
	if not (okStr and itemString) then return nil end
	local ok, value = pcall(api.GetCustomPriceValue, ns.settings.tsmSource or "dbmarket", itemString)
	if ok and type(value) == "number" and value > 0 then return value end
	return nil
end

function P.ItemID(link)
	if type(link) ~= "string" then return nil end
	return tonumber(link:match("item:(%d+)"))
end

-- Returns a table describing the item, or nil while the client has not cached it yet.
function P:Info(link)
	local name, _, quality, _, _, _, _, _, _, icon, sell, classID, _, bind = GetItemInfo(link)
	if not name then return nil end
	return {
		name = name, quality = quality or 1, icon = icon, sell = sell or 0,
		classID = classID, bind = bind or BIND_NONE, id = P.ItemID(link),
	}
end

function P:Icon(link)
	local _, _, _, _, icon = GetItemInfoInstant(link)
	return icon
end

-- Auctionator price and days since it was last seen (nil age when unknown or older than 21 days).
function P:AuctionPrice(link, itemID)
	local api = API()
	if not api then return nil end
	local ok, price = false, nil
	if api.GetAuctionPriceByItemLink and type(link) == "string" then
		ok, price = pcall(api.GetAuctionPriceByItemLink, ns.CALLER, link)
	end
	if not (ok and type(price) == "number") and itemID then
		ok, price = pcall(api.GetAuctionPriceByItemID, ns.CALLER, itemID)
	end
	if not (ok and type(price) == "number" and price > 0) then return nil end
	local age, hasAge = nil, false
	if api.GetAuctionAgeByItemID and itemID then
		hasAge = true
		local okAge, a = pcall(api.GetAuctionAgeByItemID, ns.CALLER, itemID)
		if okAge and type(a) == "number" then age = a end
	end
	return price, age, hasAge
end

local DAY = 86400

-- Exact times Auctionator updated an item's price this session (scans and single searches), by
-- item id. Auctionator itself only keeps the day it last saw an item.
local seenAt = {}
function P:HookAuctionator()
	local db = Auctionator and Auctionator.Database
	if self.auctionatorHooked or type(db) ~= "table" or type(db.SetPrice) ~= "function" or not hooksecurefunc then return end
	self.auctionatorHooked = true
	hooksecurefunc(db, "SetPrice", function(_, dbKey)
		local id = tonumber(tostring(dbKey):match("^%a*:?(%d+)"))
		if id then seenAt[id] = time() end
	end)
end

function P:OnLogin()
	self:HookAuctionator()
end

-- When Auctionator's price for an item is from, as close as it can be told:
--   updated this session: that exact moment;
--   seen today, and its newest scan was today: that scan's time;
--   otherwise: the start of the day it was last seen.
-- nil when Auctionator has no age for it (never seen, or not in the last 21 days).
function P:AuctionatorItemTime(itemID, age)
	if itemID and seenAt[itemID] then return seenAt[itemID] end
	if not age then return nil end
	local now = time()
	local day0 = (Auctionator and Auctionator.Constants and Auctionator.Constants.SCAN_DAY_0) or nil
	local dayStart
	if day0 then
		dayStart = day0 + (math.floor((now - day0) / DAY) - age) * DAY
	else
		local t = date("*t", now)
		dayStart = time({ year = t.year, month = t.month, day = t.day, hour = 0 }) - age * DAY
	end
	if age == 0 then
		local scan = self:AuctionatorScanTime()
		if scan and scan >= dayStart then return scan end
	end
	return dayStart
end

-- "Newest data": per item, Auctionator when its price is at least as recent as TSM's data, TSM
-- otherwise. TSM's time is when the app last downloaded its data; Auctionator's is the best guess
-- above. On a tie Auctionator wins, as it is your own scan of your own auction house. Without a
-- TSM time, Auctionator wins unless its price is stale.
function P:NewestFirst(link, itemID)
	local price, age = self:AuctionPrice(link, itemID)
	local seen = price and self:AuctionatorItemTime(itemID, age)
	if not seen then return { "TSM", "AUCTIONATOR" } end
	local tsmTime = self:TSMDataTime()
	if tsmTime then
		return seen >= tsmTime and { "AUCTIONATOR", "TSM" } or { "TSM", "AUCTIONATOR" }
	end
	return age and age <= (ns.settings.staleDays or 7) and { "AUCTIONATOR", "TSM" } or { "TSM", "AUCTIONATOR" }
end

-- Auction price from the source the settings pick for this item. Most items fall back to the
-- other addon when the preferred one is missing or has no price. Random-suffix gear only uses its
-- own source: without it the item is valued at vendor price.
-- Returns price, age, hasAge, from ("TSM" | "AUCTIONATOR"); age is only known for Auctionator.
function P:AuctionValue(link, itemID)
	local s = ns.settings
	local order
	if P.IsSuffixItem(link) then
		order = { s.suffixSource == "AUCTIONATOR" and "AUCTIONATOR" or "TSM" }
	elseif s.priceSource == "NEWEST" then
		order = self:NewestFirst(link, itemID)
	else
		order = (s.priceSource or "TSM") == "TSM" and { "TSM", "AUCTIONATOR" } or { "AUCTIONATOR", "TSM" }
	end
	for _, src in ipairs(order) do
		if src == "TSM" then
			local price = self:TSMPrice(link)
			if price then return price, nil, false, "TSM" end
		else
			local price, age, hasAge = self:AuctionPrice(link, itemID)
			if price then return price, age, hasAge, "AUCTIONATOR" end
		end
	end
	return nil
end

-- Gear that an enchanter can disenchant: green, blue and purple weapons and armor.
local DISENCHANTABLE = { [2] = true, [4] = true }
function P.CanDisenchant(info)
	return info and DISENCHANTABLE[info.classID] and info.quality >= 2 and info.quality <= 4 or false
end

-- Enchanting materials: dust, essences, shards and Nexus Crystals. They come from disenchanting
-- (the enchanter "receives loot" just like from a mob), so the gear was already counted once.
local ENCHANT_MATS = {
	[10940] = true, [11083] = true, [11137] = true, [11176] = true, [16204] = true, -- dust
	[10938] = true, [10939] = true, [10998] = true, [11082] = true, [11134] = true, -- essences
	[11135] = true, [11174] = true, [11175] = true, [16202] = true, [16203] = true,
	[10978] = true, [11084] = true, [11138] = true, [11139] = true, [11177] = true, -- shards
	[11178] = true, [14343] = true, [14344] = true, [20725] = true,                 -- + Nexus Crystal
}
local TRADEGOODS, ENCHANTING = 7, 12

function P.IsEnchantMat(link)
	local id = P.ItemID(link)
	if not id then return false end
	if ENCHANT_MATS[id] then return true end
	local _, _, _, _, _, classID, subclassID = GetItemInfoInstant(id)
	return classID == TRADEGOODS and subclassID == ENCHANTING
end

-- TSM's disenchant value (its "Destroy" price: the mats you'd get, at their market value), or nil.
function P:DisenchantValue(info)
	local api = TSM()
	if not (api and info and info.id and P.CanDisenchant(info)) then return nil end
	local okStr, itemString = pcall(api.ToItemString, "item:" .. info.id)
	if not (okStr and itemString) then return nil end
	local ok, value = pcall(api.GetCustomPriceValue, "Destroy", itemString)
	if ok and type(value) == "number" and value > 0 then return math.floor(value) end
	return nil
end

-------------------------------------------------------------------------------
-- How old the price data is
-------------------------------------------------------------------------------

-- TSM keeps no public "last updated" for its AuctionDB, but its app data passes through
-- TSM_APPHELPER_LOAD_DATA when TradeSkillMaster_AppHelper loads, and each block starts with the
-- time it was downloaded. DungeonLoot loads after TSM (OptionalDeps) and before the AppHelper, so
-- the hook is in place in time.
local tsmTimes = {} -- realm ("PvP-Alliance") -> newest download time of its auction data
if type(TSM_APPHELPER_LOAD_DATA) == "function" and hooksecurefunc then
	hooksecurefunc("TSM_APPHELPER_LOAD_DATA", function(tag, realm, data)
		if type(tag) ~= "string" or type(realm) ~= "string" or type(data) ~= "string" then return end
		if not tag:find("^AUCTIONDB_") or tag:find("REGION") or tag:find("HISTORICAL") then return end
		local t = tonumber(data:sub(1, 80):match("downloadTime=(%d+)"))
		if t and t > (tsmTimes[realm] or 0) then tsmTimes[realm] = t end
	end)
end

-- When TSM's realm auction data was made, or nil when unknown.
function P:TSMDataTime()
	if not TSM() then return nil end
	local faction = UnitFactionGroup and UnitFactionGroup("player")
	local best, any
	for realm, t in pairs(tsmTimes) do
		if faction and realm:sub(-#faction - 1) == "-" .. faction then best = math.max(best or 0, t) end
		any = math.max(any or 0, t)
	end
	return best or any
end

-- Auctionator's newest complete scan, or nil. It has two kinds, and both record the lowest price of
-- every item: the scan it runs when you open the auction house (or press Scan), and the heavier
-- "Full Scan" button (every single listing, at most once per 15 minutes).
function P:AuctionatorScanTime()
	if not API() then return nil end
	local s = (Auctionator and Auctionator.SavedState) or AUCTIONATOR_SAVEDVARS
	if type(s) ~= "table" then return nil end
	local t = math.max(tonumber(s.TimeOfLastGetAllScan) or 0, tonumber(s.TimeOfLastReplicateScan) or 0,
		tonumber(s.TimeOfLastBrowseScan) or 0)
	return t > 0 and t or nil
end

-- "3h ago", colored green under a day, yellow under three days, red after that.
function P.AgeText(t)
	if not t then return "|cff8c94a3unknown|r" end
	local age = math.max(0, time() - t)
	local color = age < 86400 and "4dd973" or age < 3 * 86400 and "e6b450" or "ff6060"
	return string.format("|cff%s%s ago|r", color, ns.DurationShort(age))
end

-- Adds a line per installed price addon with the age of its data.
function P:FillDataTooltip(tt, header)
	if header then tt:AddLine(header, 0.2, 0.84, 0.77) end
	if TSM() then
		tt:AddDoubleLine("  TSM data", P.AgeText(self:TSMDataTime()), 0.7, 0.7, 0.7)
	end
	if API() then
		local t = self:AuctionatorScanTime()
		tt:AddDoubleLine("  Auctionator scan", t and P.AgeText(t) or "|cff8c94a3never|r", 0.7, 0.7, 0.7)
	end
	if not TSM() and not API() then
		tt:AddLine("  TSM and Auctionator not found: vendor prices only.", 0.9, 0.7, 0.3)
	end
end

-- The same as chat lines, for /dl prices.
function P:PrintDataAges()
	local parts = {}
	if TSM() then parts[#parts + 1] = "TSM data " .. P.AgeText(self:TSMDataTime()) end
	if API() then
		local t = self:AuctionatorScanTime()
		parts[#parts + 1] = "Auctionator scan " .. (t and P.AgeText(t) or "never")
	end
	ns.Print(#parts > 0 and ("price data: " .. table.concat(parts, ", ") .. ".")
		or "TSM and Auctionator not found, everything is valued at vendor price.")
end

function P:IsTradeable(info)
	if info.quality == 0 then return false end
	if info.bind == BIND_PICKUP or info.bind == BIND_QUEST then return false end
	if info.bind == BIND_EQUIP or info.bind == BIND_USE then return true end
	return ns.settings.ahForUnbound and true or false
end

-- Values one unit of an item. Returns nil if item info is not available yet.
-- result = { unit, source ("ah"|"vendor"|"de"|"custom"|"ignored"), vendor, ah, de, age, stale, noAH,
--            tradeable, quality, bind, name, icon, id }
function P:Evaluate(link)
	local info = self:Info(link)
	if not info then return nil end
	local r = {
		vendor = info.sell, quality = info.quality, bind = info.bind, name = info.name,
		icon = info.icon, id = info.id, classID = info.classID,
	}
	r.tradeable = self:IsTradeable(info)
	r.unit, r.source = info.sell, "vendor"
	local rule = self:GetRule(info.id)
	r.rule = rule and rule.price or nil
	if rule and rule.price == "ignore" then
		r.unit, r.source, r.ignored = 0, "ignored", true
		return r
	elseif rule and rule.price == "custom" then
		r.unit, r.source = rule.custom or 0, "custom"
		return r
	end
	local wantAH = (rule and rule.price == "ah") or (r.tradeable and not (rule and rule.price == "vendor"))
	if wantAH then
		local ah, age, hasAge, from = self:AuctionValue(link, info.id)
		if ah and ns.settings.deductCut then ah = math.floor(ah * (1 - AH_CUT)) end
		r.ah, r.age, r.ahFrom = ah, age, from
		if not ah then
			r.noAH = true
		else
			if hasAge and (age == nil or age > (ns.settings.staleDays or 7)) then r.stale = true end
			-- Only take the AH price when it beats vendor by a real margin; a few silver more on
			-- the AH isn't worth the cut, the deposit and the wait. An "auction" item rule skips this.
			local margin = (rule and rule.price == "ah") and 0 or (ns.settings.vendorMargin or 0) / 100
			if ah > info.sell * (1 + margin) then
				r.unit, r.source = ah, "ah"
			elseif ah > info.sell then
				r.closeToVendor = true
			end
		end
	end
	-- With an enchanter in the group, gear can be worth more as disenchanting mats. Takes the
	-- same vendor margin as auction prices, and only wins when it beats the auction price too.
	-- An item rule ("always vendor", "always auction") keeps its own price.
	if ns.settings.deValue and not (rule and rule.price) then
		local de = self:DisenchantValue(info)
		if de and ns.settings.deductCut then de = math.floor(de * (1 - AH_CUT)) end
		r.de = de
		if de and de > r.unit and de > info.sell * (1 + (ns.settings.vendorMargin or 0) / 100) then
			r.unit, r.source, r.closeToVendor, r.stale = de, "de", nil, nil
		end
	end
	return r
end

-------------------------------------------------------------------------------
-- Item rules: per-item price overrides and alert choices, set from the item's right-click menu.
-- settings.itemRules[itemID] = { price = "vendor"|"ah"|"custom"|"ignore", custom = copper,
--                                alert = "always"|"never", name = "..." }
-------------------------------------------------------------------------------

function P:GetRule(id)
	local rules = ns.settings.itemRules
	return id and rules and rules[id] or nil
end

-- Changes one field of an item's rule; a rule with nothing left in it is removed.
function P:SetRule(id, field, value, name)
	if not id then return end
	local rules = ns.settings.itemRules
	local rule = rules[id] or {}
	rule[field] = value
	if field == "price" and value ~= "custom" then rule.custom = nil end
	rule.name = name or rule.name
	if not rule.price and not rule.alert then
		rules[id] = nil
	else
		rules[id] = rule
	end
	ns:Fire("RULES_CHANGED", id)
end

function P:DescribeRule(rule)
	if not rule then return nil end
	local parts = {}
	if rule.price == "vendor" then parts[#parts + 1] = "always vendor"
	elseif rule.price == "ah" then parts[#parts + 1] = "always auction"
	elseif rule.price == "custom" then parts[#parts + 1] = "fixed " .. ns.Money(rule.custom or 0, true)
	elseif rule.price == "ignore" then parts[#parts + 1] = "|cffff6060ignored|r" end
	if rule.alert == "always" then parts[#parts + 1] = "always alert"
	elseif rule.alert == "never" then parts[#parts + 1] = "never alert" end
	return table.concat(parts, ", ")
end

-------------------------------------------------------------------------------
-- Waiting for uncached items
-------------------------------------------------------------------------------

local waiting = {} -- itemID -> { callbacks }

function P:WhenReady(link, callback)
	if self:Info(link) then
		callback()
		return
	end
	local id = P.ItemID(link)
	if not id then return end
	if waiting[id] then
		table.insert(waiting[id], callback)
		return
	end
	waiting[id] = { callback }
	if C_Item and C_Item.RequestLoadItemDataByID then
		C_Item.RequestLoadItemDataByID(id)
	end
	-- The info event can fail or never come (server hiccup); look again a few times.
	local tries = 0
	local function Retry()
		local list = waiting[id]
		if not list then return end
		tries = tries + 1
		if P:Info(link) then
			waiting[id] = nil
			for _, cb in ipairs(list) do
				local ok, err = pcall(cb)
				if not ok then geterrorhandler()(err) end
			end
		elseif tries < 6 then
			if C_Item and C_Item.RequestLoadItemDataByID then C_Item.RequestLoadItemDataByID(id) end
			C_Timer.After(tries * 2, Retry)
		end
	end
	C_Timer.After(2, Retry)
end

ns:RegisterEvent("GET_ITEM_INFO_RECEIVED", function(_, itemID, success)
	local list = itemID and waiting[itemID]
	if not list then return end
	if success == false then return end -- leave it to the retries
	waiting[itemID] = nil
	for _, cb in ipairs(list) do
		local ok, err = pcall(cb)
		if not ok then geterrorhandler()(err) end
	end
end)
