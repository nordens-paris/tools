-- DungeonLoot: small flat widgets (buttons, toggles, popup menu, virtual list).
local _, ns = ...
local W = ns:NewModule("Widgets")
local Theme = ns.Theme
local C = Theme.colors

-------------------------------------------------------------------------------
-- Buttons
-------------------------------------------------------------------------------

local function ButtonColors(btn, hovering)
	if hovering == nil then hovering = btn:IsMouseOver() end
	local hover = hovering and btn:IsEnabled()
	local bg = hover and C.buttonHi or C.button
	local border = (btn.active or (btn.accent and hover)) and C.accent or C.border
	btn:SetBackdropColor(bg[1], bg[2], bg[3], bg[4])
	btn:SetBackdropBorderColor(border[1], border[2], border[3], border[4])
	local tc = not btn:IsEnabled() and C.faint or ((btn.active or btn.accent) and C.accent or C.text)
	btn.label:SetTextColor(tc[1], tc[2], tc[3])
end

function W.Button(parent, text, width, height, accent)
	local btn = CreateFrame("Button", nil, parent, "BackdropTemplate")
	Theme.Backdrop(btn, C.button, C.border)
	btn:SetHeight(height or 22)
	btn.accent = accent
	btn.label = Theme.Text(btn, "normal", "CENTER")
	btn.label:SetPoint("LEFT", 6, 0)
	btn.label:SetPoint("RIGHT", -6, 0)
	btn:SetFontString(btn.label)
	btn:SetText(text or "")
	if width then btn:SetWidth(width) else btn:SetWidth(btn.label:GetStringWidth() + 20) end
	btn:SetScript("OnEnter", function(self)
		ButtonColors(self, true)
		if self.tooltip then
			GameTooltip:SetOwner(self, "ANCHOR_TOP")
			GameTooltip:SetText(self.tooltip, 1, 1, 1, 1, true)
			if self.tooltipSub then GameTooltip:AddLine(self.tooltipSub, nil, nil, nil, true) end
			if self.tooltipFill then self.tooltipFill(GameTooltip) end
			GameTooltip:Show()
		end
	end)
	btn:SetScript("OnLeave", function(self)
		ButtonColors(self, false)
		if self.tooltip then GameTooltip:Hide() end
	end)
	btn:SetScript("OnEnable", function(self) ButtonColors(self) end)
	btn:SetScript("OnDisable", function(self) ButtonColors(self) end)
	btn:SetScript("OnShow", function(self) ButtonColors(self) end)
	function btn:SetActive(on)
		self.active = on and true or nil
		ButtonColors(self)
	end
	function btn:Fit(min)
		self:SetWidth(math.max(min or 0, self.label:GetStringWidth() + 20))
	end
	ButtonColors(btn)
	return btn
end

-- Text-only button for title bars (close, settings).
function W.GlyphButton(parent, glyph, size, tooltip)
	local btn = CreateFrame("Button", nil, parent)
	btn:SetSize(size or 18, size or 18)
	btn.label = Theme.Text(btn, "header", "CENTER")
	btn.label:SetPoint("CENTER", 0, 1)
	btn.label:SetText(glyph)
	btn.label:SetTextColor(C.dim[1], C.dim[2], C.dim[3])
	btn:SetScript("OnEnter", function(self)
		self.label:SetTextColor(C.accent[1], C.accent[2], C.accent[3])
		if tooltip then
			GameTooltip:SetOwner(self, "ANCHOR_TOP")
			GameTooltip:SetText(tooltip, 1, 1, 1)
			GameTooltip:Show()
		end
	end)
	btn:SetScript("OnLeave", function(self)
		self.label:SetTextColor(C.dim[1], C.dim[2], C.dim[3])
		GameTooltip:Hide()
	end)
	return btn
end

-- Underlined tab.
function W.Tab(parent, text)
	local tab = CreateFrame("Button", nil, parent)
	tab:SetHeight(22)
	tab.label = Theme.Text(tab, "normal", "CENTER")
	tab.label:SetPoint("CENTER")
	tab.label:SetText(text)
	tab:SetWidth(tab.label:GetStringWidth() + 22)
	tab.bar = Theme.Solid(tab, C.accent, "ARTWORK")
	tab.bar:SetHeight(2)
	tab.bar:SetPoint("BOTTOMLEFT", 6, 0)
	tab.bar:SetPoint("BOTTOMRIGHT", -6, 0)
	function tab:SetSelected(on)
		self.selected = on
		self.bar:SetShown(on)
		local c = on and C.text or C.dim
		self.label:SetTextColor(c[1], c[2], c[3])
	end
	tab:SetScript("OnEnter", function(self) if not self.selected then self.label:SetTextColor(C.text[1], C.text[2], C.text[3]) end end)
	tab:SetScript("OnLeave", function(self) self:SetSelected(self.selected) end)
	tab:SetSelected(false)
	return tab
end

-------------------------------------------------------------------------------
-- Popup menu
-------------------------------------------------------------------------------

local menu
local function GetMenu()
	if menu then return menu end
	menu = CreateFrame("Frame", "DungeonLootMenu", UIParent, "BackdropTemplate")
	Theme.Backdrop(menu, C.panel, C.border)
	menu:SetFrameStrata("FULLSCREEN_DIALOG")
	menu:SetClampedToScreen(true)
	menu:EnableMouse(true)
	menu:Hide()
	menu.buttons = {}
	tinsert(UISpecialFrames, "DungeonLootMenu")
	pcall(menu.RegisterEvent, menu, "GLOBAL_MOUSE_DOWN")
	menu:SetScript("OnEvent", function(self)
		if self:IsShown() and not self:IsMouseOver() and not (self.anchor and self.anchor:IsMouseOver()) then
			self:Hide()
		end
	end)
	return menu
end

function W.ShowMenu(anchor, items)
	local m = GetMenu()
	if m:IsShown() and m.anchor == anchor then
		m:Hide()
		return
	end
	m.anchor = anchor
	local width, y = 120, -4
	for i, item in ipairs(items) do
		local b = m.buttons[i]
		if not b then
			b = CreateFrame("Button", nil, m)
			b:SetHeight(20)
			b.hl = Theme.Solid(b, C.rowHover, "BACKGROUND")
			b.hl:SetAllPoints()
			b.hl:Hide()
			b.check = Theme.Text(b, "normal", "LEFT")
			b.check:SetPoint("LEFT", 6, 0)
			b.check:SetText("•")
			b.label = Theme.Text(b, "normal", "LEFT")
			b.label:SetPoint("LEFT", 18, 0)
			b:SetScript("OnEnter", function(self) if not self.isTitle then self.hl:Show() end end)
			b:SetScript("OnLeave", function(self) self.hl:Hide() end)
			b:SetScript("OnClick", function(self)
				if self.isTitle or self.disabled then return end
				m:Hide()
				if self.func then self.func() end
			end)
			m.buttons[i] = b
		end
		b.isTitle, b.disabled, b.func = item.isTitle, item.disabled, item.func
		b.label:SetText(item.text or "")
		local c = item.isTitle and C.accent or (item.disabled and C.faint or C.text)
		b.label:SetTextColor(c[1], c[2], c[3])
		b.check:SetShown(item.checked and true or false)
		b.check:SetTextColor(C.accent[1], C.accent[2], C.accent[3])
		b:ClearAllPoints()
		b:SetPoint("TOPLEFT", 1, y)
		b:SetPoint("TOPRIGHT", -1, y)
		b:Show()
		width = math.max(width, b.label:GetStringWidth() + 30)
		y = y - 20
	end
	for i = #items + 1, #m.buttons do m.buttons[i]:Hide() end
	m:SetSize(width, -y + 4)
	m:ClearAllPoints()
	m:SetPoint("TOPLEFT", anchor, "BOTTOMLEFT", 0, -2)
	m:Show()
end

-------------------------------------------------------------------------------
-- Virtual list: a fixed pool of rows over a data array, with a slim scrollbar.
-------------------------------------------------------------------------------

function W.List(parent, rowHeight, createRow, updateRow)
	local list = CreateFrame("Frame", nil, parent)
	list.rows, list.data, list.offset, list.visible = {}, {}, 0, 0
	list.rowHeight = rowHeight
	list:EnableMouseWheel(true)

	local bar = CreateFrame("Frame", nil, list)
	bar:SetWidth(4)
	bar:SetPoint("TOPRIGHT", 0, 0)
	bar:SetPoint("BOTTOMRIGHT", 0, 0)
	local track = Theme.Solid(bar, { 1, 1, 1, 0.04 })
	track:SetAllPoints()
	local thumb = CreateFrame("Frame", nil, bar)
	thumb:SetWidth(4)
	local thumbTex = Theme.Solid(thumb, { C.accent[1], C.accent[2], C.accent[3], 0.55 }, "ARTWORK")
	thumbTex:SetAllPoints()
	thumb:EnableMouse(true)
	list.bar, list.thumb = bar, thumb

	list.empty = Theme.Text(list, "small", "CENTER")
	list.empty:SetPoint("CENTER", 0, 10)
	list.empty:SetWordWrap(true)
	list.empty:SetWidth(260)

	local function MaxOffset()
		return math.max(0, #list.data - list.visible)
	end

	local function UpdateBar()
		local max = MaxOffset()
		if max <= 0 then
			bar:Hide()
			return
		end
		bar:Show()
		local h = bar:GetHeight()
		local th = math.max(16, h * list.visible / #list.data)
		thumb:SetHeight(th)
		thumb:ClearAllPoints()
		thumb:SetPoint("TOP", bar, "TOP", 0, -(h - th) * list.offset / max)
	end

	function list:Refresh()
		for i, row in ipairs(self.rows) do
			local idx = self.offset + i
			local item = self.data[idx]
			if item and i <= self.visible then
				row:Show()
				updateRow(row, item, idx)
			else
				row:Hide()
			end
		end
		self.empty:SetShown(#self.data == 0)
		UpdateBar()
	end

	function list:SetOffset(offset)
		offset = math.floor(math.max(0, math.min(offset, MaxOffset())))
		if offset ~= self.offset then
			self.offset = offset
			self:Refresh()
		end
	end

	function list:SetData(data)
		self.data = data or {}
		self.offset = math.max(0, math.min(self.offset, MaxOffset()))
		if self.visible == 0 then self:Layout() else self:Refresh() end
	end

	function list:Layout()
		local h = self:GetHeight() or 0
		self.visible = math.max(0, math.floor(h / self.rowHeight))
		for i = #self.rows + 1, self.visible do
			local row = createRow(self)
			row:SetHeight(self.rowHeight)
			row:SetPoint("TOPLEFT", 0, -(i - 1) * self.rowHeight)
			row:SetPoint("TOPRIGHT", -8, -(i - 1) * self.rowHeight)
			self.rows[i] = row
		end
		self.offset = math.max(0, math.min(self.offset, MaxOffset()))
		self:Refresh()
	end

	list:SetScript("OnSizeChanged", function(self) self:Layout() end)
	list:SetScript("OnMouseWheel", function(self, delta)
		self:SetOffset(self.offset - delta * (IsShiftKeyDown() and self.visible or 3))
	end)

	thumb:SetScript("OnMouseDown", function(self)
		local _, y = GetCursorPosition()
		self.dragY, self.dragOffset = y / self:GetEffectiveScale(), list.offset
		self:SetScript("OnUpdate", function(s)
			-- The button can be let go outside the thumb, where OnMouseUp never comes.
			if not IsMouseButtonDown("LeftButton") then
				s:SetScript("OnUpdate", nil)
				return
			end
			local _, cy = GetCursorPosition()
			cy = cy / s:GetEffectiveScale()
			local range = bar:GetHeight() - s:GetHeight()
			if range > 0 then
				list:SetOffset(s.dragOffset + (s.dragY - cy) / range * MaxOffset())
			end
		end)
	end)
	thumb:SetScript("OnMouseUp", function(self) self:SetScript("OnUpdate", nil) end)

	return list
end

-------------------------------------------------------------------------------
-- Shared row decoration
-------------------------------------------------------------------------------

function W.DecorateRow(row, index)
	if not row.bg then
		row.bg = Theme.Solid(row, C.row, "BACKGROUND")
		row.bg:SetAllPoints()
		row.hl = Theme.Solid(row, C.rowHover, "BORDER")
		row.hl:SetAllPoints()
		row.hl:Hide()
		row:HookScript("OnEnter", function(self) self.hl:Show() end)
		row:HookScript("OnLeave", function(self) self.hl:Hide() end)
	end
	row.bg:SetShown(index % 2 == 0)
end
