-- DungeonLoot: toasts for valuable drops.
-- Your own drops get a big gold toast with a "pop" and the epic loot sound. Drops someone else
-- looted get a small, dimmed toast in their class color, led by their name, with a quiet ping,
-- so a glance is enough to tell whether the item went to you.
local _, ns = ...
local A = ns:NewModule("Alerts")
local Theme = ns.Theme
local C = Theme.colors

local MAX_TOASTS = 4
local GAP = 6
local GOLD = { 1, 0.78, 0.1 }
local pool, shown = {}, {}

local STYLE = {
	mine = { w = 330, h = 54, icon = 38, hold = 7, alpha = 1, font = "header" },
	other = { w = 270, h = 34, icon = 22, hold = 4, alpha = 0.85, font = "small" },
}

local anchor = CreateFrame("Frame", "DungeonLootAlertAnchor", UIParent, "BackdropTemplate")
anchor:SetSize(330, 54)
anchor:SetPoint("TOP", UIParent, "TOP", 0, -150)
anchor:SetFrameStrata("DIALOG")
anchor:SetMovable(true)
anchor:SetClampedToScreen(true)
anchor:RegisterForDrag("LeftButton")
anchor:SetScript("OnDragStart", anchor.StartMoving)
anchor:SetScript("OnDragStop", function(self)
	self:StopMovingOrSizing()
	local point, _, relPoint, x, y = self:GetPoint()
	local pos = ns.db.alerts
	pos.point, pos.relPoint, pos.x, pos.y = point, relPoint, x, y
end)

-- Shows a draggable placeholder where the alerts appear.
function A:SetUnlocked(on)
	self.unlocked = on and true or nil
	if on and not anchor.label then
		Theme.Backdrop(anchor, { C.accent[1], C.accent[2], C.accent[3], 0.15 }, C.accent)
		anchor.label = Theme.Text(anchor, "normal", "CENTER")
		anchor.label:SetPoint("CENTER")
		anchor.label:SetText("DungeonLoot alerts\n|cff8c94a3drag to move, /dl movealerts to lock|r")
	end
	if anchor.label then
		anchor.label:SetShown(on and true or false)
		anchor:SetBackdropColor(C.accent[1], C.accent[2], C.accent[3], on and 0.15 or 0)
		anchor:SetBackdropBorderColor(C.accent[1], C.accent[2], C.accent[3], on and 1 or 0)
	end
	anchor:EnableMouse(on and true or false)
end

function A:ResetPosition()
	wipe(ns.db.alerts)
	anchor:ClearAllPoints()
	anchor:SetPoint("TOP", UIParent, "TOP", 0, -150)
end

function A:OnLogin()
	ns.db.alerts = ns.db.alerts or {}
	local pos = ns.db.alerts
	if pos.point then
		anchor:ClearAllPoints()
		anchor:SetPoint(pos.point, UIParent, pos.relPoint or pos.point, pos.x or 0, pos.y or 0)
	end
end

local function Layout()
	local y = 0
	for _, toast in ipairs(shown) do
		toast:ClearAllPoints()
		toast:SetPoint("TOP", anchor, "TOP", 0, -y)
		y = y + toast:GetHeight() + GAP
	end
end

local function Release(toast)
	-- A toast pushed out early may still have its fade running; stop it so it can't
	-- release the toast again after it has been reused.
	toast.token = nil
	if toast.fadeOut:IsPlaying() then toast.fadeOut:Stop() end
	toast:Hide()
	for i, t in ipairs(shown) do
		if t == toast then
			table.remove(shown, i)
			table.insert(pool, toast)
			break
		end
	end
	Layout()
end

local function PlayFirst(...)
	if not SOUNDKIT then return end
	for i = 1, select("#", ...) do
		local kit = SOUNDKIT[(select(i, ...))]
		if kit then
			pcall(PlaySound, kit, "Master")
			return
		end
	end
end

local function CreateToast()
	local t = CreateFrame("Button", nil, UIParent, "BackdropTemplate")
	Theme.Backdrop(t, C.panel, C.border)
	t:SetFrameStrata("HIGH")
	t.bar = Theme.Solid(t, C.accent, "ARTWORK")
	t.bar:SetPoint("TOPLEFT", 1, -1)
	t.bar:SetPoint("BOTTOMLEFT", 1, 1)
	t.icon = t:CreateTexture(nil, "ARTWORK")
	t.icon:SetTexCoord(0.08, 0.92, 0.08, 0.92)
	t.title = Theme.Text(t, "tiny", "LEFT")
	t.value = Theme.Text(t, "header", "RIGHT")
	t.value:SetPoint("RIGHT", -10, 0)
	t.item = Theme.Text(t, "normal", "LEFT")

	local fadeIn = t:CreateAnimationGroup()
	local a1 = fadeIn:CreateAnimation("Alpha")
	a1:SetFromAlpha(0)
	a1:SetToAlpha(1)
	a1:SetDuration(0.25)
	t.fadeIn = fadeIn

	-- A short grow-and-settle for your own drops.
	local pop = t:CreateAnimationGroup()
	local grow = pop:CreateAnimation("Scale")
	if grow.SetScaleFrom then
		grow:SetScaleFrom(1.18, 1.18)
		grow:SetScaleTo(1, 1)
		grow:SetDuration(0.3)
		grow:SetSmoothing("OUT")
		t.pop = pop
	end

	local fadeOut = t:CreateAnimationGroup()
	local a2 = fadeOut:CreateAnimation("Alpha")
	a2:SetFromAlpha(1)
	a2:SetToAlpha(0)
	a2:SetDuration(0.6)
	fadeOut:SetScript("OnFinished", function() Release(t) end)
	t.fadeOut = fadeOut

	t:SetScript("OnEnter", function(self)
		self.hovered = true
		if self.fadeOut:IsPlaying() then self.fadeOut:Stop() self:SetAlpha(1) end
		GameTooltip:SetOwner(self, "ANCHOR_BOTTOM")
		pcall(GameTooltip.SetHyperlink, GameTooltip, self.link)
		GameTooltip:Show()
	end)
	t:SetScript("OnLeave", function(self)
		self.hovered = nil
		GameTooltip:Hide()
		self.fadeOut:Play()
	end)
	t:SetScript("OnClick", function(self, button)
		if IsShiftKeyDown() or IsControlKeyDown() then
			HandleModifiedItemClick(self.link)
		elseif button == "LeftButton" then
			ns.MainFrame:Show()
			self.fadeOut:Play()
		end
	end)
	return t
end

-- Lays the toast out for "mine" or "other".
local function ApplyStyle(t, kind, classColor)
	local st = STYLE[kind]
	t.kind = kind
	t:SetSize(st.w, st.h)
	t.icon:SetSize(st.icon, st.icon)
	t.icon:ClearAllPoints()
	t.icon:SetPoint("LEFT", kind == "mine" and 12 or 9, 0)
	t.value:SetFontObject(Theme.fonts[st.font])
	t.title:ClearAllPoints()
	t.item:ClearAllPoints()
	t.item:SetPoint("RIGHT", t.value, "LEFT", -8, 0)
	if kind == "mine" then
		t.bar:SetWidth(4)
		t.bar:SetVertexColor(GOLD[1], GOLD[2], GOLD[3], 1)
		t:SetBackdropColor(0.16, 0.12, 0.03, 0.96)
		t:SetBackdropBorderColor(GOLD[1], GOLD[2], GOLD[3], 0.9)
		t.title:SetPoint("TOPLEFT", t.icon, "TOPRIGHT", 9, -1)
		t.item:SetPoint("BOTTOMLEFT", t.icon, "BOTTOMRIGHT", 9, 1)
		t.item:SetFontObject(Theme.fonts.normal)
	else
		local c = classColor or C.faint
		t.bar:SetWidth(3)
		t.bar:SetVertexColor(c[1], c[2], c[3], 1)
		t:SetBackdropColor(C.panel[1], C.panel[2], C.panel[3], 0.9)
		t:SetBackdropBorderColor(C.border[1], C.border[2], C.border[3], C.border[4] or 1)
		-- One line: "Name looted  [Item]"
		t.title:SetPoint("LEFT", t.icon, "RIGHT", 8, 0)
		t.item:SetPoint("LEFT", t.title, "RIGHT", 6, 0)
		t.item:SetFontObject(Theme.fonts.small)
	end
end

local function ClassColor(class)
	local c = class and (CUSTOM_CLASS_COLORS or RAID_CLASS_COLORS)[class]
	return c and { c.r, c.g, c.b } or nil
end

function A:Show(run, rec)
	-- Gear going to the enchanter is the group's, so it never gets the "you looted" style.
	local mine = rec.who == run.char and not rec.shared
	local kind = mine and "mine" or "other"
	local st = STYLE[kind]
	local t = table.remove(pool) or CreateToast()
	if #shown >= MAX_TOASTS then Release(shown[#shown]) end
	local class = run.party and run.party[rec.who]
	ApplyStyle(t, kind, ClassColor(class))

	t.link = rec.link
	t.icon:SetTexture(ns.Pricing:Icon(rec.link) or 134400)
	local qty = (rec.qty or 1) > 1 and (" x" .. rec.qty) or ""
	local itemText = (rec.link or "?"):gsub("[%[%]]", "") .. qty
	if mine then
		t.title:SetText(Theme.Colorize("YOU LOOTED", GOLD) .. "  |cff8c94a3big drop|r")
		t.item:SetText(itemText)
	else
		t.title:SetText(ns.ClassColorName(rec.who, class) .. (rec.shared and " |cffc78cfflooted to disenchant (split)|r" or " |cff8c94a3looted|r"))
		t.item:SetText(itemText)
	end
	t.value:SetText(ns.Money(rec.value or 0, true))

	t.fadeOut:Stop()
	t:SetAlpha(st.alpha)
	-- Your drops go on top; others' stack under them.
	if mine then
		table.insert(shown, 1, t)
	else
		local pos = #shown + 1
		for i, other in ipairs(shown) do
			if other.kind ~= "mine" then pos = i break end
		end
		table.insert(shown, pos, t)
	end
	Layout()
	t:Show()
	t.fadeIn:Play()
	if mine and t.pop then t.pop:Play() end
	local token = {}
	t.token = token
	local hold = (ns.settings.alertDuration or 7) * (mine and 1 or 0.6)
	C_Timer.After(hold, function()
		if t.token == token and t:IsShown() and not t.hovered then t.fadeOut:Play() end
	end)

	local s = ns.settings
	if mine and s.alertSound then
		PlayFirst("UI_EPICLOOT_TOAST", "RAID_WARNING", "READY_CHECK")
	elseif not mine and s.alertSoundOthers then
		PlayFirst("MAP_PING", "IG_MAINMENU_OPTION_CHECKBOX_ON")
	end
end

-- /dl alerts: one toast of each kind, using the best sample item the client has cached
-- (an epic or rare looks like a real big drop; a grey one doesn't).
local PREVIEW_ITEMS = { 869, 7230, 5191, 1529, 4306, 2589, 7073, 6948 }
function A:Preview()
	local GetInfo = (C_Item and C_Item.GetItemInfo) or GetItemInfo
	local link, best = nil, -1
	for _, id in ipairs(PREVIEW_ITEMS) do
		local _, l, quality = GetInfo(id)
		if l and (quality or 0) > best then link, best = l, quality or 0 end
		if not l and C_Item and C_Item.RequestLoadItemDataByID then C_Item.RequestLoadItemDataByID(id) end
	end
	link = link or "|cff1eff00|Hitem:6948::::::::1:::::::|h[Sample item]|h|r"
	local _, class = UnitClass("player")
	local run = { char = UnitName("player"), party = { Someone = class == "MAGE" and "WARRIOR" or "MAGE" } }
	self:Show(run, { link = link, qty = 1, who = "Someone", value = 123456 })
	C_Timer.After(0.6, function()
		self:Show(run, { link = link, qty = 1, who = run.char, value = 234567 })
	end)
end

ns:On("LOOT_RECORDED", function(run, rec)
	local s = ns.settings
	if not s.alertEnabled or not rec or rec.ignored then return end
	if rec.who ~= run.char and not s.alertOthers then return end
	local rule = ns.Pricing:GetRule(rec.id)
	local alert = rule and rule.alert
	if alert == "never" then return end
	if alert ~= "always" then
		if rec.q == 0 or (rec.value or 0) < (s.alertThreshold or 0) then return end
		if s.alertMinQuality and (rec.q or 0) < s.alertMinQuality then return end
	end
	if s.alertInCombat == false and InCombatLockdown() and alert ~= "always" then return end
	A:Show(run, rec)
end)
