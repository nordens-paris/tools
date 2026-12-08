-- DungeonLoot: item list for one run (the live run or a saved one).
local _, ns = ...
local RV = ns:NewModule("RunView")
local Theme, W = ns.Theme, ns.Widgets
local C = Theme.colors

local function LinkText(link)
	-- Item links render fine in a FontString; drop the brackets for a cleaner list.
	return (link or "?"):gsub("%[", ""):gsub("%]", "")
end

local function ShowTooltip(row)
	local e = row.entry
	if not e then return end
	local rec = e.rec
	GameTooltip:SetOwner(row, "ANCHOR_RIGHT")
	local ok = pcall(GameTooltip.SetHyperlink, GameTooltip, rec.link)
	if not ok then GameTooltip:SetText(rec.link or "?") end
	GameTooltip:AddLine(" ")
	GameTooltip:AddDoubleLine(Theme.Colorize("DungeonLoot", C.accent), e.pending and "loading..." or ns.Money(e.value), 1, 1, 1, 1, 1, 1)
	if not e.pending then
		if e.qty > 1 then GameTooltip:AddDoubleLine("Per item", ns.Money(rec.unit or 0), 0.7, 0.7, 0.7, 1, 1, 1) end
		local srcText = rec.src == "ah" and Theme.Colorize("Auction house", C.ah)
			or rec.src == "de" and Theme.Colorize(rec.shared and "Disenchant (split)" or "Disenchant", C.de)
			or rec.src == "custom" and Theme.Colorize("Fixed price (item rule)", C.accent)
			or rec.src == "ignored" and "|cffff6060Ignored (item rule)|r"
			or Theme.Colorize("Vendor", C.vendor)
		GameTooltip:AddDoubleLine("Priced by", srcText, 0.7, 0.7, 0.7)
		GameTooltip:AddDoubleLine("Vendor price", ns.Money(rec.vendor or 0), 0.7, 0.7, 0.7, 1, 1, 1)
		if rec.tradeable then
			local ah
			if rec.ah then
				ah = ns.Money(rec.ah)
				if rec.ahFrom then ah = string.format("|cff8c94a3%s|r  %s", ns.Pricing.SOURCE_LABEL[rec.ahFrom] or rec.ahFrom, ah) end
				if rec.age then ah = ah .. string.format(" |cff8c94a3(%s)|r", rec.age == 0 and "today" or (rec.age .. "d ago")) end
				if rec.stale then ah = ah .. " |cffe6b450stale|r" end
			else
				ah = "|cff8c94a3no auction data|r"
			end
			GameTooltip:AddDoubleLine("Auction price", ah, 0.7, 0.7, 0.7, 1, 1, 1)
			if rec.closeToVendor then
				GameTooltip:AddLine("Auction price is too close to vendor, so vendor is used.", 0.55, 0.58, 0.64, true)
			end
		end
		if rec.de then
			GameTooltip:AddDoubleLine("Disenchant value", "|cff8c94a3TSM|r  " .. ns.Money(rec.de), 0.7, 0.7, 0.7, 1, 1, 1)
		end
		if rec.shared then
			local t = RV.run and ns.Tracker:Totals(RV.run)
			GameTooltip:AddLine(string.format("Goes to the enchanter for mats, so the value is split evenly%s.",
				t and t.groupSize > 1 and string.format(": %s each", ns.Money(e.value / t.groupSize, true)) or ""), 0.55, 0.58, 0.64, true)
		end
		-- How old the data behind this price is.
		-- With "Newest data" both show, so you can see why one was picked.
		local P = ns.Pricing
		local both = ns.settings.priceSource == "NEWEST" and rec.tradeable
		if (rec.src == "de" or rec.ahFrom == "TSM" or both) and P:HasTSM() then
			GameTooltip:AddDoubleLine("TSM data", P.AgeText(P:TSMDataTime()), 0.7, 0.7, 0.7)
		end
		if (rec.ahFrom == "AUCTIONATOR" or both) and P:HasAuctionator() then
			local _, age = P:AuctionPrice(rec.link, rec.id)
			local seen = P:AuctionatorItemTime(rec.id, age)
			GameTooltip:AddDoubleLine("Auctionator data", seen and P.AgeText(seen) or "|cff8c94a3not seen lately|r", 0.7, 0.7, 0.7)
		end
		local bind = ns.Pricing.BIND_LABEL[rec.bind or 0] or "?"
		GameTooltip:AddDoubleLine("Binding", bind, 0.7, 0.7, 0.7, 1, 1, 1)
		local rule = ns.Pricing:DescribeRule(ns.Pricing:GetRule(rec.id))
		if rule then GameTooltip:AddDoubleLine("Item rule", rule, 0.7, 0.7, 0.7, 1, 1, 1) end
	end
	local run = RV.run
	local class = run and run.party and run.party[rec.who]
	GameTooltip:AddDoubleLine("Looted by", ns.ClassColorName(rec.who, class) .. (e.stacks > 1 and string.format(" |cff8c94a3(%d times)|r", e.stacks) or ""), 0.7, 0.7, 0.7, 1, 1, 1)
	GameTooltip:AddDoubleLine("Time", date("%H:%M", e.t), 0.7, 0.7, 0.7, 1, 1, 1)
	GameTooltip:AddLine(" ")
	GameTooltip:AddLine("Right-click to set a price or alert rule", 0.2, 0.84, 0.77)
	GameTooltip:Show()
end

local function CreateRow(list)
	local row = CreateFrame("Button", nil, list)
	row:RegisterForClicks("LeftButtonUp", "RightButtonUp")
	row.icon = row:CreateTexture(nil, "ARTWORK")
	row.icon:SetSize(18, 18)
	row.icon:SetPoint("LEFT", 4, 0)
	row.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
	row.badge = Theme.Text(row, "tiny", "CENTER")
	row.badge:SetPoint("RIGHT", -2, 0)
	row.badge:SetWidth(20)
	row.value = Theme.Text(row, "normal", "RIGHT")
	row.value:SetPoint("RIGHT", row.badge, "LEFT", -2, 0)
	row.value:SetWidth(92)
	row.who = Theme.Text(row, "small", "LEFT")
	row.who:SetPoint("RIGHT", row.value, "LEFT", -6, 0)
	row.who:SetWidth(80)
	row.name = Theme.Text(row, "normal", "LEFT")
	row.name:SetPoint("LEFT", row.icon, "RIGHT", 6, 0)
	row.name:SetPoint("RIGHT", row.who, "LEFT", -6, 0)
	row:SetScript("OnEnter", ShowTooltip)
	row:SetScript("OnLeave", function() GameTooltip:Hide() end)
	row:SetScript("OnClick", function(self, button)
		local e = self.entry
		if not e then return end
		if IsShiftKeyDown() or IsControlKeyDown() then
			HandleModifiedItemClick(e.rec.link)
		elseif button == "RightButton" then
			ns.RulesView.ShowItemMenu(self, e.rec.id, e.rec.link)
		end
	end)
	return row
end

local function UpdateRow(row, e, index)
	W.DecorateRow(row, index)
	row.entry = e
	local rec = e.rec
	row.icon:SetTexture(ns.Pricing:Icon(rec.link) or 134400)
	local qty = e.qty > 1 and string.format(" |cff8c94a3x%d|r", e.qty) or ""
	row.name:SetText(LinkText(rec.link) .. qty)
	local run = RV.run
	row.who:SetText(ns.ClassColorName(rec.who, run and run.party and run.party[rec.who]))
	if e.pending then
		row.value:SetText("|cff5c6170...|r")
		row.badge:SetText("")
	else
		row.value:SetText(rec.ignored and "|cff5c6170ignored|r" or ns.Money(e.value, true))
		row.value:SetAlpha(rec.stale and 0.6 or 1)
		if rec.src == "ah" then
			row.badge:SetText(Theme.Colorize("AH", C.ah))
		elseif rec.src == "de" then
			row.badge:SetText(Theme.Colorize("DE", C.de))
		elseif rec.src == "custom" then
			row.badge:SetText(Theme.Colorize("SET", C.accent))
		elseif rec.ignored then
			row.badge:SetText("|cff5c6170-|r")
		else
			row.badge:SetText(Theme.Colorize("V", C.vendor))
		end
	end
	if row:IsMouseOver() then ShowTooltip(row) end
end

function RV:Create(parent)
	local f = CreateFrame("Frame", nil, parent)
	self.frame = f
	local hItem = Theme.Text(f, "tiny", "LEFT")
	hItem:SetPoint("TOPLEFT", 28, -2)
	hItem:SetText("ITEM")
	local hValue = Theme.Text(f, "tiny", "RIGHT")
	hValue:SetPoint("TOPRIGHT", -32, -2)
	hValue:SetText("VALUE")
	local hWho = Theme.Text(f, "tiny", "LEFT")
	hWho:SetPoint("TOPRIGHT", -128, -2)
	hWho:SetWidth(80)
	hWho:SetText("LOOTER")
	self.list = W.List(f, 22, CreateRow, UpdateRow)
	self.list:SetPoint("TOPLEFT", 0, -16)
	self.list:SetPoint("BOTTOMRIGHT", 0, 0)
	return f
end

function RV:SetRun(run)
	self.run = run
	self:Refresh()
end

function RV:Refresh()
	if not self.list then return end
	local run, s = self.run, ns.settings
	local data = {}
	if run then
		-- Fold repeated loot of the same item by the same player into one row.
		local byKey = {}
		for _, rec in ipairs(run.items) do
			local include = not (s.hideGreys and rec.q == 0) and not (s.filterMine and rec.who ~= run.char)
			if include then
				local key = (rec.link or "") .. "\001" .. (rec.who or "")
				local e = byKey[key]
				if not e then
					e = { rec = rec, qty = 0, value = 0, t = rec.t or 0, stacks = 0 }
					byKey[key] = e
					data[#data + 1] = e
				end
				e.qty = e.qty + (rec.qty or 1)
				e.value = e.value + (rec.value or 0)
				e.stacks = e.stacks + 1
				e.t = math.max(e.t, rec.t or 0)
				if rec.pending then e.pending = true end
			end
		end
		if s.sortBy == "time" then
			table.sort(data, function(a, b) return a.t > b.t end)
		else
			table.sort(data, function(a, b)
				if a.value == b.value then return a.t > b.t end
				return a.value > b.value
			end)
		end
	end
	if not run then
		self.list.empty:SetText("No run is being tracked.\n\nEnter a dungeon to start one automatically, press Start, or type |cff33d6c4/dl test|r to try it out.")
	elseif #run.items > 0 then
		self.list.empty:SetText("Nothing matches the current filters.")
	else
		self.list.empty:SetText("No loot yet. Drops from everyone in your group will show up here.")
	end
	self.list:SetData(data)
end
