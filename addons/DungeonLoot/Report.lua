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

-- Amounts in a report: whole gold from 10g up ("151g", not "151g 17s"), so the numbers that
-- matter are easy to read. Item values below 10g keep their silver.
local function Gold(copper)
	copper = copper or 0
	if copper >= 100000 then return ns.MoneyPlain(math.floor(copper / 10000 + 0.5) * 10000) end
	return ns.MoneyPlain(copper)
end

-- Report layout, most important first and the best drop last:
--   [DungeonLoot] Stratholme: 151g total, 30g each (5 players, 41m, 44g/h each)
--   Looted: Smallp 52g, Old Icebear 30g, ... + coin 21g split evenly
--   Best drops: [Four of Elementals] 4g 58s, [Righteous Orb] 7g 70s, {star} [Sapphiron's Scale Boots] 14g
function R:BuildLines(run)
	local T = ns.Tracker
	local t = T:Totals(run)
	local lines = {}
	local group = t.groupSize > 1

	local details = { ns.DurationShort(t.duration) }
	if group then table.insert(details, 1, t.groupSize .. " players") end
	if t.shareGph then details[#details + 1] = Gold(t.shareGph) .. (group and "/h each" or "/h") end
	local headline = group and string.format("%s total, %s each", Gold(t.total), Gold(t.share)) or Gold(t.total)
	lines[1] = string.format("[DungeonLoot] %s: %s (%s)", run.instance or "Run", headline, table.concat(details, ", "))

	-- Who looted what. Coin (and gear that went to the enchanter) is shared evenly, so it is one
	-- amount at the end instead of a part of every player's number.
	local splitParts = {}
	if t.groupCoin > 0 then splitParts[#splitParts + 1] = "coin " .. Gold(t.groupCoin) end
	if t.shared > 0 then splitParts[#splitParts + 1] = "disenchant " .. Gold(t.shared) end
	if group and ns.settings.reportLooters then
		local byLoot = {}
		for i, p in ipairs(t.players) do byLoot[i] = p end
		table.sort(byLoot, function(a, b) return a.items > b.items end)
		local pieces = {}
		for _, p in ipairs(byLoot) do
			if p.items > 0 then pieces[#pieces + 1] = string.format("%s %s", ShortName(p.name), Gold(p.items)) end
		end
		if #splitParts > 0 then
			pieces[#pieces + 1] = "+ " .. table.concat(splitParts, " and ") .. " split evenly"
		end
		if #pieces > 0 then Pack(lines, "Looted: ", pieces) end
	elseif not group then
		local parts = { "items " .. Gold(t.items - t.shared) }
		for _, part in ipairs(splitParts) do parts[#parts + 1] = part end
		if t.trash > 0 then parts[#parts + 1] = "trash " .. Gold(t.trash) end
		lines[#lines + 1] = "From " .. table.concat(parts, ", ")
	end

	-- Best drops last, cheapest first, so the biggest one closes the report. The best one gets a star.
	local top = T:TopItems(run, ns.settings.reportTopN or 3)
	if #top > 0 then
		local pieces = {}
		for i = #top, 1, -1 do
			local r = top[i]
			local qty = (r.qty or 1) > 1 and (" x" .. r.qty) or ""
			pieces[#pieces + 1] = string.format("%s%s%s %s", i == 1 and "{rt1} " or "", r.link, qty, Gold(r.value))
		end
		Pack(lines, #top == 1 and "Best drop: " or "Best drops: ", pieces)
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
			-- Raid icon codes only turn into icons in real chat; print them as textures.
			line = line:gsub("^%[DungeonLoot%] ", ""):gsub("{rt(%d)}", "|TInterface\\TargetingFrame\\UI-RaidTargetingIcon_%1:0|t")
			print(ns.PREFIX .. ": " .. line)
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
