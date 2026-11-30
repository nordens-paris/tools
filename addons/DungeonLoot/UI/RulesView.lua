-- DungeonLoot: item rules. A rule fixes how one item is priced (always vendor, always auction,
-- a fixed price, or ignored) and whether it raises a big drop alert. Rules are set from an item's
-- right-click menu (Run tab, or here) and listed on this page.
local _, ns = ...
local RV = ns:NewModule("RulesView")
local Theme, W = ns.Theme, ns.Widgets
local C = Theme.colors
local P = ns.Pricing

local GetItemInfo = (C_Item and C_Item.GetItemInfo) or GetItemInfo

-- "12g 50s", "12g", "50s", "75c", or a plain number of gold ("12.5").
local function ParseMoney(text)
	text = (text or ""):lower():gsub("%s+", "")
	if text == "" then return nil end
	local plain = tonumber(text)
	if plain then return math.floor(plain * 10000 + 0.5) end
	local g = tonumber(text:match("([%d%.]+)g")) or 0
	local s = tonumber(text:match("([%d%.]+)s")) or 0
	local c = tonumber(text:match("([%d%.]+)c")) or 0
	local total = g * 10000 + s * 100 + c
	return total > 0 and math.floor(total + 0.5) or nil
end

StaticPopupDialogs.DUNGEONLOOT_CUSTOM_PRICE = {
	text = "Fixed price for %s\n|cff8c94a3For example 12g 50s, or 12.5 for gold.|r",
	button1 = OKAY or "OK", button2 = CANCEL,
	hasEditBox = true, maxLetters = 16,
	OnShow = function(self, data)
		local box = self.editBox or self.EditBox
		local rule = P:GetRule(data.id)
		box:SetText(rule and rule.custom and ns.MoneyPlain(rule.custom) or "")
		box:HighlightText()
	end,
	OnAccept = function(self, data)
		local box = self.editBox or self.EditBox
		local copper = ParseMoney(box:GetText())
		if not copper then
			ns.Print("that isn't a price. Try something like |cffffffff12g 50s|r.")
			return
		end
		local rules = ns.settings.itemRules
		rules[data.id] = rules[data.id] or {}
		rules[data.id].custom = copper
		P:SetRule(data.id, "price", "custom", data.name)
	end,
	EditBoxOnEnterPressed = function(box)
		local parent = box:GetParent()
		StaticPopupDialogs.DUNGEONLOOT_CUSTOM_PRICE.OnAccept(parent, parent.data)
		parent:Hide()
	end,
	EditBoxOnEscapePressed = function(box) box:GetParent():Hide() end,
	timeout = 0, whileDead = true, hideOnEscape = true, preferredIndex = 3,
}

-- The right-click menu for an item: price rule and alert rule.
function RV.ShowItemMenu(anchor, id, link)
	if not id then return end
	local name = (link and link:match("%[(.-)%]")) or (GetItemInfo(id)) or ("item " .. id)
	local rule = P:GetRule(id) or {}
	local function Set(field, value)
		return function() P:SetRule(id, field, value, name) end
	end
	W.ShowMenu(anchor, {
		{ text = name, isTitle = true },
		{ text = "Price: automatic", checked = not rule.price, func = Set("price", nil) },
		{ text = "Always vendor price", checked = rule.price == "vendor", func = Set("price", "vendor") },
		{ text = "Always auction price", checked = rule.price == "ah", func = Set("price", "ah") },
		{ text = rule.price == "custom" and ("Fixed price: " .. ns.Money(rule.custom or 0, true)) or "Fixed price...",
			checked = rule.price == "custom", func = function()
				local dialog = StaticPopup_Show("DUNGEONLOOT_CUSTOM_PRICE", link or name, nil, { id = id, name = name })
				if dialog then dialog.data = { id = id, name = name } end
			end },
		{ text = "Ignore (worth nothing)", checked = rule.price == "ignore", func = Set("price", "ignore") },
		{ text = "Alerts", isTitle = true },
		{ text = "Alert: by value", checked = not rule.alert, func = Set("alert", nil) },
		{ text = "Always alert", checked = rule.alert == "always", func = Set("alert", "always") },
		{ text = "Never alert", checked = rule.alert == "never", func = Set("alert", "never") },
	})
end

-------------------------------------------------------------------------------
-- Rules page
-------------------------------------------------------------------------------

local function CreateRow(list)
	local row = CreateFrame("Button", nil, list)
	row:RegisterForClicks("LeftButtonUp", "RightButtonUp")
	row.icon = row:CreateTexture(nil, "ARTWORK")
	row.icon:SetSize(18, 18)
	row.icon:SetPoint("LEFT", 4, 0)
	row.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
	row.remove = W.GlyphButton(row, "x", 18, "Remove this rule")
	row.remove:SetPoint("RIGHT", -2, 0)
	row.remove:SetScript("OnClick", function(b)
		local e = b:GetParent().entry
		if e then
			ns.settings.itemRules[e.id] = nil
			ns:Fire("RULES_CHANGED", e.id)
		end
	end)
	row.rule = Theme.Text(row, "small", "RIGHT")
	row.rule:SetPoint("RIGHT", row.remove, "LEFT", -6, 0)
	row.rule:SetWidth(170)
	row.name = Theme.Text(row, "normal", "LEFT")
	row.name:SetPoint("LEFT", row.icon, "RIGHT", 6, 0)
	row.name:SetPoint("RIGHT", row.rule, "LEFT", -6, 0)
	row:SetScript("OnClick", function(self, button)
		local e = self.entry
		if not e then return end
		if IsShiftKeyDown() and e.link then HandleModifiedItemClick(e.link) return end
		RV.ShowItemMenu(self, e.id, e.link)
	end)
	row:SetScript("OnEnter", function(self)
		local e = self.entry
		if not e then return end
		GameTooltip:SetOwner(self, "ANCHOR_RIGHT")
		if not pcall(GameTooltip.SetHyperlink, GameTooltip, "item:" .. e.id) then GameTooltip:SetText(e.name or "?") end
		GameTooltip:AddLine(" ")
		GameTooltip:AddLine("Click to change the rule", 0.2, 0.84, 0.77)
		GameTooltip:Show()
	end)
	row:SetScript("OnLeave", function() GameTooltip:Hide() end)
	return row
end

local function UpdateRow(row, e, index)
	W.DecorateRow(row, index)
	row.entry = e
	row.icon:SetTexture(ns.Pricing:Icon("item:" .. e.id) or 134400)
	row.name:SetText(e.link and e.link:gsub("[%[%]]", "") or (e.name or ("item " .. e.id)))
	row.rule:SetText(P:DescribeRule(e.rule) or "")
end

function RV:Create(parent)
	local f = CreateFrame("Frame", nil, parent)
	self.frame = f

	local title = Theme.Text(f, "header", "LEFT")
	title:SetPoint("TOPLEFT", 6, -2)
	title:SetText("Item rules")
	local hint = Theme.Text(f, "small", "LEFT")
	hint:SetPoint("TOPLEFT", title, "BOTTOMLEFT", 0, -4)
	hint:SetPoint("RIGHT", -6, 0)
	hint:SetWordWrap(true)
	hint:SetText("Fix an item's price or alert. Right-click any item in the Run tab, or add one here by item ID or by shift-clicking it into the box.")

	local box = CreateFrame("EditBox", nil, f, "BackdropTemplate")
	Theme.Backdrop(box, C.panel, C.border)
	box:SetFontObject(Theme.fonts.normal)
	box:SetTextInsets(6, 6, 0, 0)
	box:SetHeight(22)
	box:SetPoint("TOPLEFT", hint, "BOTTOMLEFT", 0, -8)
	box:SetPoint("RIGHT", f, "RIGHT", -76, 0)
	box:SetAutoFocus(false)
	box:SetScript("OnEscapePressed", box.ClearFocus)
	self.box = box
	local add = W.Button(f, "Add", 64, 22, true)
	add:SetPoint("LEFT", box, "RIGHT", 6, 0)
	local function Add()
		local text = box:GetText() or ""
		local id = tonumber(text:match("item:(%d+)")) or tonumber(text:match("^%s*(%d+)%s*$"))
		if not id then
			ns.Print("shift-click an item into the box, or type its item ID.")
			return
		end
		local link = text:match("|c.-|r") or select(2, GetItemInfo(id))
		box:SetText("")
		box:ClearFocus()
		RV.ShowItemMenu(add, id, link)
	end
	add:SetScript("OnClick", Add)
	box:SetScript("OnEnterPressed", Add)

	-- Shift-clicking an item while the box has focus puts the link in it.
	if ChatEdit_InsertLink then
		hooksecurefunc("ChatEdit_InsertLink", function(text)
			if box:IsVisible() and box:HasFocus() and text then box:SetText(text) end
		end)
	end

	local applyAll = W.Button(f, "", nil, 18)
	applyAll:SetPoint("BOTTOMLEFT", 0, 0)
	applyAll.tooltip = "Also apply rule changes to saved runs"
	applyAll.tooltipSub = "On: changing a rule re-values that item in all of your history. Off: only the current run changes."
	applyAll:SetScript("OnClick", function()
		ns.settings.rulesApplyHistory = not ns.settings.rulesApplyHistory
		RV:Refresh()
	end)
	self.applyAll = applyAll

	self.list = W.List(f, 22, CreateRow, UpdateRow)
	self.list:SetPoint("TOPLEFT", box, "BOTTOMLEFT", -6, -8)
	self.list:SetPoint("BOTTOMRIGHT", 0, 24)
	self.list.empty:SetText("No item rules yet.")
	return f
end

function RV:Refresh()
	if not self.list then return end
	local data = {}
	for id, rule in pairs(ns.settings.itemRules or {}) do
		local name, link = GetItemInfo(id)
		data[#data + 1] = { id = id, rule = rule, name = name or rule.name, link = link }
	end
	table.sort(data, function(a, b) return (a.name or "") < (b.name or "") end)
	self.list:SetData(data)
	local on = ns.settings.rulesApplyHistory
	self.applyAll:SetText(on and "Rules apply to saved runs too" or "Rules apply to the current run only")
	self.applyAll:Fit()
	self.applyAll:SetActive(on)
end

ns:On("RULES_CHANGED", function() if RV.frame and RV.frame:IsShown() then RV:Refresh() end end)
