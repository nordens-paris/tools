-- DungeonLoot: post a run summary to chat.
local _, ns = ...
local R = ns:NewModule("Report")

local MAX_LEN = 250 -- chat messages are capped at 255 bytes, links included
local SendChat = (C_ChatInfo and C_ChatInfo.SendChatMessage) or SendChatMessage

R.CHANNELS = {
	{ value = "AUTO", label = "Auto (instance / raid / party)" },
	{ value = "PARTY", label = "Party" },
	{ value = "RAID", label = "Raid" },
	{ value = "INSTANCE_CHAT", label = "Instance" },
	{ value = "SAY", label = "Say" },
	{ value = "GUILD", label = "Guild" },
	{ value = "SELF", label = "Only me (chat frame)" },
}

local ALIASES = { P = "PARTY", PARTY = "PARTY", R = "RAID", RAID = "RAID", I = "INSTANCE_CHAT", INSTANCE = "INSTANCE_CHAT",
	S = "SAY", SAY = "SAY", G = "GUILD", GUILD = "GUILD", SELF = "SELF", ME = "SELF", PRINT = "SELF", AUTO = "AUTO" }

function R:ResolveChannel(pref)
	pref = ALIASES[pref or ""] or pref or ns.settings.reportChannel or "AUTO"
	local inInstanceGroup = LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE)
	if pref == "AUTO" then
		if inInstanceGroup then return "INSTANCE_CHAT" end
		if IsInRaid() then return "RAID" end
		if IsInGroup() then return "PARTY" end
		return "SELF"
	elseif pref == "PARTY" then
		if IsInGroup(LE_PARTY_CATEGORY_HOME) or (not LE_PARTY_CATEGORY_HOME and IsInGroup()) then return "PARTY" end
		if inInstanceGroup then return "INSTANCE_CHAT" end
		return "SELF"
	elseif pref == "RAID" then
		if IsInRaid() then return "RAID" end
		return IsInGroup() and "PARTY" or "SELF"
	elseif pref == "INSTANCE_CHAT" then
		return inInstanceGroup and "INSTANCE_CHAT" or (IsInGroup() and "PARTY" or "SELF")
	elseif pref == "GUILD" then
		return IsInGuild() and "GUILD" or "SELF"
	end
	return pref
end

local function ShortName(name)
	return (Ambiguate and name and Ambiguate(name, "short")) or name or "?"
end

-- Appends comma separated pieces to lines, starting a new line whenever one would grow too long.
local function Pack(lines, head, pieces)
	local cur = head
	local first = true
	for _, piece in ipairs(pieces) do
		local add = (first and "" or ", ") .. piece
		if #cur + #add > MAX_LEN and not first then
			lines[#lines + 1] = cur
			cur = "  " .. piece
		else
			cur = cur .. add
		end
		first = false
	end
	if not first then lines[#lines + 1] = cur end
end

function R:BuildLines(run)
	local T = ns.Tracker
	local t = T:Totals(run)
	local M = ns.MoneyPlain
	local lines = {}

	local parts = { "items " .. M(t.items) }
	if t.trash > 0 then parts[#parts + 1] = "trash " .. M(t.trash) end
	if t.groupCoin > 0 then parts[#parts + 1] = "coin " .. M(t.groupCoin) end
	local head = string.format("[DungeonLoot] %s - %s - total %s (%s)", run.instance or "Run",
		ns.DurationShort(t.duration), M(t.total), table.concat(parts, ", "))
	if t.gph then head = head .. string.format(" - %s/h", M(t.gph)) end
	if t.gphEach then head = head .. string.format(" (%s/h per player)", M(t.gphEach)) end
	lines[1] = head

	local top = T:TopItems(run, ns.settings.reportTopN or 3)
	if #top > 0 then
		local pieces = {}
		for _, r in ipairs(top) do
			local qty = (r.qty or 1) > 1 and ("x" .. r.qty .. " ") or ""
			pieces[#pieces + 1] = string.format("%s %s%s", r.link, qty, M(r.value))
		end
		Pack(lines, "Top drops: ", pieces)
	end

	if ns.settings.reportLooters and #t.players > 1 then
		local pieces = {}
		local byLoot = {}
		for i, p in ipairs(t.players) do byLoot[i] = p end
		table.sort(byLoot, function(a, b) return a.items > b.items end)
		for _, p in ipairs(byLoot) do
			pieces[#pieces + 1] = string.format("%s %s", ShortName(p.name), M(p.items))
		end
		-- Coin is split evenly, so it's only in the total, not per player.
		Pack(lines, "Loot per player: ", pieces)
	end
	return lines
end

function R:Send(run, channelPref)
	if not run then
		ns.Print("nothing to report yet.")
		return
	end
	self:SendLines(self:BuildLines(run), channelPref)
end

-- The session summary (/dl session report, or right-click Report).
function R:SendSession(channelPref)
	local lines = ns.Stats:SessionLines(true)
	lines[1] = "[DungeonLoot] " .. lines[1]
	for i, line in ipairs(lines) do
		if #line > MAX_LEN then lines[i] = line:sub(1, MAX_LEN - 3) .. "..." end
	end
	self:SendLines(lines, channelPref)
end

function R:SendLines(lines, channelPref)
	local channel = self:ResolveChannel(channelPref)
	if channel == "SELF" then
		for _, line in ipairs(lines) do
			print(ns.PREFIX .. ": " .. (line:gsub("^%[DungeonLoot%] ", "")))
		end
		return
	end
	if C_ChatInfo and C_ChatInfo.InChatMessagingLockdown and C_ChatInfo.InChatMessagingLockdown() then
		ns.Print("chat is locked right now (combat in an encounter). Try again in a moment.")
		return
	end
	for i, line in ipairs(lines) do
		C_Timer.After((i - 1) * 0.3, function()
			local ok, err = pcall(SendChat, line, channel)
			if not ok then ns.Print("could not post: " .. tostring(err)) end
		end)
	end
end
