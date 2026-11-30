-- DungeonLoot: instance cap tracker.
-- Classic rules allow a limited number of new instances per hour (5), counted per account. Every
-- tracked run that starts in a dungeon is logged here (account-wide). Re-entering the same copy
-- doesn't count: once the run sees the copy's id (the zoneUID in creature GUIDs) a second entry
-- for that copy within the hour is merged away.
local _, ns = ...
local Cap = ns:NewModule("Cap")

local HOUR = 3600

local function Log()
	ns.db.instanceLog = ns.db.instanceLog or {}
	return ns.db.instanceLog
end

local function Prune()
	local log, now = Log(), time()
	for i = #log, 1, -1 do
		if now - (log[i].t or 0) >= HOUR then table.remove(log, i) end
	end
end

local function FindEntry(run)
	for _, e in ipairs(Log()) do
		if e.run == run.id then return e end
	end
end

function Cap:OnRunStarted(run)
	if not run or run.test or not run.mapID then return end
	if FindEntry(run) then return end
	Prune()
	table.insert(Log(), { t = run.startTime or time(), mapID = run.mapID, name = run.instance, run = run.id })
	self:SetShard(run, run.shard)
	self:Warn()
	ns:Fire("CAP_CHANGED")
end

-- Called once the run knows which copy of the dungeon it is in.
function Cap:SetShard(run, shard)
	if not shard then return end
	local entry = FindEntry(run)
	if not entry then return end
	entry.shard = shard
	local log, now = Log(), time()
	for _, e in ipairs(log) do
		if e ~= entry and e.mapID == entry.mapID and e.shard == shard and now - e.t < HOUR then
			-- Same copy as an earlier entry (stopped and restarted inside): it counted once already.
			for j, x in ipairs(log) do
				if x == entry then table.remove(log, j) break end
			end
			e.run = run.id
			ns:Fire("CAP_CHANGED")
			return
		end
	end
end

-- Returns used, limit, and seconds until the oldest entry leaves the hour (nil when none).
function Cap:Hour()
	local now, used, oldest = time(), 0, nil
	for _, e in ipairs(Log()) do
		if now - (e.t or 0) < HOUR then
			used = used + 1
			if not oldest or e.t < oldest then oldest = e.t end
		end
	end
	return used, ns.settings.capHour or 5, oldest and (oldest + HOUR - now) or nil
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

function Cap:FillTooltip(tt)
	local used, limit, nextFree = self:Hour()
	tt:AddDoubleLine("Instances this hour", string.format("|cff%s%d / %d|r", Cap.Color(used, limit), used, limit), 0.7, 0.7, 0.7)
	if nextFree then tt:AddDoubleLine("  Next slot frees in", ns.Duration(nextFree), 0.6, 0.6, 0.6, 1, 1, 1) end
end

function Cap:Warn()
	if not ns.settings.capWarn then return end
	local used, limit, nextFree = self:Hour()
	if used >= limit then
		ns.Print(string.format("|cffff6060instance %d of %d this hour.|r You can't enter a new instance for %s.",
			used, limit, ns.Duration(nextFree or 0)))
	elseif used == limit - 1 then
		ns.Print(string.format("|cffe6b450instance %d of %d this hour:|r one new instance left. Next slot frees in %s.",
			used, limit, ns.Duration(nextFree or 0)))
	end
end

function Cap:Reset()
	wipe(Log())
	ns:Fire("CAP_CHANGED")
end

function Cap:OnLogin()
	Prune()
	-- A live run from before this version (or a crash) might not be logged yet.
	local run = ns.Tracker:GetRun()
	if run and run.mapID and not run.test and not FindEntry(run) and time() - (run.startTime or 0) < HOUR then
		table.insert(Log(), { t = run.startTime, mapID = run.mapID, name = run.instance, run = run.id, shard = run.shard })
	end
end

ns:On("RUN_STARTED", function(run) Cap:OnRunStarted(run) end)
