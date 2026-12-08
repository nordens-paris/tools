-- DungeonLoot: core namespace, events, saved variables, formatting and slash commands.
local ADDON, ns = ...
DungeonLoot = ns

ns.name = ADDON
ns.VERSION = (C_AddOns and C_AddOns.GetAddOnMetadata and C_AddOns.GetAddOnMetadata(ADDON, "Version")) or "1.0.0"
ns.CALLER = "DungeonLoot" -- Auctionator API caller id
ns.ACCENT = { 0.20, 0.84, 0.77 }
ns.ACCENT_HEX = "33d6c4"
ns.PREFIX = "|cff33d6c4DungeonLoot|r"

-- The modern engine can hand addons "secret" values in restricted content; never parse those.
ns.canaccess = canaccessvalue or function() return true end
ns.issecret = issecretvalue or function() return false end

-------------------------------------------------------------------------------
-- Modules, events and internal messages
-------------------------------------------------------------------------------

local modules, moduleOrder = {}, {}
function ns:NewModule(name)
	local m = { name = name }
	modules[name] = m
	moduleOrder[#moduleOrder + 1] = m
	ns[name] = m
	return m
end

local eventFrame = CreateFrame("Frame")
local eventHandlers = {}
function ns:RegisterEvent(event, fn)
	if not eventHandlers[event] then
		eventHandlers[event] = {}
		eventFrame:RegisterEvent(event)
	end
	table.insert(eventHandlers[event], fn)
end
eventFrame:SetScript("OnEvent", function(_, event, ...)
	local list = eventHandlers[event]
	if not list then return end
	for i = 1, #list do
		local ok, err = pcall(list[i], event, ...)
		if not ok then geterrorhandler()(err) end
	end
end)

local messageHandlers = {}
function ns:On(message, fn)
	messageHandlers[message] = messageHandlers[message] or {}
	table.insert(messageHandlers[message], fn)
end
function ns:Fire(message, ...)
	local list = messageHandlers[message]
	if not list then return end
	for i = 1, #list do
		local ok, err = pcall(list[i], ...)
		if not ok then geterrorhandler()(err) end
	end
end

-------------------------------------------------------------------------------
-- Saved variables
-------------------------------------------------------------------------------

ns.defaults = {
	autoTrack = true,          -- start a run automatically when entering a dungeon
	trackRaids = false,        -- also auto-track raids
	pauseTimeout = 15,         -- minutes outside the instance before the run is closed
	ahForUnbound = true,       -- price unbound trade goods (cloth, mats, recipes) with Auctionator too
	staleDays = 7,             -- Auctionator data older than this is shown as stale
	vendorMargin = 30,         -- use the AH price only when it is this many percent above vendor
	priceSource = "NEWEST",    -- auction price for most items: TSM | AUCTIONATOR | NEWEST (falls back to the other)
	suffixSource = "TSM",      -- auction price for random-suffix gear ("of the Bear"); vendor without it
	tsmSource = "dbmarket",    -- TSM price source key
	deductCut = true,          -- take the auction house's 5% cut off auction prices
	deValue = false,           -- value gear at TSM's disenchant value when that is higher (an enchanter is along)
	deSplit = true,            -- disenchanted gear belongs to the group: split its value evenly
	itemRules = {},            -- [itemID] = { price = vendor|ah|custom|ignore, custom, alert = always|never }
	rulesApplyHistory = true,  -- changing an item rule also re-values that item in saved runs
	countPushed = true,        -- count "receives item" (containers, quest items) as loot
	skipEnchantMats = true,    -- don't count shards, dust and essences (they come from disenchanting drops)
	alertEnabled = true,
	alertThreshold = 50000,    -- copper (5g)
	alertSound = true,         -- epic loot sound for your own big drops
	alertSoundOthers = true,   -- quiet ping for other players' big drops
	alertOthers = true,        -- alert for big drops other party members loot too
	alertMinQuality = 0,       -- no alerts below this item quality (0 = any)
	alertInCombat = true,      -- show alerts during combat too
	alertDuration = 7,         -- seconds your own alerts stay up (others' stay 60% as long)
	showCap = true,            -- instance cap in the window, mini window and tooltip
	capHour = 5,               -- new instances allowed per hour
	capWarn = true,            -- chat warning when you are close to the cap
	showPace = true,           -- pace against your average for this dungeon
	groupSync = true,          -- share your coin with group members who run DungeonLoot
	versionCheck = true,       -- tell me when a guild or group member has a newer version
	sessionGap = 2,            -- hours away before the next login starts a new session
	paceMinRuns = 2,           -- finished runs of a dungeon needed before pace is shown
	reportChannel = "AUTO",    -- AUTO, PARTY, INSTANCE_CHAT, RAID, SAY, GUILD, SELF
	reportTopN = 3,
	reportLooters = true,
	autoReport = false,        -- post the report automatically when a run ends
	historyCap = 500,
	minSaveValue = 0,          -- don't save runs worth less than this (copper)
	openOnFinish = false,      -- open the window when a run ends
	welcome = false,           -- "loaded" message on every login (install and update messages always show)
	locked = false,
	scale = 1,
	hideGreys = false,
	filterMine = false,
	sortBy = "value",          -- value | time
	statsPeriod = "all",       -- Stats tab: today | week | all
	showMini = false,          -- always-on mini window
	miniHideIdle = false,      -- hide the mini window while no run is tracked
	miniScale = 1,
	miniAlpha = 0.95,          -- mini window background opacity
	minimap = { hide = false },
}

local function ApplyDefaults(target, defaults)
	for k, v in pairs(defaults) do
		if target[k] == nil then
			if type(v) == "table" then
				target[k] = {}
				ApplyDefaults(target[k], v)
			else
				target[k] = v
			end
		elseif type(v) == "table" and type(target[k]) == "table" then
			ApplyDefaults(target[k], v)
		end
	end
end

-- Settings that no longer exist.
local OBSOLETE = { "capDay" }

local function InitDB()
	DungeonLootDB = DungeonLootDB or {}
	local db = DungeonLootDB
	db.settings = db.settings or {}
	-- v2: the vendor margin default went from 50% to 30%; move people still on the old default.
	if (db.version or 1) < 2 and db.settings.vendorMargin == 50 then db.settings.vendorMargin = 30 end
	-- v3: random-suffix gear moved from Auctionator to TSM by default.
	if (db.version or 1) < 3 and db.settings.suffixSource == "AUCTIONATOR" then db.settings.suffixSource = "TSM" end
	-- v4: the auction house cut is taken off by default, and disenchanting results are no longer
	-- loot (the Tracker removes them from saved runs once).
	if (db.version or 1) < 4 then
		if db.settings.deductCut == false then db.settings.deductCut = true end
		if next(db.history or {}) or next(db.chars or {}) then db.cleanEnchantMats = true end
	end
	-- v5: auction prices come from whichever of TSM and Auctionator is newer, by default.
	if (db.version or 1) < 5 and db.settings.priceSource ~= nil then db.settings.priceSource = "NEWEST" end
	db.version = 5
	ApplyDefaults(db.settings, ns.defaults)
	for _, key in ipairs(OBSOLETE) do db.settings[key] = nil end
	db.window = db.window or {}
	db.mini = db.mini or {}
	db.history = db.history or {}
	db.chars = db.chars or {}
	ns.charKey = (UnitName("player") or "?") .. "-" .. (GetRealmName() or "?")
	db.chars[ns.charKey] = db.chars[ns.charKey] or {}
	ns.db = db
	ns.settings = db.settings
	ns.char = db.chars[ns.charKey]
end

-------------------------------------------------------------------------------
-- Formatting helpers
-------------------------------------------------------------------------------

local floor = math.floor

local function Commas(n)
	if BreakUpLargeNumbers then return BreakUpLargeNumbers(n) end
	return tostring(n)
end

-- Colored money for the UI. compact drops copper above 1g and silver above 1000g.
function ns.Money(copper, compact)
	copper = floor((copper or 0) + 0.5)
	local neg = copper < 0
	if neg then copper = -copper end
	local g, s, c = floor(copper / 10000), floor(copper % 10000 / 100), copper % 100
	local out
	if g > 0 then
		if compact and g >= 1000 then
			out = string.format("|cffffd100%sg|r", Commas(g))
		elseif compact or c == 0 then
			out = string.format("|cffffd100%sg|r |cffc7c7cf%02ds|r", Commas(g), s)
		else
			out = string.format("|cffffd100%sg|r |cffc7c7cf%02ds|r |cffeda55f%02dc|r", Commas(g), s, c)
		end
	elseif s > 0 then
		out = (compact and c == 0) and string.format("|cffc7c7cf%ds|r", s)
			or string.format("|cffc7c7cf%ds|r |cffeda55f%02dc|r", s, c)
	else
		out = string.format("|cffeda55f%dc|r", c)
	end
	return neg and ("-" .. out) or out
end

-- Plain money for chat ("12g 34s", "56s 7c").
function ns.MoneyPlain(copper)
	copper = floor((copper or 0) + 0.5)
	local g, s, c = floor(copper / 10000), floor(copper % 10000 / 100), copper % 100
	if g > 0 then
		return s > 0 and string.format("%sg %ds", Commas(g), s) or string.format("%sg", Commas(g))
	elseif s > 0 then
		return c > 0 and string.format("%ds %dc", s, c) or string.format("%ds", s)
	end
	return string.format("%dc", c)
end

function ns.Duration(seconds)
	seconds = floor(math.max(0, seconds or 0))
	local h, m, s = floor(seconds / 3600), floor(seconds % 3600 / 60), seconds % 60
	if h > 0 then return string.format("%dh %02dm", h, m) end
	if m > 0 then return string.format("%dm %02ds", m, s) end
	return string.format("%ds", s)
end

function ns.DurationShort(seconds)
	seconds = floor(math.max(0, seconds or 0))
	local h, m = floor(seconds / 3600), floor(seconds % 3600 / 60)
	if h > 0 then return string.format("%dh%02dm", h, m) end
	return string.format("%dm", math.max(m, seconds > 0 and 1 or 0))
end

-- Changes a setting from outside the Options panel (slash commands, menus) so the panel shows it.
function ns.SetSetting(key, value)
	local setting = ns.Options and ns.Options.objects and ns.Options.objects[key]
	if setting and setting.SetValue then
		local ok = pcall(setting.SetValue, setting, value)
		if ok then
			ns:Fire("SETTINGS_CHANGED")
			return
		end
	end
	ns.settings[key] = value
	ns:Fire("SETTING_CHANGED", key)
	ns:Fire("SETTINGS_CHANGED")
end

-- Disenchant value on or off, from the slash command and the window menus.
function ns.ToggleDisenchant()
	local on = not ns.settings.deValue
	if on and not (ns.Pricing and ns.Pricing:HasTSM()) then
		ns.Print("disenchant values come from TSM, which is not installed.")
		return
	end
	ns.SetSetting("deValue", on)
	ns.Print(on and ("disenchant value |cff4dd973on|r: gear is worth its TSM disenchant value when that is higher"
		.. (ns.settings.deSplit and ", split evenly over the group." or "."))
		or "disenchant value |cffff6060off|r.")
end

function ns.Print(...)
	print(ns.PREFIX .. ":", ...)
end

function ns.ClassColorName(name, class)
	if not name then return "?" end
	local short = Ambiguate and Ambiguate(name, "short") or name
	local color = class and (CUSTOM_CLASS_COLORS or RAID_CLASS_COLORS)[class]
	if color then
		return string.format("|cff%02x%02x%02x%s|r", color.r * 255, color.g * 255, color.b * 255, short)
	end
	return short
end

-------------------------------------------------------------------------------
-- Slash commands
-------------------------------------------------------------------------------

local function Help()
	ns.Print("commands:")
	print("  |cff33d6c4/dl|r - toggle the window")
	print("  |cff33d6c4/dl start|r | |cff33d6c4stop|r | |cff33d6c4new|r - control the run")
	print("  |cff33d6c4/dl report|r [party|say|guild|self] - post the run")
	print("  |cff33d6c4/dl reprice|r - revalue the current run with fresh auction data")
	print("  |cff33d6c4/dl prices|r - how old the TSM and Auctionator data is")
	print("  |cff33d6c4/dl de|r - disenchant value on or off (an enchanter is in the group)")
	print("  |cff33d6c4/dl mini|r - toggle the mini window")
	print("  |cff33d6c4/dl options|r - open settings")
	print("  |cff33d6c4/dl test|r - inject sample loot to try the addon out")
	print("  |cff33d6c4/dl alerts|r - preview the big drop alerts")
	print("  |cff33d6c4/dl movealerts|r - move the big drop alerts")
	print("  |cff33d6c4/dl rules|r - item rules (fixed prices, ignored items, alerts)")
	print("  |cff33d6c4/dl cap|r - instances used this hour")
	print("  |cff33d6c4/dl session|r [report|new] - this play session's summary")
	print("  |cff33d6c4/dl who|r - who in your group has DungeonLoot")
	print("  |cff33d6c4/dl changes|r - what's new")
	print("  |cff33d6c4/dl clearhistory|r - delete all saved runs")
end

local commands = {
	[""] = function() ns.MainFrame:Toggle() end,
	show = function() ns.MainFrame:Show() end,
	hide = function() ns.MainFrame:Hide() end,
	start = function() ns.Tracker:ManualStart() end,
	stop = function() ns.Tracker:Finish("manual") end,
	new = function() ns.Tracker:Split() end,
	split = function() ns.Tracker:Split() end,
	report = function(arg) ns.Report:Send(ns.MainFrame:GetViewedRun() or ns.Tracker:GetRun(), arg ~= "" and arg:upper() or nil) end,
	reprice = function() ns.Tracker:Reprice(ns.MainFrame:GetViewedRun() or ns.Tracker:GetRun()) end,
	prices = function() ns.Pricing:PrintDataAges() end,
	de = function() ns.ToggleDisenchant() end,
	disenchant = function() ns.ToggleDisenchant() end,
	options = function() ns.Options:Open() end,
	config = function() ns.Options:Open() end,
	mini = function()
		ns.SetSetting("showMini", not ns.settings.showMini)
		ns.MiniFrame:Update()
	end,
	test = function() ns.Tracker:Test() end,
	alerts = function() ns.Alerts:Preview() end,
	movealerts = function()
		ns.Alerts:SetUnlocked(not ns.Alerts.unlocked)
		ns.Print(ns.Alerts.unlocked and "drag the box to move the alerts, then type |cff33d6c4/dl movealerts|r again to lock them."
			or "alert position locked.")
	end,
	rules = function() ns.MainFrame:ShowRules() end,
	cap = function(arg)
		if arg == "reset" then
			ns.Cap:Reset()
			ns.Print("instance counter reset.")
			return
		end
		ns.Cap:Print()
	end,
	copy = function() ns.Tracker:PrintCopyInfo() end,
	changes = function() ns.ShowChanges() end,
	session = function(arg)
		local sub, rest = (arg or ""):match("^(%S*)%s*(.-)$")
		sub = (sub or ""):lower()
		if sub == "report" then
			ns.Report:SendSession(rest ~= "" and rest:upper() or nil)
		elseif sub == "new" or sub == "reset" then
			ns.Stats:NewSession()
			ns.Print("started a new session.")
		else
			ns.Stats:PrintSession()
		end
	end,
	who = function() ns.Sync:PrintGroup() end,
	version = function() ns.Print("version " .. ns.VERSION) end,
	clearhistory = function()
		StaticPopup_Show("DUNGEONLOOT_CLEAR_HISTORY")
	end,
	help = Help,
}

SLASH_DUNGEONLOOT1 = "/dl"
SLASH_DUNGEONLOOT2 = "/dungeonloot"
SlashCmdList.DUNGEONLOOT = function(msg)
	msg = (msg or ""):gsub("^%s+", ""):gsub("%s+$", "")
	local cmd, arg = msg:match("^(%S*)%s*(.-)$")
	cmd = (cmd or ""):lower()
	local fn = commands[cmd]
	if fn then fn(arg or "") else Help() end
end

StaticPopupDialogs.DUNGEONLOOT_CLEAR_HISTORY = {
	text = "Delete all saved DungeonLoot runs? This cannot be undone.",
	button1 = YES, button2 = NO,
	OnAccept = function()
		wipe(ns.db.history)
		ns:Fire("HISTORY_CHANGED")
		ns.Print("run history cleared.")
	end,
	timeout = 0, whileDead = true, hideOnEscape = true, preferredIndex = 3,
}

StaticPopupDialogs.DUNGEONLOOT_DELETE_RUN = {
	text = "Delete the saved run \"%s\"?",
	button1 = DELETE or "Delete", button2 = CANCEL,
	OnAccept = function(_, run)
		for i, r in ipairs(ns.db.history) do
			if r == run then
				table.remove(ns.db.history, i)
				break
			end
		end
		ns:Fire("HISTORY_CHANGED")
	end,
	timeout = 0, whileDead = true, hideOnEscape = true, preferredIndex = 3,
}

function DungeonLoot_OnAddonCompartmentClick()
	ns.MainFrame:Toggle()
end

-------------------------------------------------------------------------------
-- Startup
-------------------------------------------------------------------------------

ns:RegisterEvent("ADDON_LOADED", function(_, name)
	if name ~= ADDON then return end
	InitDB()
	for _, m in ipairs(moduleOrder) do
		if m.OnInit then
			local ok, err = pcall(m.OnInit, m)
			if not ok then geterrorhandler()(err) end
		end
	end
end)

ns:RegisterEvent("PLAYER_LOGIN", function()
	for _, m in ipairs(moduleOrder) do
		if m.OnLogin then
			local ok, err = pcall(m.OnLogin, m)
			if not ok then geterrorhandler()(err) end
		end
	end
	-- First install and updates get a short hello; after that it's quiet unless turned on.
	local db = ns.db
	if not db.lastVersion then
		ns.Print(string.format("v%s installed. |cff33d6c4/dl|r opens the window, |cff33d6c4/dl help|r lists the commands, settings are in Options > AddOns > DungeonLoot.", ns.VERSION))
	elseif db.lastVersion ~= ns.VERSION then
		ns.Print(string.format("updated to v%s. See what's new with |cff33d6c4/dl changes|r.", ns.VERSION))
	elseif ns.settings.welcome then
		ns.Print(string.format("v%s loaded. |cff33d6c4/dl|r to open.", ns.VERSION))
	end
	db.lastVersion = ns.VERSION
end)
