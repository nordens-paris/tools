-- DungeonLoot: main window (title bar, run header, tabs, views, footer).
local _, ns = ...
local MF = ns:NewModule("MainFrame")
local Theme, W = ns.Theme, ns.Widgets
local C = Theme.colors

local DEFAULT_W, DEFAULT_H = 480, 500

-------------------------------------------------------------------------------
-- Which run is on screen: a saved run picked from History, else the live run,
-- else the run that just finished this session.
-------------------------------------------------------------------------------

function MF:GetViewedRun()
	return self.viewRun
end

function MF:DisplayedRun()
	if self.viewRun then return self.viewRun, "saved" end
	local cur = ns.Tracker:GetRun()
	if cur then return cur, cur.state end
	if self.lastFinished then return self.lastFinished, "finished" end
	return nil, "idle"
end

function MF:ViewRun(run, tab)
	if run and run == ns.Tracker:GetRun() then run = nil end
	self.viewRun = run
	self:Show()
	self:SelectTab(tab or 1)
end

-------------------------------------------------------------------------------
-- Construction
-------------------------------------------------------------------------------

local function SavePosition(f)
	local point, _, relPoint, x, y = f:GetPoint()
	local win = ns.db.window
	win.point, win.relPoint, win.x, win.y = point, relPoint, x, y
	win.w, win.h = f:GetWidth(), f:GetHeight()
end

local function MakePill(parent)
	local pill = CreateFrame("Frame", nil, parent, "BackdropTemplate")
	Theme.Backdrop(pill, { 0, 0, 0, 0 }, C.border)
	pill:SetHeight(14)
	pill.text = Theme.Text(pill, "tiny", "CENTER")
	pill.text:SetPoint("CENTER", 0, 0)
	function pill:Set(text, color)
		self.text:SetText(text)
		self.text:SetTextColor(color[1], color[2], color[3])
		self:SetBackdropBorderColor(color[1], color[2], color[3], 0.8)
		self:SetBackdropColor(color[1], color[2], color[3], 0.12)
		self:SetWidth(self.text:GetStringWidth() + 12)
	end
	return pill
end

function MF:Build()
	if self.frame then return end
	local s = ns.settings
	local f = CreateFrame("Frame", "DungeonLootFrame", UIParent, "BackdropTemplate")
	self.frame = f
	Theme.Backdrop(f, C.bg, C.border)
	f:SetFrameStrata("MEDIUM")
	f:SetToplevel(true)
	f:SetClampedToScreen(true)
	f:SetMovable(true)
	f:SetResizable(true)
	f:EnableMouse(true)
	if f.SetResizeBounds then f:SetResizeBounds(460, 360, 1000, 1100) elseif f.SetMinResize then f:SetMinResize(460, 360) end
	local win = ns.db.window
	f:SetSize(win.w or DEFAULT_W, win.h or DEFAULT_H)
	if win.point then
		f:SetPoint(win.point, UIParent, win.relPoint or win.point, win.x or 0, win.y or 0)
	else
		f:SetPoint("CENTER", UIParent, "CENTER", 260, 40)
	end
	f:SetScale(s.scale or 1)
	f:Hide()
	tinsert(UISpecialFrames, "DungeonLootFrame")

	local topLine = Theme.Solid(f, C.accent, "ARTWORK")
	topLine:SetHeight(2)
	topLine:SetPoint("TOPLEFT", 1, -1)
	topLine:SetPoint("TOPRIGHT", -1, -1)

	-- Title bar ------------------------------------------------------------
	local title = CreateFrame("Frame", nil, f)
	title:SetPoint("TOPLEFT", 1, -3)
	title:SetPoint("TOPRIGHT", -1, -3)
	title:SetHeight(24)
	title:EnableMouse(true)
	title:RegisterForDrag("LeftButton")
	title:SetScript("OnDragStart", function() if not ns.settings.locked then f:StartMoving() end end)
	title:SetScript("OnDragStop", function() f:StopMovingOrSizing() SavePosition(f) end)

	local titleText = Theme.Text(title, "title", "LEFT")
	titleText:SetPoint("LEFT", 10, 0)
	titleText:SetText("Dungeon" .. Theme.Colorize("Loot", C.accent))

	local close = W.GlyphButton(title, "x", 20, CLOSE)
	close:SetPoint("RIGHT", -4, 0)
	close:SetScript("OnClick", function() f:Hide() end)

	local more = W.GlyphButton(title, "...", 22, "Menu")
	more:SetPoint("RIGHT", close, "LEFT", -2, 0)

	-- Instance cap, next to the menu button.
	local cap = CreateFrame("Frame", nil, title)
	cap:SetPoint("RIGHT", more, "LEFT", -8, 0)
	cap:SetSize(150, 20)
	cap.text = Theme.Text(cap, "small", "RIGHT")
	cap.text:SetPoint("RIGHT")
	cap:SetScript("OnEnter", function(c)
		GameTooltip:SetOwner(c, "ANCHOR_BOTTOM")
		GameTooltip:SetText("Instance cap", 1, 1, 1)
		ns.Cap:FillTooltip(GameTooltip)
		GameTooltip:AddLine(" ")
		GameTooltip:AddLine("Every dungeon you enter on this account counts until an hour after you leave it. Going back into the same copy (after a death or a hearth) doesn't count again.", 0.6, 0.6, 0.6, true)
		GameTooltip:Show()
	end)
	cap:SetScript("OnLeave", function() GameTooltip:Hide() end)
	self.capFrame = cap
	more:SetScript("OnClick", function(btn)
		W.ShowMenu(btn, {
			{ text = "DungeonLoot", isTitle = true },
			{ text = "Options", func = function() ns.Options:Open() end },
			{ text = "Item rules", func = function() self:ShowRules() end },
			{ text = "Disenchant value (enchanter in group)", checked = ns.settings.deValue, func = function() ns.ToggleDisenchant() end },
			{ text = ns.Alerts.unlocked and "Lock alert position" or "Move alerts", func = function() ns.Alerts:SetUnlocked(not ns.Alerts.unlocked) end },
			{ text = ns.settings.locked and "Unlock window" or "Lock window", func = function() ns.SetSetting("locked", not ns.settings.locked) end },
			{ text = "Reset window size", func = function()
				f:SetSize(DEFAULT_W, DEFAULT_H)
				SavePosition(f)
			end },
			{ text = "Add sample loot (test)", func = function() ns.Tracker:Test() end },
			{ text = "|cffff6060Clear run history|r", func = function() StaticPopup_Show("DUNGEONLOOT_CLEAR_HISTORY") end },
		})
	end)

	-- Run header -----------------------------------------------------------
	local header = CreateFrame("Frame", nil, f, "BackdropTemplate")
	Theme.Backdrop(header, C.panel, C.border)
	header:SetPoint("TOPLEFT", 8, -28)
	header:SetPoint("TOPRIGHT", -8, -28)
	header:SetHeight(72)
	self.header = header

	header.total = Theme.Text(header, "big", "RIGHT")
	header.total:SetPoint("TOPRIGHT", -10, -9)
	header.totalLabel = Theme.Text(header, "tiny", "RIGHT")
	header.totalLabel:SetPoint("TOPRIGHT", header.total, "BOTTOMRIGHT", 0, -3)

	header.name = Theme.Text(header, "header", "LEFT")
	header.name:SetPoint("TOPLEFT", 10, -9)
	header.name:SetPoint("RIGHT", header.total, "LEFT", -10, 0)

	header.pill = MakePill(header)
	header.pill:SetPoint("TOPLEFT", header.name, "BOTTOMLEFT", 0, -5)
	header.sub = Theme.Text(header, "small", "LEFT")
	header.sub:SetPoint("LEFT", header.pill, "RIGHT", 6, 0)
	header.sub:SetPoint("RIGHT", header.totalLabel, "LEFT", -8, 0)

	header.summary = Theme.Text(header, "small", "LEFT")
	header.summary:SetPoint("BOTTOMLEFT", 10, 8)
	header.summary:SetPoint("BOTTOMRIGHT", -10, 8)

	-- Tabs + list toolbar ----------------------------------------------------
	local tabBar = CreateFrame("Frame", nil, f)
	tabBar:SetPoint("TOPLEFT", header, "BOTTOMLEFT", 0, -4)
	tabBar:SetPoint("TOPRIGHT", header, "BOTTOMRIGHT", 0, -4)
	tabBar:SetHeight(24)
	local tabLine = Theme.Solid(tabBar, C.border, "BACKGROUND")
	tabLine:SetHeight(1)
	tabLine:SetPoint("BOTTOMLEFT")
	tabLine:SetPoint("BOTTOMRIGHT")

	self.tabs = {}
	local prev
	for i, label in ipairs({ "Run", "Players", "History", "Stats" }) do
		local tab = W.Tab(tabBar, label)
		if prev then tab:SetPoint("LEFT", prev, "RIGHT", 0, 0) else tab:SetPoint("BOTTOMLEFT", 0, 1) end
		tab:SetScript("OnClick", function() self:SelectTab(i) end)
		self.tabs[i] = tab
		prev = tab
	end

	local toolbar = CreateFrame("Frame", nil, tabBar)
	toolbar:SetPoint("RIGHT", 0, 1)
	toolbar:SetSize(200, 20)
	self.toolbar = toolbar
	local sortBtn = W.Button(toolbar, "Value", 52, 18)
	sortBtn:SetPoint("RIGHT", 0, 0)
	sortBtn.tooltip = "Sort by value or by time looted"
	sortBtn:SetScript("OnClick", function()
		ns.settings.sortBy = ns.settings.sortBy == "time" and "value" or "time"
		self:Refresh()
	end)
	local greyBtn = W.Button(toolbar, "Greys", 50, 18)
	greyBtn:SetPoint("RIGHT", sortBtn, "LEFT", -4, 0)
	greyBtn.tooltip = "Show grey vendor trash"
	greyBtn:SetScript("OnClick", function()
		ns.settings.hideGreys = not ns.settings.hideGreys
		self:Refresh()
	end)
	local mineBtn = W.Button(toolbar, "Mine", 46, 18)
	mineBtn:SetPoint("RIGHT", greyBtn, "LEFT", -4, 0)
	mineBtn.tooltip = "Only show loot you received"
	mineBtn:SetScript("OnClick", function()
		ns.settings.filterMine = not ns.settings.filterMine
		self:Refresh()
	end)
	self.sortBtn, self.greyBtn, self.mineBtn = sortBtn, greyBtn, mineBtn

	-- Stats tab: which period the numbers cover.
	local statsBar = CreateFrame("Frame", nil, tabBar)
	statsBar:SetPoint("RIGHT", 0, 1)
	statsBar:SetSize(200, 20)
	self.statsBar, self.periodBtns = statsBar, {}
	local right
	for i = #ns.Stats.PERIODS, 1, -1 do
		local p = ns.Stats.PERIODS[i]
		local btn = W.Button(statsBar, p.label, nil, 18)
		if right then btn:SetPoint("RIGHT", right, "LEFT", -4, 0) else btn:SetPoint("RIGHT", 0, 0) end
		btn:SetScript("OnClick", function()
			ns.settings.statsPeriod = p.value
			self:Refresh()
		end)
		btn.period = p.value
		self.periodBtns[#self.periodBtns + 1] = btn
		right = btn
	end

	-- Views ------------------------------------------------------------------
	local content = CreateFrame("Frame", nil, f)
	content:SetPoint("TOPLEFT", tabBar, "BOTTOMLEFT", 0, -4)
	content:SetPoint("BOTTOMRIGHT", f, "BOTTOMRIGHT", -8, 38)
	self.views = {
		ns.RunView:Create(content),
		ns.PlayersView:Create(content),
		ns.HistoryView:Create(content),
		ns.StatsView:Create(content),
		ns.RulesView:Create(content),
	}
	for _, v in ipairs(self.views) do
		v:SetAllPoints(content)
		v:Hide()
	end

	-- Footer -----------------------------------------------------------------
	local footer = CreateFrame("Frame", nil, f)
	footer:SetPoint("BOTTOMLEFT", 8, 8)
	footer:SetPoint("BOTTOMRIGHT", -8, 8)
	footer:SetHeight(24)
	local footLine = Theme.Solid(f, C.border, "BACKGROUND")
	footLine:SetHeight(1)
	footLine:SetPoint("BOTTOMLEFT", footer, "TOPLEFT", 0, 5)
	footLine:SetPoint("BOTTOMRIGHT", footer, "TOPRIGHT", 0, 5)

	local primary = W.Button(footer, "Start", 72, 22, true)
	primary:SetPoint("LEFT", 0, 0)
	primary:SetScript("OnClick", function()
		if self.viewRun then
			self.viewRun = nil
			self:Refresh()
			return
		end
		local run = ns.Tracker:GetRun()
		if run and (run.state == "active" or run.state == "paused") then
			ns.Tracker:Finish("manual")
		else
			ns.Tracker:ManualStart()
		end
	end)
	local split = W.Button(footer, "New run", 72, 22)
	split:SetPoint("LEFT", primary, "RIGHT", 6, 0)
	split.tooltip = "Close this run and start a fresh one"
	split.tooltipSub = "Use this if the group reset the dungeon and the addon did not notice."
	split:SetScript("OnClick", function()
		if self.viewRun then
			local run = self.viewRun
			local dialog = StaticPopup_Show("DUNGEONLOOT_DELETE_RUN", run.instance or "Run")
			if dialog then dialog.data = run end
		else
			ns.Tracker:Split()
		end
	end)
	local reprice = W.Button(footer, "Reprice", 68, 22)
	reprice:SetPoint("LEFT", split, "RIGHT", 6, 0)
	reprice.tooltip = "Revalue every item with the current TSM / Auctionator data"
	reprice.tooltipFill = function(tt)
		tt:AddLine(" ")
		ns.Pricing:FillDataTooltip(tt, "Price data")
	end
	reprice:SetScript("OnClick", function()
		ns.Tracker:Reprice((self:DisplayedRun()))
	end)
	local report = W.Button(footer, "Report", 76, 22, true)
	report:SetPoint("RIGHT", 0, 0)
	report:RegisterForClicks("LeftButtonUp", "RightButtonUp")
	report.tooltip = "Post this run to your group"
	report.tooltipSub = "Right-click to choose the channel."
	report:SetScript("OnClick", function(btn, button)
		local run = self:DisplayedRun()
		if button == "RightButton" then
			local items = { { text = "Post to...", isTitle = true } }
			for _, ch in ipairs(ns.Report.CHANNELS) do
				items[#items + 1] = { text = ch.label, func = function() ns.Report:Send(run, ch.value) end }
			end
			items[#items + 1] = { text = "Session summary", isTitle = true }
			items[#items + 1] = { text = "Post session summary", func = function() ns.Report:SendSession() end }
			items[#items + 1] = { text = "Print session summary", func = function() ns.Stats:PrintSession() end }
			W.ShowMenu(btn, items)
		elseif self.tab == 4 and ns.settings.statsPeriod == "session" then
			ns.Report:SendSession()
		else
			ns.Report:Send(run)
		end
	end)
	self.primary, self.split, self.reprice, self.report = primary, split, reprice, report

	-- Resize grip --------------------------------------------------------------
	local grip = CreateFrame("Button", nil, f)
	grip:SetSize(14, 14)
	grip:SetPoint("BOTTOMRIGHT", -1, 1)
	grip:SetNormalTexture("Interface\\ChatFrame\\UI-ChatIM-SizeGrabber-Up")
	grip:SetHighlightTexture("Interface\\ChatFrame\\UI-ChatIM-SizeGrabber-Highlight")
	grip:SetPushedTexture("Interface\\ChatFrame\\UI-ChatIM-SizeGrabber-Down")
	grip:SetScript("OnMouseDown", function() if not ns.settings.locked then f:StartSizing("BOTTOMRIGHT") end end)
	grip:SetScript("OnMouseUp", function() f:StopMovingOrSizing() SavePosition(f) end)

	-- Live updates ---------------------------------------------------------------
	local elapsed = 0
	f:SetScript("OnUpdate", function(_, dt)
		elapsed = elapsed + dt
		if elapsed >= 1 then
			elapsed = 0
			local run, state = self:DisplayedRun()
			if state == "active" or state == "paused" then
				self:RefreshHeader()
				-- Gold per hour keeps moving even without new loot.
				if self.tab == 2 then ns.PlayersView:SetRun(run) end
			else
				self:RefreshCap()
			end
		end
	end)
	f:SetScript("OnShow", function() self:Refresh() end)

	self:SelectTab(1)
end

-------------------------------------------------------------------------------
-- Refresh
-------------------------------------------------------------------------------

local STATE_PILL = {
	active = { "ACTIVE", C.active },
	paused = { "PAUSED", C.paused },
	finished = { "FINISHED", C.finished },
	saved = { "SAVED", C.accent },
	idle = { "IDLE", C.faint },
}

function MF:RefreshHeader()
	self:RefreshCap()
	local h = self.header
	local run, state = self:DisplayedRun()
	local pill = STATE_PILL[state] or STATE_PILL.idle
	h.pill:Set(pill[1], pill[2])
	if not run then
		h.name:SetText("No run")
		h.sub:SetText(ns.settings.autoTrack and "Waiting for a dungeon..." or "Auto-tracking is off")
		h.total:SetText(ns.Money(0, true))
		h.totalLabel:SetText("TOTAL VALUE")
		h.summary:SetText(ns.Pricing:HasAnyAH() and self:PriceDataText() or "|cffe6b450TSM and Auctionator not found: everything is valued at vendor price.|r")
		return
	end
	local t = ns.Tracker:Totals(run)
	h.name:SetText(run.instance or "Run")
	local sub = {}
	if state == "saved" or state == "finished" then
		sub[#sub + 1] = date("%b %d %H:%M", run.startTime)
	end
	sub[#sub + 1] = ns.Duration(t.duration)
	if run.difficulty and run.difficulty ~= "" then sub[#sub + 1] = run.difficulty end
	sub[#sub + 1] = string.format("%d drop%s", t.count, t.count == 1 and "" or "s")
	if state == "paused" and run.pausedAt then
		local left = (ns.settings.pauseTimeout or 15) * 60 - (time() - run.pausedAt)
		sub[#sub + 1] = string.format("|cffe6b450closes in %s|r", ns.DurationShort(math.max(0, left)))
	end
	if ns.settings.showPace and (state == "active" or state == "paused") then
		local pace = ns.Stats:Pace(run)
		if pace then sub[#sub + 1] = "pace " .. ns.Stats:PaceText(pace) end
	end
	h.sub:SetText(table.concat(sub, "  |cff5c6170/|r  "))
	h.total:SetText(ns.Money(t.total, true))
	h.totalLabel:SetText("YOURS " .. ns.MoneyPlain(t.mine):upper())
	-- Kept short so it fits the default width: the drop count lives in the line above.
	local sep = "  |cff5c6170|||r  "
	local parts = { "Items " .. ns.Money(t.items, true) }
	if t.shared > 0 then parts[#parts + 1] = Theme.Colorize("DE", C.de) .. " " .. ns.Money(t.shared, true) end
	if t.trash > 0 then parts[#parts + 1] = "Trash " .. ns.Money(t.trash, true) end
	if t.groupCoin > 0 then parts[#parts + 1] = "Coin " .. ns.Money(t.groupCoin, true) end
	if t.gph then parts[#parts + 1] = ns.Money(t.gph, true) .. "|cff8c94a3/h|r" end
	if t.gphEach then parts[#parts + 1] = ns.Money(t.gphEach, true) .. "|cff8c94a3/h each|r" end
	if t.pending > 0 then parts[#parts + 1] = string.format("|cffe6b450%d loading|r", t.pending) end
	h.summary:SetText(table.concat(parts, sep))
end

-- "Prices: TSM 3h ago  Auctionator 2d ago", for the header while no run is shown.
function MF:PriceDataText()
	local P, parts = ns.Pricing, {}
	if P:HasTSM() then parts[#parts + 1] = "TSM " .. P.AgeText(P:TSMDataTime()) end
	if P:HasAuctionator() then
		local t = P:AuctionatorScanTime()
		parts[#parts + 1] = "Auctionator " .. (t and P.AgeText(t) or "|cff8c94a3no scan yet|r")
	end
	if ns.settings.deValue then parts[#parts + 1] = Theme.Colorize("disenchant value on", C.de) end
	return "|cff8c94a3Prices:|r " .. table.concat(parts, "   ")
end

function MF:RefreshFooter()
	local run, state = self:DisplayedRun()
	if self.viewRun then
		self.primary:SetText("Back")
		self.primary.tooltip = "Back to the current run"
		self.split:SetText("Delete")
		self.split.tooltip, self.split.tooltipSub = "Delete this saved run", nil
	else
		local live = state == "active" or state == "paused"
		self.primary:SetText(live and "Stop" or "Start")
		self.primary.tooltip = live and "Finish this run and save it" or "Start tracking a run now"
		self.split:SetText("New run")
		self.split.tooltip = "Close this run and start a fresh one"
		self.split.tooltipSub = "Use this if the group reset the dungeon and the addon did not notice."
	end
	self.split:SetEnabled(self.viewRun ~= nil or ns.Tracker:GetRun() ~= nil)
	self.reprice:SetEnabled(run ~= nil)
	local sessionReport = self.tab == 4 and ns.settings.statsPeriod == "session"
	self.report:SetEnabled(run ~= nil or sessionReport)
	self.report.tooltip = sessionReport and "Post the session summary to your group" or "Post this run to your group"
	self.report.tooltipSub = "Right-click to choose the channel, or for the session summary."
end

function MF:RefreshToolbar()
	local s = ns.settings
	self.toolbar:SetShown(self.tab == 1)
	self.statsBar:SetShown(self.tab == 4)
	for _, btn in ipairs(self.periodBtns) do btn:SetActive(btn.period == (s.statsPeriod or "all")) end
	self.sortBtn:SetText(s.sortBy == "time" and "Time" or "Value")
	self.greyBtn:SetActive(not s.hideGreys)
	self.mineBtn:SetActive(s.filterMine)
end

function MF:Refresh()
	if not self.frame or not self.frame:IsShown() then return end
	self:RefreshHeader()
	self:RefreshFooter()
	self:RefreshToolbar()
	if self.tab == 1 then
		ns.RunView:SetRun((self:DisplayedRun()))
	elseif self.tab == 2 then
		ns.PlayersView:SetRun((self:DisplayedRun()))
	elseif self.tab == 3 then
		ns.HistoryView:Refresh()
	elseif self.tab == 4 then
		ns.StatsView:Refresh()
	else
		ns.RulesView:Refresh()
	end
end

-- Many events can arrive in one frame (a stack of loot messages); redraw once.
function MF:QueueRefresh()
	if self.queued or not self.frame or not self.frame:IsShown() then return end
	self.queued = true
	C_Timer.After(0.05, function()
		self.queued = nil
		self:Refresh()
	end)
end

function MF:SelectTab(i)
	self.tab = i
	for idx, tab in ipairs(self.tabs) do tab:SetSelected(idx == i) end
	for idx, view in ipairs(self.views) do view:SetShown(idx == i) end
	self:Refresh()
end

-- The item rules page has no tab of its own; it opens from the menu and from Options.
function MF:ShowRules()
	self:Show()
	self:SelectTab(5)
end

function MF:RefreshCap()
	if not self.capFrame then return end
	self.capFrame:SetShown(ns.settings.showCap and true or false)
	self.capFrame.text:SetText("|cff8c94a3Instances|r " .. ns.Cap:Text(true))
end

function MF:Show()
	self:Build()
	self.frame:Show()
end

function MF:Hide()
	if self.frame then self.frame:Hide() end
end

function MF:Toggle()
	self:Build()
	self.frame:SetShown(not self.frame:IsShown())
end

function MF:ApplyScale()
	if self.frame then self.frame:SetScale(ns.settings.scale or 1) end
end

-------------------------------------------------------------------------------
-- Wiring
-------------------------------------------------------------------------------

function MF:OnLogin()
	self:Build()
end

ns:On("RUN_UPDATED", function() MF:QueueRefresh() end)
ns:On("CAP_CHANGED", function() MF:QueueRefresh() end)
ns:On("RULES_CHANGED", function() MF:QueueRefresh() end)
ns:On("SETTINGS_CHANGED", function() MF:QueueRefresh() end)
ns:On("HISTORY_CHANGED", function()
	-- A deleted saved run can't stay on screen.
	if MF.viewRun then
		local found = false
		for _, r in ipairs(ns.db.history) do if r == MF.viewRun then found = true break end end
		if not found then MF.viewRun = nil end
	end
	if MF.lastFinished then
		local found = false
		for _, r in ipairs(ns.db.history) do if r == MF.lastFinished then found = true break end end
		if not found then MF.lastFinished = nil end
	end
	MF:QueueRefresh()
end)
ns:On("RUN_STARTED", function()
	MF.lastFinished = nil
	MF:QueueRefresh()
end)
ns:On("RUN_FINISHED", function(run, saved)
	MF.lastFinished = run
	if ns.settings.openOnFinish and saved and run and not run.test then MF:Show() end
	MF:QueueRefresh()
end)
