-- DungeonLoot: list of saved runs.
local _, ns = ...
local HV = ns:NewModule("HistoryView")
local Theme, W = ns.Theme, ns.Widgets
local C = Theme.colors

local function RunMenu(row, run)
	W.ShowMenu(row, {
		{ text = run.instance or "Run", isTitle = true },
		{ text = "View items", func = function() ns.MainFrame:ViewRun(run) end },
		{ text = "View players", func = function() ns.MainFrame:ViewRun(run, 2) end },
		{ text = "Report to group", func = function() ns.Report:Send(run) end },
		{ text = "Print to my chat", func = function() ns.Report:Send(run, "SELF") end },
		{ text = "Reprice with current AH data", func = function() ns.Tracker:Reprice(run) end },
		{ text = "|cffff6060Delete|r", func = function()
			local dialog = StaticPopup_Show("DUNGEONLOOT_DELETE_RUN", run.instance or "Run")
			if dialog then dialog.data = run end
		end },
	})
end

local function CreateRow(list)
	local row = CreateFrame("Button", nil, list)
	row:RegisterForClicks("LeftButtonUp", "RightButtonUp")
	row.date = Theme.Text(row, "small", "LEFT")
	row.date:SetPoint("LEFT", 6, 0)
	row.date:SetWidth(78)
	row.gph = Theme.Text(row, "small", "RIGHT")
	row.gph:SetPoint("RIGHT", -4, 0)
	row.gph:SetWidth(64)
	row.total = Theme.Text(row, "normal", "RIGHT")
	row.total:SetPoint("RIGHT", row.gph, "LEFT", -4, 0)
	row.total:SetWidth(84)
	row.dur = Theme.Text(row, "small", "RIGHT")
	row.dur:SetPoint("RIGHT", row.total, "LEFT", -4, 0)
	row.dur:SetWidth(48)
	row.name = Theme.Text(row, "normal", "LEFT")
	row.name:SetPoint("LEFT", row.date, "RIGHT", 4, 0)
	row.name:SetPoint("RIGHT", row.dur, "LEFT", -4, 0)
	row:SetScript("OnClick", function(self, button)
		if button == "RightButton" then
			RunMenu(self, self.run)
		else
			ns.MainFrame:ViewRun(self.run)
		end
	end)
	row:SetScript("OnEnter", function(self)
		local run, t = self.run, self.totals
		GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
		GameTooltip:SetText(run.instance or "Run", 1, 1, 1)
		if run.difficulty and run.difficulty ~= "" then GameTooltip:AddLine(run.difficulty, 0.7, 0.7, 0.7) end
		GameTooltip:AddLine(date("%A %d %B, %H:%M", run.startTime), 0.7, 0.7, 0.7)
		local function Line(label, value) GameTooltip:AddDoubleLine(label, value, 0.7, 0.7, 0.7, 1, 1, 1) end
		local function Rate(v) return v and (ns.Money(v, true) .. "|cff8c94a3/h|r") or "-" end
		Line("Time", ns.Duration(t.duration))
		Line("Group size", tostring(t.groupSize))
		GameTooltip:AddLine(" ")
		GameTooltip:AddLine("You", 0.2, 0.84, 0.77)
		Line("  Earned", ns.Money(t.mine))
		Line("  Per hour", Rate(t.mineGph))
		if t.groupSize > 1 then
			local luck = t.luck or 0
			Line("  vs. an even split", (luck >= 0 and "|cff4dd973+" or "|cffff6060-") .. ns.MoneyPlain(math.abs(luck)) .. "|r")
			GameTooltip:AddLine(" ")
			GameTooltip:AddLine("Each player (even split)", 0.2, 0.84, 0.77)
			Line("  Share", ns.Money(t.share))
			Line("  Per hour", Rate(t.shareGph))
		end
		GameTooltip:AddLine(" ")
		GameTooltip:AddLine("Whole group", 0.2, 0.84, 0.77)
		Line("  Items", ns.Money(t.items))
		Line("  Grey trash", ns.Money(t.trash))
		Line("  Coin", ns.Money(t.groupCoin))
		GameTooltip:AddDoubleLine("  Total", ns.Money(t.total), 1, 1, 1, 1, 1, 1)
		Line("  Per hour", Rate(t.gph))
		if #t.players > 1 then
			GameTooltip:AddLine(" ")
			GameTooltip:AddLine("Loot per player", 0.2, 0.84, 0.77)
			for _, p in ipairs(t.players) do
				GameTooltip:AddDoubleLine(ns.ClassColorName(p.name, p.class), ns.Money(p.items, true), 1, 1, 1, 1, 1, 1)
			end
		end
		local top = ns.Tracker:TopItems(run, 3)
		if #top > 0 then
			GameTooltip:AddLine(" ")
			for _, r in ipairs(top) do GameTooltip:AddDoubleLine(r.link, ns.Money(r.value, true)) end
		end
		GameTooltip:AddLine(" ")
		GameTooltip:AddLine("Click to view, right-click for options", 0.2, 0.84, 0.77)
		GameTooltip:Show()
	end)
	row:SetScript("OnLeave", function() GameTooltip:Hide() end)
	return row
end

local function UpdateRow(row, run, index)
	W.DecorateRow(row, index)
	row.run = run
	local t = ns.Tracker:Totals(run)
	row.totals = t
	row.date:SetText(date("%b %d %H:%M", run.startTime or 0))
	local name = run.instance or "Run"
	if run.test then name = name .. " |cff8c94a3(test)|r" end
	if t.groupSize > 1 then name = name .. string.format(" |cff5c6170%dp|r", t.groupSize) end
	row.name:SetText(name)
	row.dur:SetText(ns.DurationShort(t.duration))
	row.total:SetText(ns.Money(t.mine, true))
	row.gph:SetText(t.shareGph and (ns.Money(t.shareGph, true) .. "|cff8c94a3/h|r") or "")
end

function HV:Create(parent)
	local f = CreateFrame("Frame", nil, parent)
	self.frame = f
	local function Head(text, point, x, width, justify)
		local fs = Theme.Text(f, "tiny", justify or "RIGHT")
		fs:SetPoint(point, x, -2)
		if width then fs:SetWidth(width) end
		fs:SetText(text)
	end
	Head("DATE", "TOPLEFT", 6, nil, "LEFT")
	Head("DUNGEON", "TOPLEFT", 88, nil, "LEFT")
	Head("EACH/H", "TOPRIGHT", -12, 64)
	Head("YOURS", "TOPRIGHT", -80, 84)
	Head("TIME", "TOPRIGHT", -168, 48)
	self.list = W.List(f, 22, CreateRow, UpdateRow)
	self.list:SetPoint("TOPLEFT", 0, -16)
	self.list:SetPoint("BOTTOMRIGHT", 0, 16)
	self.list.empty:SetText("No saved runs yet. Finished runs land here.")

	local note = Theme.Text(f, "tiny", "LEFT")
	note:SetPoint("BOTTOMLEFT", 6, 2)
	note:SetPoint("BOTTOMRIGHT", -6, 2)
	note:SetText("|cff8c94a3Yours = your loot + your coin.  Each/h = run total per hour, split evenly over the group.|r")
	return f
end

function HV:Refresh()
	if self.list then self.list:SetData(ns.db.history) end
end
