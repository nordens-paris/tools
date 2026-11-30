-- DungeonLoot: item valuation.
-- BoP / quest items and greys are worth their vendor price. Everything a player could sell on the
-- auction house (BoE, BoU and, by default, unbound trade goods) is worth its auction price when
-- that is clearly above vendor. The auction price comes from TSM or Auctionator (see AuctionValue).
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

-- Auction price from the source the settings pick for this item, falling back to the other
-- addon when the preferred one is missing or has no price.
-- Returns price, age, hasAge, from ("TSM" | "AUCTIONATOR"); age is only known for Auctionator.
function P:AuctionValue(link, itemID)
	local s = ns.settings
	local want = P.IsSuffixItem(link) and (s.suffixSource or "AUCTIONATOR") or (s.priceSource or "TSM")
	local order = want == "TSM" and { "TSM", "AUCTIONATOR" } or { "AUCTIONATOR", "TSM" }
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

function P:IsTradeable(info)
	if info.quality == 0 then return false end
	if info.bind == BIND_PICKUP or info.bind == BIND_QUEST then return false end
	if info.bind == BIND_EQUIP or info.bind == BIND_USE then return true end
	return ns.settings.ahForUnbound and true or false
end

-- Values one unit of an item. Returns nil if item info is not available yet.
-- result = { unit, source ("ah"|"vendor"), vendor, ah, age, stale, noAH, tradeable, quality, bind, name, icon, id }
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
