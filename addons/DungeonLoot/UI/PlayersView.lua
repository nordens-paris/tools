-- DungeonLoot: what each player in the shown run earned.
local _, ns = ...
local PV = ns:NewModule("PlayersView")
local Theme, W = ns.Theme, ns.Widgets
local C = Theme.colors

-- A player's most valuable drops in the run.
local function TopFor(run, name, n)
	local key = ns.Tracker.PlayerKey(name)
	local list = {}
	for _, r in ipairs(run.items) do
		if r.who and ns.Tracker.PlayerKey(r.who) == key then list[#list + 1] = r end
	end
	table.sort(list, function(a, b) return (a.value or 0) > (b.value or 0) end)
	for i = #list, n + 1, -1 do list[i] = nil end
	return list
end

local function CreateRow(list)
	local row = CreateFrame("Button", nil, list)
	row.gph = Theme.Text(row, "small", "RIGHT")
	row.gph:SetPoint("RIGHT", -4, 0)
	row.gph:SetWidth(64)
	row.total = Theme.Text(row, "normal", "RIGHT")
	row.total:SetPoint("RIGHT", row.gph, "LEFT", -4, 0)
	row.total:SetWidth(80)
	row.loot = Theme.Text(row, "small", "RIGHT")
	row.loot:SetPoint("RIGHT", row.total, "LEFT", -4, 0)
	row.loot:SetWidth(76)
	row.drops = Theme.Text(row, "small", "RIGHT")
	row.drops:SetPoint("RIGHT", row.loot, "LEFT", -4, 0)
	row.drops:SetWidth(40)
	row.name = Theme.Text(row, "normal", "LEFT")
	row.name:SetPoint("LEFT", 6, 0)
	row.name:SetPoint("RIGHT", row.drops, "LEFT", -4, 0)

	row:SetScript("OnEnter", function(self)
		local p, run, t = self.player, PV.run, PV.totals
		if not (p and run) then return end
		GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
		GameTooltip:SetText(ns.ClassColorName(p.name, p.class))
		GameTooltip:AddDoubleLine("Items looted", ns.Money(p.items), 0.7, 0.7, 0.7, 1, 1, 1)
		if (p.shared or 0) > 0 then
			GameTooltip:AddDoubleLine("Disenchant share", ns.Money(p.shared), 0.7, 0.7, 0.7, 1, 1, 1)
		end
		local how
		if p.you then how = "|cff8c94a3(yours)|r"
		elseif p.coinExact then how = "|cff33d6c4(exact, from their DungeonLoot)|r"
		elseif t.estimated then how = "|cff8c94a3(same as yours)|r"
		else how = "|cff8c94a3(estimated)|r" end
		GameTooltip:AddDoubleLine("Coin " .. how, ns.Money(p.coin), 0.7, 0.7, 0.7, 1, 1, 1)
		GameTooltip:AddDoubleLine("Total", ns.Money(p.total), 1, 1, 1, 1, 1, 1)
		if t.duration >= 60 then
			GameTooltip:AddDoubleLine("Gold per hour", ns.Money(p.total / t.duration * 3600), 0.7, 0.7, 0.7, 1, 1, 1)
		end
		local top = TopFor(run, p.name, 5)
		if #top > 0 then
			GameTooltip:AddLine(" ")
			GameTooltip:AddLine("Best drops", 0.2, 0.84, 0.77)
			for _, r in ipairs(top) do
				local qty = (r.qty or 1) > 1 and (" x" .. r.qty) or ""
				GameTooltip:AddDoubleLine((r.link or "?") .. qty, ns.Money(r.value or 0, true))
			end
		end
		if p.addon then
			GameTooltip:AddLine(" ")
			GameTooltip:AddLine("Uses DungeonLoot" .. (type(p.addon) == "string" and (" v" .. p.addon) or ""), 0.2, 0.84, 0.77)
		end
		if not p.coinExact and not t.estimated then
			GameTooltip:AddLine(" ")
			GameTooltip:AddLine("Coin is estimated: they get your share of every split while they are near you. Players who run DungeonLoot send their exact coin.", 0.55, 0.58, 0.64, true)
		end
		GameTooltip:Show()
	end)
	row:SetScript("OnLeave", function() GameTooltip:Hide() end)
	return row
end

local function UpdateRow(row, p, index)
	W.DecorateRow(row, index)
	row.player = p
	local run, t = PV.run, PV.totals
	local name = ns.ClassColorName(p.name, p.class)
	if p.you then
		name = name .. " |cff8c94a3(you)|r"
	elseif p.addon then
		name = name .. " |cff33d6c4*|r"
	end
	row.name:SetText(name)
	row.drops:SetText(tostring(p.drops or 0))
	row.loot:SetText(ns.Money(p.items, true))
	row.total:SetText(ns.Money(p.total, true))
	row.gph:SetText(t.duration >= 60 and (ns.Money(p.total / t.duration * 3600, true)) or "")
end

function PV:Create(parent)
	local f = CreateFrame("Frame", nil, parent)
	self.frame = f

	local card = CreateFrame("Frame", nil, f, "BackdropTemplate")
	Theme.Backdrop(card, C.panel, C.border)
	card:SetPoint("TOPLEFT", 0, 0)
	card:SetPoint("TOPRIGHT", 0, 0)
	card:SetHeight(46)
	self.cells = {}
	for i, label in ipairs({ "PLAYERS", "PER PLAYER", "GOLD / HOUR EACH", "COIN EACH" }) do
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
	Head("PLAYER", 6, nil, "LEFT")
	Head("GOLD/H", -12, 64)
	Head("TOTAL", -80, 80)
	Head("LOOT", -164, 76)
	Head("DROPS", -244, 40)

	self.list = W.List(f, 22, CreateRow, UpdateRow)
	self.list:SetPoint("TOPLEFT", 0, -68)
	self.list:SetPoint("BOTTOMRIGHT", 0, 16)
	self.list.empty:SetText("No run to show yet.")

	local note = Theme.Text(f, "tiny", "LEFT")
	note:SetPoint("BOTTOMLEFT", 6, 2)
	note:SetPoint("BOTTOMRIGHT", -6, 2)
	note:SetText("|cff8c94a3Total = items they looted + their coin.  |cff33d6c4*|r|cff8c94a3 = has DungeonLoot (exact coin).  Hover for details.|r")
	return f
end

function PV:SetRun(run)
	if not self.list then return end
	self.run = run
	local t = ns.Tracker:Totals(run)
	self.totals = t
	local size = t.groupSize or 1
	self.cells[1].value:SetText(run and tostring(size) or "-")
	self.cells[2].value:SetText(run and ns.Money(t.total / size, true) or "-")
	local gphEach = t.gph and (t.gph / size)
	self.cells[3].value:SetText(gphEach and ns.Money(gphEach, true) or "-")
	self.cells[4].value:SetText(run and ns.Money((t.groupCoin or 0) / size, true) or "-")
	self.list:SetData(run and t.players or {})
end
