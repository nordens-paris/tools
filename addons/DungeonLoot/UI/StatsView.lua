-- DungeonLoot: per-dungeon statistics, normalized to you and to each player's even share.
local _, ns = ...
local SV = ns:NewModule("StatsView")
local Theme, W = ns.Theme, ns.Widgets
local C = Theme.colors

local function CreateRow(list)
	local row = CreateFrame("Button", nil, list)
	row.each = Theme.Text(row, "normal", "RIGHT")
	row.each:SetPoint("RIGHT", -4, 0)
	row.each:SetWidth(60)
	row.youH = Theme.Text(row, "small", "RIGHT")
	row.youH:SetPoint("RIGHT", row.each, "LEFT", -4, 0)
	row.youH:SetWidth(60)
	row.mine = Theme.Text(row, "small", "RIGHT")
	row.mine:SetPoint("RIGHT", row.youH, "LEFT", -4, 0)
	row.mine:SetWidth(66)
	row.time = Theme.Text(row, "small", "RIGHT")
	row.time:SetPoint("RIGHT", row.mine, "LEFT", -4, 0)
	row.time:SetWidth(44)
	row.runs = Theme.Text(row, "small", "RIGHT")
	row.runs:SetPoint("RIGHT", row.time, "LEFT", -4, 0)
	row.runs:SetWidth(30)
	row.name = Theme.Text(row, "normal", "LEFT")
	row.name:SetPoint("LEFT", 6, 0)
	row.name:SetPoint("RIGHT", row.runs, "LEFT", -4, 0)
	row:SetScript("OnEnter", function(self)
		local e = self.entry
		GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
		GameTooltip:SetText(e.name, 1, 1, 1)
		ns.Stats:FillTooltip(GameTooltip, e)
		if e.bestRun then
			GameTooltip:AddLine(" ")
			GameTooltip:AddLine("Click to open the best run", 0.2, 0.84, 0.77)
		end
		GameTooltip:Show()
	end)
	row:SetScript("OnLeave", function() GameTooltip:Hide() end)
	row:SetScript("OnClick", function(self)
		if self.entry and self.entry.bestRun then ns.MainFrame:ViewRun(self.entry.bestRun) end
	end)
	return row
end

local function UpdateRow(row, e, index)
	W.DecorateRow(row, index)
	row.entry = e
	row.name:SetText(e.name)
	row.runs:SetText(tostring(e.runs))
	row.time:SetText(ns.DurationShort(e.avgTime))
	row.mine:SetText(ns.Money(e.avgMine, true))
	-- The column headers already say "/H"; the suffix made bigger amounts overflow the column.
	row.youH:SetText(e.mineGph and ns.Money(e.mineGph, true) or "|cff5c6170-|r")
	row.each:SetText(e.shareGph and ns.Money(e.shareGph, true) or "|cff5c6170-|r")
end

function SV:Create(parent)
	local f = CreateFrame("Frame", nil, parent)
	self.frame = f

	local card = CreateFrame("Button", nil, f, "BackdropTemplate")
	Theme.Backdrop(card, C.panel, C.border)
	card:SetPoint("TOPLEFT", 0, 0)
	card:SetPoint("TOPRIGHT", 0, 0)
	card:SetHeight(46)
	card:SetScript("OnEnter", function(c)
		local stats = ns.Stats:Get()
		if stats.overall.runs == 0 then return end
		GameTooltip:SetOwner(c, "ANCHOR_BOTTOM")
		GameTooltip:SetText("All dungeons", 1, 1, 1)
		ns.Stats:FillTooltip(GameTooltip, stats.overall)
		GameTooltip:Show()
	end)
	card:SetScript("OnLeave", function() GameTooltip:Hide() end)
	self.cells = {}
	for i, label in ipairs({ "RUNS", "TIME", "YOUR GOLD", "YOU / HOUR", "EACH / HOUR" }) do
		local cell = CreateFrame("Frame", nil, card)
		cell.label = Theme.Text(cell, "tiny", "CENTER")
		cell.label:SetPoint("TOP", 0, -7)
		cell.label:SetText(label)
		cell.value = Theme.Text(cell, "header", "CENTER")
		cell.value:SetPoint("BOTTOM", 0, 7)
		self.cells[i] = cell
	end
	card:SetScript("OnSizeChanged", function(c, w)
		local cw = w / #self.cells
		for i, cell in ipairs(self.cells) do
			cell:ClearAllPoints()
			cell:SetPoint("TOPLEFT", c, "TOPLEFT", (i - 1) * cw, 0)
			cell:SetSize(cw, c:GetHeight())
		end
	end)

	local function Head(text, x, width, justify)
		local fs = Theme.Text(f, "tiny", justify or "RIGHT")
		if justify == "LEFT" then
			fs:SetPoint("TOPLEFT", x, -54)
		else
			fs:SetPoint("TOPRIGHT", x, -54)
		end
		if width then fs:SetWidth(width) end
		fs:SetText(text)
	end
	Head("DUNGEON", 6, nil, "LEFT")
	Head("EACH/H", -12, 60)
	Head("YOU/H", -76, 60)
	Head("YOU/RUN", -140, 66)
	Head("TIME", -210, 44)
	Head("RUNS", -258, 30)

	self.list = W.List(f, 22, CreateRow, UpdateRow)
	self.list:SetPoint("TOPLEFT", 0, -68)
	self.list:SetPoint("BOTTOMRIGHT", 0, 16)

	local note = Theme.Text(f, "tiny", "LEFT")
	note:SetPoint("BOTTOMLEFT", 6, 2)
	note:SetPoint("BOTTOMRIGHT", -6, 2)
	note:SetText("|cff8c94a3You = your loot + your coin.  Each = run total split evenly over the group. Hover for more.|r")
	return f
end

function SV:Refresh()
	if not self.list then return end
	local stats = ns.Stats:Get()
	local o = stats.overall
	self.cells[1].value:SetText(tostring(o.runs))
	self.cells[2].value:SetText(o.runs > 0 and ns.DurationShort(o.time) or "-")
	self.cells[3].value:SetText(ns.Money(o.mine, true))
	self.cells[4].value:SetText(o.mineGph and ns.Money(o.mineGph, true) or "-")
	self.cells[5].value:SetText(o.shareGph and ns.Money(o.shareGph, true) or "-")
	local period = ns.settings.statsPeriod
	self.list.empty:SetText(period == "all" and "Stats appear once you have finished a few runs."
		or "No finished runs in this period.")
	self.list:SetData(stats.list)
end
