-- DungeonLoot: colors, fonts and backdrop helpers for the flat dark look.
local _, ns = ...
local Theme = ns:NewModule("Theme")

local WHITE = "Interface\\Buttons\\WHITE8x8"
Theme.WHITE = WHITE

Theme.colors = {
	bg       = { 0.055, 0.060, 0.075, 0.95 },
	panel    = { 0.085, 0.092, 0.115, 1 },
	row      = { 1, 1, 1, 0.025 },
	rowHover = { 0.20, 0.84, 0.77, 0.12 },
	border   = { 0.16, 0.17, 0.21, 1 },
	accent   = { ns.ACCENT[1], ns.ACCENT[2], ns.ACCENT[3], 1 },
	text     = { 0.92, 0.93, 0.95, 1 },
	dim      = { 0.55, 0.58, 0.64, 1 },
	faint    = { 0.36, 0.38, 0.43, 1 },
	button   = { 0.13, 0.14, 0.17, 1 },
	buttonHi = { 0.18, 0.20, 0.24, 1 },
	active   = { 0.30, 0.85, 0.45, 1 },
	paused   = { 0.95, 0.72, 0.25, 1 },
	finished = { 0.55, 0.58, 0.64, 1 },
	ah       = { 0.40, 0.75, 1.00, 1 },
	vendor   = { 0.80, 0.70, 0.50, 1 },
	de       = { 0.78, 0.55, 1.00, 1 }, -- disenchant value
}

local FONT = STANDARD_TEXT_FONT or "Fonts\\FRIZQT__.TTF"

local function MakeFont(name, size, flags, color)
	local f = CreateFont(name)
	f:SetFont(FONT, size, flags or "")
	f:SetShadowColor(0, 0, 0, 0.8)
	f:SetShadowOffset(1, -1)
	local c = color or Theme.colors.text
	f:SetTextColor(c[1], c[2], c[3], c[4] or 1)
	return f
end

Theme.fonts = {
	title  = MakeFont("DungeonLootFontTitle", 13, ""),
	big    = MakeFont("DungeonLootFontBig", 20, ""),
	header = MakeFont("DungeonLootFontHeader", 15, ""),
	normal = MakeFont("DungeonLootFontNormal", 12, ""),
	small  = MakeFont("DungeonLootFontSmall", 10, "", Theme.colors.dim),
	tiny   = MakeFont("DungeonLootFontTiny", 9, "", Theme.colors.dim),
}

function Theme.Backdrop(frame, bg, border)
	if not frame.SetBackdrop then
		Mixin(frame, BackdropTemplateMixin)
		if frame.OnBackdropLoaded then frame:OnBackdropLoaded() end
	end
	frame:SetBackdrop({ bgFile = WHITE, edgeFile = WHITE, edgeSize = 1 })
	bg = bg or Theme.colors.bg
	border = border or Theme.colors.border
	frame:SetBackdropColor(bg[1], bg[2], bg[3], bg[4] or 1)
	frame:SetBackdropBorderColor(border[1], border[2], border[3], border[4] or 1)
end

function Theme.Solid(parent, color, layer)
	local t = parent:CreateTexture(nil, layer or "BACKGROUND")
	t:SetTexture(WHITE)
	t:SetVertexColor(color[1], color[2], color[3], color[4] or 1)
	return t
end

function Theme.Text(parent, font, justify)
	local fs = parent:CreateFontString(nil, "OVERLAY")
	fs:SetFontObject(Theme.fonts[font or "normal"])
	fs:SetJustifyH(justify or "LEFT")
	fs:SetWordWrap(false)
	return fs
end

function Theme.Hex(c)
	return string.format("%02x%02x%02x", c[1] * 255, c[2] * 255, c[3] * 255)
end

function Theme.Colorize(text, c)
	return "|cff" .. Theme.Hex(c) .. text .. "|r"
end
