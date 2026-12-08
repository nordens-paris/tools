-- DungeonLoot: Options > AddOns > DungeonLoot (Blizzard Settings panel).
local _, ns = ...
local O = ns:NewModule("Options")

local VarType = Settings and Settings.VarType or {}
local BOOL = VarType.Boolean or "boolean"
local NUM = VarType.Number or "number"
local STR = VarType.String or "string"

local function Changed()
	ns:Fire("SETTINGS_CHANGED")
	ns:Fire("RUN_UPDATED")
end

function O:OnInit()
	if not (Settings and Settings.RegisterVerticalLayoutCategory and Settings.RegisterAddOnSetting) then return end
	local ok, err = pcall(self.Build, self)
	if not ok then geterrorhandler()(err) end
end

function O:Build()
	local s = ns.settings
	local category, layout = Settings.RegisterVerticalLayoutCategory("DungeonLoot")
	self.category = category

	local function Header(text)
		if CreateSettingsListSectionHeaderInitializer then
			layout:AddInitializer(CreateSettingsListSectionHeaderInitializer(text))
		end
	end

	self.objects = {}
	local function Setting(key, varType, label)
		local variable = "DUNGEONLOOT_" .. key
		local setting = Settings.RegisterAddOnSetting(category, variable, key, s, varType, label, ns.defaults[key])
		Settings.SetOnValueChangedCallback(variable, function()
			ns:Fire("SETTING_CHANGED", key)
			Changed()
		end)
		self.objects[key] = setting
		return setting
	end

	local function Checkbox(key, label, tooltip)
		Settings.CreateCheckbox(category, Setting(key, BOOL, label), tooltip)
	end

	local function Slider(setting, min, max, step, tooltip, format)
		local options = Settings.CreateSliderOptions(min, max, step)
		options:SetLabelFormatter(MinimalSliderWithSteppersMixin.Label.Right, format)
		Settings.CreateSlider(category, setting, options, tooltip)
	end

	local function Dropdown(key, varType, label, list, tooltip)
		Settings.CreateDropdown(category, Setting(key, varType, label), function()
			local container = Settings.CreateControlTextContainer()
			for _, o in ipairs(list) do container:Add(o.value, o.label) end
			return container:GetData()
		end, tooltip)
	end

	-- A slider over a copper setting, shown in whole gold.
	local function GoldSlider(key, label, min, max, step, tooltip)
		local setting = Settings.RegisterProxySetting(category, "DUNGEONLOOT_" .. key .. "Gold", NUM, label,
			math.floor((ns.defaults[key] or 0) / 10000),
			function() return math.floor((s[key] or 0) / 10000) end,
			function(v) s[key] = v * 10000 Changed() end)
		Slider(setting, min, max, step, tooltip, function(v) return string.format("%dg", v) end)
	end

	local function Button(label, buttonText, func, tooltip)
		if CreateSettingsButtonInitializer then
			layout:AddInitializer(CreateSettingsButtonInitializer(label, buttonText, func, tooltip, true))
		end
	end

	local function Percent(v) return string.format("%d%%", v * 100 + 0.5) end
	local function Plain(v) return tostring(v) end

	Header("Tracking")
	Checkbox("autoTrack", "Track dungeons automatically", "Start a run when you enter a dungeon and close it when the dungeon is reset, you enter another one, or you stay out too long.")
	Checkbox("trackRaids", "Also track big raids", "Track 20 and 40 player raids automatically too. Small raid instances like Upper Blackrock Spire are always tracked like dungeons.")
	Checkbox("countPushed", "Count container and quest items", "Count items that go straight into your bags (opened containers, quest items) as loot.")
	Checkbox("skipEnchantMats", "Don't count disenchanting results", "Shards, dust, essences and Nexus Crystals in a dungeon come from someone disenchanting a drop, and that drop was already counted. They show up as normal loot in chat, so they are skipped by item.")
	Slider(Setting("pauseTimeout", NUM, "Close run after leaving (minutes)"), 5, 60, 5,
		"How long you can be outside the dungeon (dying, repairing) before the run is closed.",
		function(v) return string.format("%d min", v) end)
	GoldSlider("minSaveValue", "Don't save runs worth less than", 0, 50, 1,
		"Runs below this total are not saved to History, for example a quick zone-in and out. 0 saves every run with loot.")
	Slider(Setting("historyCap", NUM, "Runs kept in History"), 50, 1000, 50,
		"The oldest runs are removed once History holds this many.", Plain)

	Header("Pricing")
	Checkbox("ahForUnbound", "Use auction prices for trade goods", "Cloth, ore, herbs, recipes and other unbound items are valued at their auction price when it beats vendor. Off: only BoE items use auction prices.")
	local SOURCES = {
		{ value = "TSM", label = "TSM" },
		{ value = "AUCTIONATOR", label = "Auctionator" },
	}
	local PRICE_SOURCES = {
		{ value = "TSM", label = "TSM" },
		{ value = "AUCTIONATOR", label = "Auctionator" },
		{ value = "NEWEST", label = "Newest data" },
	}
	Dropdown("priceSource", STR, "Auction price from", PRICE_SOURCES,
		"Where auction prices come from. If that addon is not installed or has no price for an item, the other one is used. Newest data: per item, whichever price is more recent. TSM's is when its app data was loaded (log in or /reload after the app updates). Auctionator's is the moment it updated the item this session, otherwise the time of your last scan if that scan saw it today.")
	Dropdown("suffixSource", STR, "Auction price for \"of the ...\" gear", SOURCES,
		"Random-suffix gear like \"... of the Bear\". Only this source is used for them: if it isn't installed or has no price, the vendor price is used. TSM gives every suffix of an item the same price, while Auctionator keeps a price per suffix but often from a single listing.")
	Dropdown("tsmSource", STR, "TSM price source", ns.Pricing.TSM_SOURCES, "Which TSM price is used when TSM is the source.")
	Slider(Setting("vendorMargin", NUM, "Prefer vendor unless AH is this much higher"), 0, 200, 5,
		"Use the vendor price when the auction price is only a little higher. At 30%, a 2g 50s vendor item needs to sell for more than 3g 25s before the auction price is used. 0% always takes the higher price. Press Reprice to apply it to a run you already have.",
		function(v) return string.format("%d%%", v) end)
	Checkbox("deductCut", "Take off the auction house cut (5%)", "Value auction prices at what you actually receive after the auction house keeps its 5%.")
	Slider(Setting("staleDays", NUM, "Auction data counts as stale after (days)"), 1, 21, 1,
		"Auctionator prices not seen for this long are shown dimmed and marked stale (TSM does not report an age).",
		function(v) return string.format("%d d", v) end)
	Button("Price data", "Show age", function() ns.Pricing:PrintDataAges() end,
		"Prints how old the TSM data and the last Auctionator scan are. The same shows on the Reprice button, the minimap tooltip and each item's tooltip. Type /dl prices for it too.")

	Header("Disenchanting")
	Checkbox("deValue", "Use disenchant value (an enchanter is in the group)",
		"Weapons and armor (green, blue and purple) are worth TSM's disenchant value when that is higher than both the vendor and the auction price. The vendor margin above applies here too. Needs TSM. Turning it on or off re-values the gear in the current run. Quick toggle: /dl de or the window's menu.")
	Checkbox("deSplit", "Split disenchant value evenly over the group",
		"Gear that is worth more disenchanted goes to the enchanter for mats, so its value is shared: every player gets an even part, whoever looted it. Off: it counts for whoever looted it, like other loot.")
	Button("Item rules", "Open item rules", function()
		if SettingsPanel and SettingsPanel:IsShown() then HideUIPanel(SettingsPanel) end
		ns.MainFrame:ShowRules()
	end, "Fix the price of specific items (always vendor, always auction, a fixed price, or ignore them) and choose which items always or never raise an alert. You can also right-click any item in the Run tab.")

	Header("Big drop alerts")
	Checkbox("alertEnabled", "Show an alert for valuable drops", "A toast near the top of the screen when something worth more than the threshold drops.")
	GoldSlider("alertThreshold", "Alert threshold (gold)", 1, 200, 1, "Items worth at least this much trigger an alert.")
	Dropdown("alertMinQuality", NUM, "Only alert for items of at least", {
		{ value = 0, label = "Any quality" },
		{ value = 2, label = "|cff1eff00Uncommon|r (green)" },
		{ value = 3, label = "|cff0070ddRare|r (blue)" },
		{ value = 4, label = "|cffa335eeEpic|r (purple)" },
	}, "Skip alerts for items below this quality, even when they are worth a lot (stacks of cloth, for example). Items with an \"Always alert\" rule still alert.")
	Checkbox("alertOthers", "Alert for other players' loot", "Also alert when someone else in the group loots a valuable item. These alerts are small and grey, start with the player's name, and use their class color, so they can't be mistaken for your own.")
	Checkbox("alertSound", "Sound for your loot", "Play the epic loot sound when you loot a valuable item.")
	Checkbox("alertSoundOthers", "Sound for other players' loot", "Play a quiet ping when someone else loots a valuable item.")
	Checkbox("alertInCombat", "Show alerts in combat", "Off: alerts are skipped while you are in combat.")
	Slider(Setting("alertDuration", NUM, "Alert duration (seconds)"), 3, 15, 1,
		"How long your own alerts stay on screen. Other players' alerts stay a bit over half as long.",
		function(v) return string.format("%ds", v) end)
	local moveAlerts = Settings.RegisterProxySetting(category, "DUNGEONLOOT_moveAlerts", BOOL, "Move the alerts", false,
		function() return ns.Alerts.unlocked and true or false end,
		function(v) ns.Alerts:SetUnlocked(v) end)
	Settings.CreateCheckbox(category, moveAlerts, "Shows a box where the alerts appear. Drag it, then untick this (or type /dl movealerts).")

	Header("Instance cap")
	Checkbox("showCap", "Show the instance cap", "Show how many instances count against the hourly cap, in the title bar, the mini window and the minimap tooltip. Classic rules allow 5 an hour, counted per account. Each instance counts until an hour after you leave it (zone out or log out), and going back into the same copy doesn't count again.")
	Slider(Setting("capHour", NUM, "Instances per hour"), 1, 10, 1, "The hourly limit on this server.", Plain)
	Checkbox("capWarn", "Warn in chat near the cap", "A chat message when you enter your last instance of the hour, and when you are at the cap.")
	Button("Instance log", "Reset counter", function()
		ns.Cap:Reset()
		ns.Print("instance counter reset.")
	end, "Clear the instance log if it got out of step, for example after playing on another computer without the addon.")

	Header("Pace")
	Checkbox("showPace", "Show pace against your average", "While a run is going, compare its gold per hour (each player's share) with your earlier runs of the same dungeon, like \"+18%\".")
	Slider(Setting("paceMinRuns", NUM, "Runs needed before pace is shown"), 1, 10, 1,
		"How many finished runs of a dungeon you need before its pace is shown.", Plain)

	Header("Group and guild")
	Checkbox("groupSync", "Share coin with DungeonLoot users in the group", "Group members who also run DungeonLoot send each other the coin they loot, so everyone's coin is exact instead of estimated. Uses hidden addon messages, nothing appears in chat.")
	Checkbox("versionCheck", "Tell me when a newer version is out", "Compares versions with guild and group members who run DungeonLoot and tells you once when someone has a newer one.")
	Slider(Setting("sessionGap", NUM, "New session after being away for"), 1, 12, 1,
		"Logging in after this long starts a new play session (the Session filter in Stats and /dl session). /dl session new starts one by hand.",
		function(v) return string.format("%dh", v) end)

	Header("Party report")
	Dropdown("reportChannel", STR, "Post reports to", ns.Report.CHANNELS,
		"Where the Report button posts. Auto picks instance, raid or party chat, and prints to your own chat when you are solo.")
	Slider(Setting("reportTopN", NUM, "Best drops in the report"), 0, 6, 1, "How many of the most valuable drops the report lists. They come last, cheapest first, and the best one gets a star.", Plain)
	Checkbox("reportLooters", "Include a per-player line", "Add a line with the value of the items each player looted, followed by the coin (and disenchanted gear) that is split evenly.")
	Checkbox("autoReport", "Report automatically when a run ends", "Post the report as soon as a run is closed (not when it times out).")

	Header("Mini window")
	Checkbox("showMini", "Show the mini window", "A small window that stays on screen with the current run: value, gold per hour, your share and the last drop. Drag it to move it, click it to open the main window, right-click for options.")
	Checkbox("miniHideIdle", "Hide it while no run is tracked", "Only show the mini window while a run is being tracked.")
	Slider(Setting("miniScale", NUM, "Mini window scale"), 0.7, 1.5, 0.05, "Size of the mini window.", Percent)
	Slider(Setting("miniAlpha", NUM, "Mini window background"), 0, 1, 0.05, "How solid the mini window's background is.", Percent)

	Header("Window")
	local minimap = Settings.RegisterProxySetting(category, "DUNGEONLOOT_showMinimap", BOOL, "Show minimap button", true,
		function() return not s.minimap.hide end,
		function(v) ns.Minimap:SetShown(v) end)
	Settings.CreateCheckbox(category, minimap, "Show the DungeonLoot button on the minimap.")
	Checkbox("locked", "Lock windows", "Stop the window and the mini window from being moved or resized.")
	Checkbox("openOnFinish", "Open the window when a run ends", "Show the finished run as soon as it closes.")
	Checkbox("welcome", "Show a message on every login", "Print a short \"loaded\" line on every login. Install and update messages always show.")
	local scale = Setting("scale", NUM, "Window scale")
	Slider(scale, 0.7, 1.5, 0.05, "Size of the DungeonLoot window.", Percent)
	Settings.SetOnValueChangedCallback("DUNGEONLOOT_scale", function() ns.MainFrame:ApplyScale() end)

	Header("About")
	Button("DungeonLoot v" .. ns.VERSION, "What's new", function() ns.ShowChanges() end,
		"Type /dl help in chat for all the commands.")

	Settings.RegisterAddOnCategory(category)
end

function O:Open()
	if not self.category then
		ns.Print("the options panel is not available on this client.")
		return
	end
	if InCombatLockdown() then
		ns.Print("options can't be opened in combat.")
		return
	end
	Settings.OpenToCategory(self.category:GetID())
end
