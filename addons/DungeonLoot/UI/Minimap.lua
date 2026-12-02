-- DungeonLoot: LibDataBroker launcher (minimap button, Titan Panel and other broker displays).
local _, ns = ...
local MM = ns:NewModule("Minimap")

local ICON = "Interface\\Icons\\INV_Misc_Bag_10_Green"

local function FillTooltip(tt)
	tt:AddLine("Dungeon|cff33d6c4Loot|r")
	local run = ns.Tracker:GetRun()
	local state
	if run then
		state = run.state
	else
		run = ns.MainFrame.lastFinished
		state = run and "finished"
	end
	if run then
		local t = ns.Tracker:Totals(run)
		local stateText = state == "active" and "|cff4dd973active|r" or (state == "paused" and "|cfff2b840paused|r" or "|cff8c94a3finished|r")
		tt:AddDoubleLine(run.instance or "Run", stateText, 1, 1, 1)
		tt:AddDoubleLine("Time", ns.Duration(t.duration), 0.7, 0.7, 0.7, 1, 1, 1)
		tt:AddDoubleLine("Total value", ns.Money(t.total), 0.7, 0.7, 0.7, 1, 1, 1)
		tt:AddDoubleLine("  Items", ns.Money(t.items), 0.6, 0.6, 0.6, 1, 1, 1)
		if t.shared > 0 then tt:AddDoubleLine("    Disenchant (split)", ns.Money(t.shared), 0.6, 0.6, 0.6, 1, 1, 1) end
		tt:AddDoubleLine("  Grey trash", ns.Money(t.trash), 0.6, 0.6, 0.6, 1, 1, 1)
		tt:AddDoubleLine("  Coin (group)", ns.Money(t.groupCoin), 0.6, 0.6, 0.6, 1, 1, 1)
		tt:AddDoubleLine("Yours", ns.Money(t.mine), 0.7, 0.7, 0.7, 1, 1, 1)
		if t.gph then tt:AddDoubleLine("Gold per hour", ns.Money(t.gph), 0.7, 0.7, 0.7, 1, 1, 1) end
		if t.gphEach then tt:AddDoubleLine("  Per player", ns.Money(t.gphEach), 0.6, 0.6, 0.6, 1, 1, 1) end
		if state == "active" or state == "paused" then
			local pace = ns.Stats:Pace(run)
			if pace then
				tt:AddLine(" ")
				ns.Stats:FillPaceTooltip(tt, pace)
			end
		end
		local top = ns.Tracker:TopItems(run, 3)
		if #top > 0 then
			tt:AddLine(" ")
			for _, r in ipairs(top) do
				tt:AddDoubleLine(r.link, ns.Money(r.value, true))
			end
		end
	else
		tt:AddLine("No run being tracked.", 0.7, 0.7, 0.7)
	end
	if ns.settings.showCap then
		tt:AddLine(" ")
		ns.Cap:FillTooltip(tt)
	end
	tt:AddLine(" ")
	ns.Pricing:FillDataTooltip(tt, ns.settings.deValue and "Price data  |cffc78cffdisenchant value on|r" or "Price data")
	tt:AddLine(" ")
	tt:AddLine("|cff33d6c4Left-click|r toggle window   |cff33d6c4Right-click|r options", 0.8, 0.8, 0.8)
	tt:AddLine("|cff33d6c4Shift-click|r report to group", 0.8, 0.8, 0.8)
end

MM.FillTooltip = FillTooltip

function MM:UpdateText()
	if not self.obj then return end
	local run = ns.Tracker:GetRun()
	if run then
		self.obj.text = ns.Money(ns.Tracker:Totals(run).total, true)
	else
		self.obj.text = "DungeonLoot"
	end
end

function MM:OnLogin()
	local LDB = LibStub and LibStub("LibDataBroker-1.1", true)
	if not LDB then return end
	self.obj = LDB:NewDataObject("DungeonLoot", {
		type = "data source",
		label = "DungeonLoot",
		text = "DungeonLoot",
		icon = ICON,
		OnClick = function(_, button)
			if button == "RightButton" then
				ns.Options:Open()
			elseif IsShiftKeyDown() then
				ns.Report:Send(ns.Tracker:GetRun() or ns.MainFrame.lastFinished)
			else
				ns.MainFrame:Toggle()
			end
		end,
		OnTooltipShow = FillTooltip,
	})
	local DBIcon = LibStub("LibDBIcon-1.0", true)
	if DBIcon then
		DBIcon:Register("DungeonLoot", self.obj, ns.settings.minimap)
		self.icon = DBIcon
	end
	self:UpdateText()
end

function MM:SetShown(show)
	ns.settings.minimap.hide = not show
	if self.icon then
		if show then self.icon:Show("DungeonLoot") else self.icon:Hide("DungeonLoot") end
	end
end

ns:On("RUN_UPDATED", function() MM:UpdateText() end)
