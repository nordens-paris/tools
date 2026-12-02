-- DungeonLoot: small always-on window with the current run at a glance.
local _, ns = ...
local Mini = ns:NewModule("MiniFrame")
local Theme, W = ns.Theme, ns.Widgets
local C = Theme.colors

local STATE_COLOR = { active = C.active, paused = C.paused, finished = C.finished }

-- The live run, else the one that just finished this session.
local function ShownRun()
	local run = ns.Tracker:GetRun()
	if run then return run, run.state end
	local last = ns.MainFrame.lastFinished
	if last then return last, "finished" end
	return nil, "idle"
end

local function SavePosition(f)
	local point, _, relPoint, x, y = f:GetPoint()
	local pos = ns.db.mini
	pos.point, pos.relPoint, pos.x, pos.y = point, relPoint, x, y
end

local function ShowMenu(f)
	local run = ns.Tracker:GetRun()
	local live = run and (run.state == "active" or run.state == "paused")
	W.ShowMenu(f, {
		{ text = "DungeonLoot", isTitle = true },
		{ text = "Open window", func = function() ns.MainFrame:Show() end },
		{ text = "Report to group", disabled = not ShownRun(), func = function() ns.Report:Send((ShownRun())) end },
		{ text = live and "Stop run" or "Start run", func = function()
			if live then ns.Tracker:Finish("manual") else ns.Tracker:ManualStart() end
		end },
		{ text = "New run", disabled = not run, func = function() ns.Tracker:Split() end },
		{ text = "Disenchant value", checked = ns.settings.deValue, func = function() ns.ToggleDisenchant() end },
		{ text = ns.settings.locked and "Unlock position" or "Lock position", func = function() ns.SetSetting("locked", not ns.settings.locked) end },
		{ text = "Hide mini window", func = function()
			ns.SetSetting("showMini", false)
			Mini:Update()
			ns.Print("mini window hidden. |cff33d6c4/dl mini|r or Options brings it back.")
		end },
	})
end

function Mini:Build()
	if self.frame then return end
	local f = CreateFrame("Button", "DungeonLootMini", UIParent, "BackdropTemplate")
	self.frame = f
	Theme.Backdrop(f, C.bg, C.border)
	f:SetSize(230, 78)
	f:SetFrameStrata("MEDIUM")
	f:SetClampedToScreen(true)
	f:SetMovable(true)
	f:RegisterForDrag("LeftButton")
	f:RegisterForClicks("LeftButtonUp", "RightButtonUp")
	local pos = ns.db.mini
	if pos.point then
		f:SetPoint(pos.point, UIParent, pos.relPoint or pos.point, pos.x or 0, pos.y or 0)
	else
		f:SetPoint("TOPRIGHT", UIParent, "TOPRIGHT", -210, -230)
	end
	f:Hide()

	local bar = Theme.Solid(f, C.accent, "ARTWORK")
	bar:SetPoint("TOPLEFT", 1, -1)
	bar:SetPoint("BOTTOMLEFT", 1, 1)
	bar:SetWidth(2)

	f.dot = Theme.Solid(f, C.active, "ARTWORK")
	f.dot:SetSize(6, 6)
	f.dot:SetPoint("TOPLEFT", 10, -11)
	f.timer = Theme.Text(f, "small", "RIGHT")
	f.timer:SetPoint("TOPRIGHT", -8, -8)
	f.name = Theme.Text(f, "normal", "LEFT")
	f.name:SetPoint("LEFT", f.dot, "RIGHT", 6, 0)
	f.name:SetPoint("RIGHT", f.timer, "LEFT", -6, 0)

	f.total = Theme.Text(f, "header", "LEFT")
	f.total:SetPoint("TOPLEFT", 10, -24)
	f.gph = Theme.Text(f, "small", "RIGHT")
	f.gph:SetPoint("TOPRIGHT", -8, -27)

	f.gphEach = Theme.Text(f, "small", "RIGHT")
	f.gphEach:SetPoint("TOPRIGHT", -8, -45)
	f.info = Theme.Text(f, "small", "LEFT")
	f.info:SetPoint("TOPLEFT", 10, -45)
	f.info:SetPoint("RIGHT", f.gphEach, "LEFT", -6, 0)
	f.last = Theme.Text(f, "small", "LEFT")
	f.last:SetPoint("TOPLEFT", 10, -60)
	f.last:SetPoint("RIGHT", -8, 0)

	-- Optional bottom line: instance cap on the left, pace on the right.
	f.pace = Theme.Text(f, "small", "RIGHT")
	f.pace:SetPoint("TOPRIGHT", -8, -75)
	f.cap = Theme.Text(f, "small", "LEFT")
	f.cap:SetPoint("TOPLEFT", 10, -75)
	f.cap:SetPoint("RIGHT", f.pace, "LEFT", -6, 0)

	f:SetScript("OnDragStart", function(self) if not ns.settings.locked then self:StartMoving() end end)
	f:SetScript("OnDragStop", function(self) self:StopMovingOrSizing() SavePosition(self) end)
	f:SetScript("OnClick", function(self, button)
		if button == "RightButton" then
			ShowMenu(self)
		elseif IsShiftKeyDown() then
			ns.Report:Send((ShownRun()))
		else
			ns.MainFrame:Toggle()
		end
	end)
	f:SetScript("OnEnter", function(self)
		GameTooltip:SetOwner(self, "ANCHOR_BOTTOMLEFT")
		ns.Minimap.FillTooltip(GameTooltip)
		GameTooltip:Show()
	end)
	-- The cap's countdown moves even with no run.
	C_Timer.NewTicker(15, function() if f:IsShown() then Mini:RefreshFooter() end end)
	f:SetScript("OnLeave", function() GameTooltip:Hide() end)

	local elapsed = 0
	f:SetScript("OnUpdate", function(_, dt)
		elapsed = elapsed + dt
		if elapsed < 1 then return end
		elapsed = 0
		local _, state = ShownRun()
		if state == "active" or state == "paused" then Mini:Refresh() end
	end)
end

-- Bottom line: instance cap and pace. Returns whether it is shown.
function Mini:RefreshFooter()
	local f, s = self.frame, ns.settings
	local run, state = ShownRun()
	local capText = s.showCap and ("|cff8c94a3Instances|r " .. ns.Cap:Text()) or ""
	local paceText = ""
	if s.showPace and run and (state == "active" or state == "paused") then
		local p = ns.Stats:Pace(run)
		if p then paceText = "|cff8c94a3Pace|r " .. ns.Stats:PaceText(p) end
	end
	f.cap:SetText(capText)
	f.pace:SetText(paceText)
	local shown = s.showCap or s.showPace
	f:SetHeight(shown and 93 or 78)
	return shown
end

function Mini:Refresh()
	local f = self.frame
	if not f or not f:IsShown() then return end
	self:RefreshFooter()
	f:SetBackdropColor(C.bg[1], C.bg[2], C.bg[3], ns.settings.miniAlpha or C.bg[4])
	local run, state = ShownRun()
	local color = STATE_COLOR[state] or C.faint
	f.dot:SetVertexColor(color[1], color[2], color[3], 1)
	if not run then
		f.name:SetText("No run")
		f.timer:SetText("")
		f.total:SetText(ns.Money(0, true))
		f.gph:SetText("")
		f.gphEach:SetText("")
		f.info:SetText(ns.settings.autoTrack and "Waiting for a dungeon..." or "Auto-tracking is off")
		f.last:SetText("")
		return
	end
	local t = ns.Tracker:Totals(run)
	f.name:SetText(run.instance or "Run")
	f.timer:SetText(ns.Duration(t.duration))
	f.total:SetText(ns.Money(t.total, true))
	f.gph:SetText(t.gph and (ns.Money(t.gph, true) .. "|cff8c94a3/h|r") or "")
	f.gphEach:SetText(t.gphEach and (ns.Money(t.gphEach, true) .. "|cff8c94a3/h each|r") or "")

	local info
	if state == "paused" and run.pausedAt then
		local left = (ns.settings.pauseTimeout or 15) * 60 - (time() - run.pausedAt)
		info = string.format("|cffe6b450Paused, closes in %s|r", ns.DurationShort(math.max(0, left)))
	else
		info = string.format("Yours %s   |cff8c94a3%d drops|r", ns.Money(t.mine, true), t.count)
	end
	f.info:SetText(info)

	local rec = run.items[#run.items]
	if rec then
		local value = rec.pending and "|cff5c6170...|r" or ns.Money(rec.value or 0, true)
		local qty = (rec.qty or 1) > 1 and (" x" .. rec.qty) or ""
		f.last:SetText("|cff8c94a3Last|r " .. (rec.link or "?"):gsub("[%[%]]", "") .. qty .. "  " .. value)
	else
		f.last:SetText("|cff8c94a3No loot yet|r")
	end
end

function Mini:Update()
	self:Build()
	local s = ns.settings
	local show = s.showMini and not (s.miniHideIdle and not ns.Tracker:GetRun())
	self.frame:SetScale(s.miniScale or 1)
	self.frame:SetShown(show and true or false)
	self:Refresh()
end

function Mini:OnLogin()
	self:Update()
end

-- Many loot messages can arrive at once; redraw once.
local queued
local function Queue()
	if queued then return end
	queued = true
	C_Timer.After(0.05, function()
		queued = nil
		Mini:Update()
	end)
end

ns:On("RUN_UPDATED", Queue)
ns:On("RUN_STARTED", Queue)
ns:On("RUN_FINISHED", Queue)
ns:On("HISTORY_CHANGED", Queue)
ns:On("SETTINGS_CHANGED", Queue)
ns:On("CAP_CHANGED", Queue)
