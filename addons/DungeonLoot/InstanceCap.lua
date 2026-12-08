-- DungeonLoot: instance cap tracker.
-- Classic rules allow a limited number of instances per hour (5), counted per account. An instance
-- counts from when you enter it until an hour after you LEAVE it (zone out or log out), which is
-- what the server checks.
--
-- Every time you enter a dungeon (or log in inside one) a new entry is logged straight away, so
-- the count is never behind. Once the copy's id is confirmed (see SeenGUID in Tracker.lua), an
-- entry for the same copy as the one before it is merged back into that one: running back in
-- after a hearth doesn't count twice. If the id can't be confirmed, the entry simply stays (safe
-- side). Entering as a ghost, or reloading the UI inside, continues the last entry.
--
-- The log is account-wide, newest first:
--   { t = entered, left = time or nil, mapID, name, shards = { [kind] = copy id } }
local _, ns = ...
local Cap = ns:NewModule("Cap")

local HOUR = 3600

local function Log()
	ns.db.instanceLog = ns.db.instanceLog or {}
	return ns.db.instanceLog
end

-- The entry for the instance you're standing in, or nil.
local function Current()
	local e = Log()[1]
	if e and not e.left and ns.Tracker and ns.Tracker.insideMap == e.mapID then return e end
	return nil
end

-- When an entry stops counting. The one you're in keeps counting until an hour after you leave.
local function Expires(e, now)
	if e == Current() then return now + HOUR end
	return (e.left or e.t or 0) + HOUR
end

local function Prune()
	local log, now = Log(), time()
	for i = #log, 1, -1 do
		if Expires(log[i], now) <= now then table.remove(log, i) end
	end
end

-- Dungeons and small raid instances (UBRS) count; raids with a lockout (MC, Onyxia ...) don't.
function Cap.Counts(instanceType, maxPlayers)
	if instanceType == "party" then return true end
	return instanceType == "raid" and maxPlayers and maxPlayers > 0 and maxPlayers <= 15 or false
end

-- You entered (or logged in inside) a dungeon. continued: a UI reload or a ghost run-back, which
-- carries on in the last entry instead of starting one.
function Cap:Entered(mapID, name, continued)
	if not mapID then return end
	local log, now = Log(), time()
	local last = log[1]
	if last and last.mapID == mapID and (continued or (UnitIsDeadOrGhost and UnitIsDeadOrGhost("player")))
		and Expires(last, now) > now then
		last.left = nil
		ns:Fire("CAP_CHANGED")
		return
	end
	-- An entry nobody closed (crash, disconnect) ends now at the latest.
	for _, e in ipairs(log) do
		if not e.left then e.left = now end
	end
	Prune()
	local entry = { t = now, mapID = mapID, name = name }
	table.insert(log, 1, entry)
	ns:Fire("CAP_CHANGED")
	-- Warn once it's clear this is a new copy (see SeenShard), or after a few seconds regardless.
	C_Timer.After(10, function()
		if Log()[1] == entry and not entry.warned then
			entry.warned = true
			self:Warn()
		end
	end)
end

-- You left the dungeon or logged out: its hour starts now.
function Cap:Left()
	local e = Log()[1]
	if e and not e.left then
		e.left = time()
		ns:Fire("CAP_CHANGED")
	end
end

-- The copy you're in is known (kind: which kind of GUID told us, as ids are only comparable within
-- a kind). If it's the same copy as the entry before, both are one instance.
function Cap:SeenShard(mapID, kind, shard)
	local log = Log()
	local cur = log[1]
	if not cur or cur.left or cur.mapID ~= mapID then return end
	cur.shards = cur.shards or {}
	if cur.shards[kind] then return end
	local now = time()
	for i = 2, #log do
		local e = log[i]
		if e.mapID == mapID then
			if e.shards and e.shards[kind] == shard and Expires(e, now) > now then
				table.remove(log, 1)
				e.left = nil
				ns.Print(string.format("same copy of |cffffffff%s|r as before, it doesn't count again (%d/%d this hour).",
					e.name or "the dungeon", self:Hour()))
				ns:Fire("CAP_CHANGED")
				return
			end
			break
		end
	end
	cur.shards[kind] = shard
	if not cur.warned then
		cur.warned = true
		self:Warn()
	end
end

-- Returns used, limit, and seconds until the next slot frees up (nil when none is used).
function Cap:Hour()
	local now, used, soonest = time(), 0, nil
	for _, e in ipairs(Log()) do
		local expires = Expires(e, now)
		if expires > now then
			used = used + 1
			if not soonest or expires < soonest then soonest = expires end
		end
	end
	return used, ns.settings.capHour or 5, soonest and (soonest - now) or nil
end

-- Color for a used/limit pair: green, yellow on the last slot, red when full.
function Cap.Color(used, limit)
	if used >= limit then return "ff6060" end
	if used >= limit - 1 then return "e6b450" end
	return "4dd973"
end

-- "3/5", plus "next 14m" (or "free in 14m" when full). short leaves the countdown out until full.
function Cap:Text(short)
	local used, limit, nextFree = self:Hour()
	local text = string.format("|cff%s%d/%d|r", Cap.Color(used, limit), used, limit)
	if nextFree and (used >= limit or not short) then
		text = text .. string.format(" |cff8c94a3%s %s|r", used >= limit and "free in" or "next", ns.DurationShort(nextFree))
	end
	return text
end

-- One line per counted instance: name, when you entered, and when it stops counting.
local function EntryLines(add)
	local now, cur = time(), Current()
	for _, e in ipairs(Log()) do
		local expires = Expires(e, now)
		if expires > now then
			local status = e == cur and "|cff4dd973you're in it|r"
				or string.format("frees in %s", ns.Duration(expires - now))
			add(string.format("%s %s", date("%H:%M", e.t), e.name or "?"), status)
		end
	end
end

function Cap:FillTooltip(tt)
	local used, limit, nextFree = self:Hour()
	tt:AddDoubleLine("Instances this hour", string.format("|cff%s%d / %d|r", Cap.Color(used, limit), used, limit), 0.7, 0.7, 0.7)
	EntryLines(function(left, right) tt:AddDoubleLine("  " .. left, right, 0.6, 0.6, 0.6, 1, 1, 1) end)
	if used >= limit and nextFree then
		tt:AddDoubleLine("  Next instance in", ns.Duration(nextFree), 0.6, 0.6, 0.6, 1, 0.38, 0.38)
	end
end

function Cap:Print()
	local used, limit, nextFree = self:Hour()
	ns.Print(string.format("%d of %d instances this hour%s.", used, limit,
		used >= limit and nextFree and (", next one in " .. ns.Duration(nextFree)) or ""))
	EntryLines(function(left, right) print("  " .. left .. "  |cff8c94a3" .. right .. "|r") end)
end

function Cap:Warn()
	if not ns.settings.capWarn then return end
	local used, limit, nextFree = self:Hour()
	if used >= limit then
		ns.Print(string.format("|cffff6060instance %d of %d this hour.|r The next new instance is possible in %s.",
			used, limit, ns.Duration(nextFree or 0)))
	elseif used == limit - 1 then
		ns.Print(string.format("|cffe6b450instance %d of %d this hour:|r one new instance left.", used, limit))
	end
end

function Cap:Reset()
	wipe(Log())
	ns:Fire("CAP_CHANGED")
end

function Cap:OnLogin()
	-- Logs from before 1.1.1 were oldest first and only knew when you entered.
	if not ns.db.capLogV2 then
		local log = Log()
		table.sort(log, function(a, b) return (a.t or 0) > (b.t or 0) end)
		for _, e in ipairs(log) do
			e.run = nil
			e.left = e.left or e.t
		end
		ns.db.capLogV2 = true
	end
	Prune()
end
