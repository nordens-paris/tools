-- DungeonLoot: talking to other copies of the addon (hidden addon messages, never chat).
--  * Version check: says hello to the guild on login and to the group when you join one. Anyone
--    with an older version gets told (once a session) that a newer one exists.
--  * Group sync: while a run is going, each DungeonLoot user sends the coin they looted to the
--    group, so coin per player is exact for them instead of an estimate.
-- Messages: "V:<version>" hello, "R:<version>" reply, "C:<copper>" coin looted since last send.
local _, ns = ...
local Sync = ns:NewModule("Sync")

local PREFIX = "DungeonLoot"
local SEND = (C_ChatInfo and C_ChatInfo.SendAddonMessage) or SendAddonMessage
local COIN_DELAY = 3 -- seconds to gather coin before sending, so a burst of kills is one message

Sync.versions = {}       -- player key -> version seen this session
local replied = {}       -- player key -> true once we answered their hello
local newerNoticed       -- the newer version we already told the user about
local pendingCoin = 0
local flushQueued

-- "1.2.10" > "1.2.9"
local function Newer(a, b)
	local function Parts(v)
		local t = {}
		for n in tostring(v or ""):gmatch("%d+") do t[#t + 1] = tonumber(n) end
		return t
	end
	local pa, pb = Parts(a), Parts(b)
	for i = 1, math.max(#pa, #pb) do
		local x, y = pa[i] or 0, pb[i] or 0
		if x ~= y then return x > y end
	end
	return false
end
Sync.Newer = Newer

local function GroupChannel()
	if LE_PARTY_CATEGORY_INSTANCE and IsInGroup(LE_PARTY_CATEGORY_INSTANCE) then return "INSTANCE_CHAT" end
	if IsInRaid() then return "RAID" end
	if IsInGroup() then return "PARTY" end
	return nil
end

local function Send(msg, channel, target)
	if not SEND or not channel then return end
	pcall(SEND, PREFIX, msg, channel, target)
end

local function Key(name)
	return ns.Tracker.PlayerKey(name)
end

local function IsMe(sender)
	return Key(sender) == Key(UnitName("player") or "")
end

function Sync:Hello(channel)
	if ns.settings.versionCheck == false and channel == "GUILD" then return end
	Send("V:" .. ns.VERSION, channel)
end

local function NoteVersion(sender, version)
	local key = Key(sender)
	Sync.versions[key] = version
	local run = ns.Tracker:GetRun()
	if run and run.presence and UnitInParty and (UnitInParty(sender) or UnitInRaid(sender) or UnitInParty(key) or UnitInRaid(key)) then
		run.addonUsers = run.addonUsers or {}
		run.addonUsers[key] = version
	end
	if ns.settings.versionCheck ~= false and Newer(version, ns.VERSION) and (not newerNoticed or Newer(version, newerNoticed)) then
		newerNoticed = version
		ns.Print(string.format("a newer version is out: |cffffffffv%s|r (you have v%s). Ask |cffffffff%s|r for it.",
			version, ns.VERSION, Ambiguate and Ambiguate(sender, "short") or sender))
	end
end

-- Coin you looted goes out to the group a moment later, bundled.
local function FlushCoin()
	flushQueued = nil
	if pendingCoin <= 0 then return end
	local channel = GroupChannel()
	if channel then Send("C:" .. pendingCoin, channel) end
	pendingCoin = 0
end

ns:On("MONEY_LOOTED", function(run, copper)
	if ns.settings.groupSync == false or not run or run.test or not GroupChannel() then return end
	pendingCoin = pendingCoin + copper
	if not flushQueued then
		flushQueued = true
		C_Timer.After(COIN_DELAY, FlushCoin)
	end
end)

local function OnCoin(sender, copper)
	local run = ns.Tracker:GetRun()
	if not run or not run.presence or run.state ~= "active" or ns.settings.groupSync == false then return end
	local key = Key(sender)
	run.syncCoin = run.syncCoin or {}
	run.syncCoin[key] = (run.syncCoin[key] or 0) + copper
	run.addonUsers = run.addonUsers or {}
	run.addonUsers[key] = run.addonUsers[key] or Sync.versions[key] or true
	run.present = run.present or {}
	run.present[key] = true
	ns:Fire("RUN_UPDATED", run)
end

ns:RegisterEvent("CHAT_MSG_ADDON", function(_, prefix, msg, channel, sender)
	if prefix ~= PREFIX or type(msg) ~= "string" or type(sender) ~= "string" then return end
	if not ns.canaccess(msg) or not ns.canaccess(sender) or IsMe(sender) then return end
	local kind, value = msg:match("^(%a):(.+)$")
	if kind == "V" or kind == "R" then
		NoteVersion(sender, value)
		-- Answer a hello so the sender learns about us: always within the group (so both sides
		-- know who has the addon), and in the guild only when they are behind.
		local key = Key(sender)
		if kind == "V" and not replied[key] then
			local inGroup = channel == "PARTY" or channel == "RAID" or channel == "INSTANCE_CHAT"
			if inGroup or (channel == "GUILD" and Newer(ns.VERSION, value)) then
				replied[key] = true
				Send("R:" .. ns.VERSION, "WHISPER", sender)
			end
		end
	elseif kind == "C" then
		local copper = tonumber(value)
		if copper and copper > 0 and copper < 1e8 then OnCoin(sender, copper) end
	end
end)

-- Say hello to a group when you join it (and when a new run starts in one).
local wasInGroup
ns:RegisterEvent("GROUP_ROSTER_UPDATE", function()
	local inGroup = IsInGroup()
	if inGroup and not wasInGroup then
		C_Timer.After(2, function()
			local channel = GroupChannel()
			if channel then Sync:Hello(channel) end
		end)
	end
	wasInGroup = inGroup
end)

ns:On("RUN_STARTED", function(run)
	if run and not run.test then
		local channel = GroupChannel()
		if channel then Sync:Hello(channel) end
	end
end)

function Sync:OnLogin()
	if C_ChatInfo and C_ChatInfo.RegisterAddonMessagePrefix then
		C_ChatInfo.RegisterAddonMessagePrefix(PREFIX)
	elseif RegisterAddonMessagePrefix then
		RegisterAddonMessagePrefix(PREFIX)
	end
	wasInGroup = IsInGroup()
	C_Timer.After(10, function()
		if IsInGuild() then self:Hello("GUILD") end
		local channel = GroupChannel()
		if channel then self:Hello(channel) end
	end)
end

-- Who in the current group has the addon, for /dl who.
function Sync:PrintGroup()
	if not IsInGroup() then
		ns.Print("you are not in a group.")
		return
	end
	local with, without = {}, {}
	local units = {}
	if IsInRaid() then
		for i = 1, GetNumGroupMembers() do units[#units + 1] = "raid" .. i end
	else
		units[1] = "player"
		for i = 1, GetNumSubgroupMembers() do units[#units + 1] = "party" .. i end
	end
	for _, unit in ipairs(units) do
		local name = UnitName(unit)
		if name and ns.canaccess(name) then
			local version = UnitIsUnit(unit, "player") and ns.VERSION or self.versions[Key(name)]
			if version then
				with[#with + 1] = string.format("%s |cff8c94a3v%s|r", name, version)
			else
				without[#without + 1] = name
			end
		end
	end
	ns.Print("DungeonLoot in this group: " .. (#with > 0 and table.concat(with, ", ") or "nobody"))
	if #without > 0 then ns.Print("without it: |cff8c94a3" .. table.concat(without, ", ") .. "|r") end
end
