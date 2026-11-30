-- DungeonLoot: aggregate statistics over the saved run history.
-- Two numbers matter in a group: what you got (your loot + your coin) and each player's even
-- share (the run's total split over the group). Raw group totals are kept for the tooltips.
local _, ns = ...
local S = ns:NewModule("Stats")

S.PERIODS = {
	{ value = "session", label = "Session" },
	{ value = "today", label = "Today" },
	{ value = "week", label = "Week" },
	{ value = "all", label = "All" },
}

local cache = {}

ns:On("HISTORY_CHANGED", function() cache = {} end)

-------------------------------------------------------------------------------
-- Play sessions (per character): a session starts at login, unless you were playing within
-- the last couple of hours, and can be restarted by hand with /dl session new.
-------------------------------------------------------------------------------

function S:Session()
	ns.char.session = ns.char.session or { start = time(), last = time() }
	return ns.char.session
end

function S:NewSession()
	ns.char.session = { start = time(), last = time() }
	cache = {}
	ns:Fire("HISTORY_CHANGED")
end

function S:TouchSession()
	self:Session().last = time()
end

function S:OnLogin()
	local session = ns.char.session
	local gap = (ns.settings.sessionGap or 2) * 3600
	if not session or time() - (session.last or 0) > gap then
		ns.char.session = { start = time(), last = time() }
	end
	C_Timer.NewTicker(60, function()
		local run = ns.Tracker:GetRun()
		if run and run.state == "active" then S:TouchSession() end
	end)
end

ns:On("RUN_FINISHED", function() S:TouchSession() end)
-- Logging out counts as the end of play, so the gap to the next login is measured from here.
ns:RegisterEvent("PLAYER_LOGOUT", function() if ns.char then S:TouchSession() end end)
ns:On("RUN_STARTED", function() S:TouchSession() end)

local function PeriodStart(period)
	if period == "session" then
		return S:Session().start or 0
	elseif period == "today" then
		local d = date("*t")
		return time({ year = d.year, month = d.month, day = d.day, hour = 0 })
	elseif period == "week" then
		return time() - 7 * 86400
	end
	return 0
end

local function NewEntry(name)
	return {
		name = name, runs = 0, time = 0, total = 0, share = 0, mine = 0,
		best = 0, fastest = nil, bestItemValue = 0, last = 0, solo = 0,
	}
end

local function Add(e, run, t)
	e.runs = e.runs + 1
	e.time = e.time + t.duration
	e.total = e.total + t.total
	e.share = e.share + t.share
	e.mine = e.mine + t.mine
	if t.groupSize <= 1 then e.solo = e.solo + 1 end
	if t.share > e.best then e.best, e.bestRun = t.share, run end
	if t.duration >= 60 and (not e.fastest or t.duration < e.fastest) then e.fastest = t.duration end
	e.last = math.max(e.last, run.endTime or run.startTime or 0)
	local top = ns.Tracker:TopItems(run, 1)[1]
	if top and (top.value or 0) > e.bestItemValue then
		e.bestItemValue, e.bestItem = top.value, top.link
	end
end

local function PerHour(value, seconds)
	return seconds >= 60 and (value / seconds * 3600) or nil
end

local function Finish(e)
	local n = math.max(1, e.runs)
	e.avgTime = e.time / n
	e.avgTotal = e.total / n
	e.avgShare = e.share / n
	e.avgMine = e.mine / n
	e.gph = PerHour(e.total, e.time)          -- whole group
	e.shareGph = PerHour(e.share, e.time)     -- each player
	e.mineGph = PerHour(e.mine, e.time)       -- you
	e.luck = e.mine - e.share                 -- above 0: you got more than an even split
end

local function Build(period, includeLive)
	local T = ns.Tracker
	local since = PeriodStart(period)
	local mineOnly = period == "session" and UnitName("player")
	local map, list = {}, {}
	local overall = NewEntry("All dungeons")
	local runs = {}
	for _, run in ipairs(ns.db.history) do runs[#runs + 1] = run end
	local live = includeLive and T:GetRun()
	if live and not live.test then table.insert(runs, 1, live) end
	for _, run in ipairs(runs) do
		if not run.test and (run.startTime or 0) >= since and (not mineOnly or run.char == mineOnly) then
			local t = T:Totals(run)
			local key = run.instance or "?"
			local e = map[key]
			if not e then
				e = NewEntry(key)
				map[key] = e
				list[#list + 1] = e
			end
			Add(e, run, t)
			Add(overall, run, t)
		end
	end
	for _, e in ipairs(list) do Finish(e) end
	Finish(overall)
	table.sort(list, function(a, b) return a.last > b.last end)
	return { list = list, map = map, overall = overall, period = period }
end

function S:Get(period)
	period = period or ns.settings.statsPeriod or "all"
	local c = cache[period]
	-- "Today" and "Week" move with the clock, so those are rebuilt now and then.
	if not c or (period ~= "all" and period ~= "session" and time() - c.builtAt > 300) then
		c = Build(period)
		c.builtAt = time()
		cache[period] = c
	end
	return c
end

-- Session summary lines, including the run in progress.
function S:SessionLines(plain)
	local session = self:Session()
	local stats = Build("session", true)
	local o = stats.overall
	local M = plain and ns.MoneyPlain or function(c) return ns.Money(c, true) end
	if o.runs == 0 then return { "No runs this session yet." } end
	local lines = {}
	local head = string.format("Session (%s): %d run%s in %s - you earned %s", date("%H:%M", session.start),
		o.runs, o.runs == 1 and "" or "s", ns.DurationShort(o.time), M(o.mine))
	if o.mineGph then head = head .. string.format(" (%s/h)", M(o.mineGph)) end
	if o.shareGph and o.solo < o.runs then head = head .. string.format(" - each %s/h", M(o.shareGph)) end
	lines[1] = head
	local best, bestValue = nil, 0
	for _, e in ipairs(stats.list) do
		if e.best > bestValue then best, bestValue = e, e.best end
	end
	local parts = {}
	if best then parts[#parts + 1] = string.format("Best run: %s %s each", best.name, M(best.best)) end
	if o.bestItem then parts[#parts + 1] = string.format("Top drop: %s %s", o.bestItem, M(o.bestItemValue)) end
	if #parts > 0 then lines[2] = table.concat(parts, " - ") end
	if #stats.list > 1 then
		local per = {}
		for _, e in ipairs(stats.list) do per[#per + 1] = string.format("%s x%d", e.name, e.runs) end
		lines[#lines + 1] = "Dungeons: " .. table.concat(per, ", ")
	end
	return lines
end

function S:PrintSession()
	ns.Print("this session:")
	for _, line in ipairs(self:SessionLines(false)) do print("  " .. line) end
end

function S:ForDungeon(name)
	return self:Get("all").map[name]
end

-- How a live run is doing against your earlier runs of the same dungeon, compared on each
-- player's share per hour (so group size and who won the rolls don't skew it).
-- Returns nil until there is enough to compare, else { ratio, avgGph, gph, avgShare, avgTime, runs }.
local PACE_MIN_TIME = 180

function S:Pace(run)
	if not run or run.test or not run.instance then return nil end
	local e = self:Get("all").map[run.instance]
	if not e or e.runs < (ns.settings.paceMinRuns or 2) or not e.shareGph or e.shareGph <= 0 then return nil end
	local t = ns.Tracker:Totals(run)
	if t.duration < PACE_MIN_TIME or not t.shareGph then return nil end
	return {
		ratio = t.shareGph / e.shareGph, gph = t.shareGph, avgGph = e.shareGph,
		avgShare = e.avgShare, avgTime = e.avgTime, runs = e.runs, share = t.share,
	}
end

-- "+18%" in green or "-12%" in red.
function S:PaceText(p)
	if not p then return nil end
	local pct = math.floor((p.ratio - 1) * 100 + 0.5)
	local color = pct >= 5 and "4dd973" or (pct <= -5 and "ff6060" or "c7c7cf")
	return string.format("|cff%s%s%d%%|r", color, pct >= 0 and "+" or "", pct)
end

function S:FillPaceTooltip(tt, p)
	if not p then return end
	tt:AddDoubleLine("Pace vs your average", self:PaceText(p), 0.7, 0.7, 0.7)
	tt:AddDoubleLine("  Each, this run", ns.Money(p.gph, true) .. "|cff8c94a3/h|r", 0.6, 0.6, 0.6, 1, 1, 1)
	tt:AddDoubleLine(string.format("  Each, average of %d runs", p.runs), ns.Money(p.avgGph, true) .. "|cff8c94a3/h|r", 0.6, 0.6, 0.6, 1, 1, 1)
	tt:AddDoubleLine("  Average run", string.format("%s in %s", ns.Money(p.avgShare, true), ns.DurationShort(p.avgTime)), 0.6, 0.6, 0.6, 1, 1, 1)
end

-- Shared tooltip body for a stats entry (a dungeon or the overall summary).
function S:FillTooltip(tt, e)
	local function Line(label, value, r, g, b)
		tt:AddDoubleLine(label, value, r or 0.7, g or 0.7, b or 0.7, 1, 1, 1)
	end
	local function Rate(v) return v and (ns.Money(v, true) .. "|cff8c94a3/h|r") or "-" end
	Line("Runs", e.solo > 0 and string.format("%d  |cff8c94a3(%d solo)|r", e.runs, e.solo) or tostring(e.runs))
	Line("Average time", ns.Duration(e.avgTime))
	if e.fastest then Line("Fastest", ns.Duration(e.fastest)) end
	tt:AddLine(" ")
	tt:AddLine("You", 0.2, 0.84, 0.77)
	Line("  Per run", ns.Money(e.avgMine, true))
	Line("  Per hour", Rate(e.mineGph))
	Line("  Total earned", ns.Money(e.mine, true))
	local luck = e.luck or 0
	local luckText = (luck >= 0 and "|cff4dd973+" or "|cffff6060-") .. ns.MoneyPlain(math.abs(luck)) .. "|r"
	Line("  vs. an even split", luckText)
	tt:AddLine(" ")
	tt:AddLine("Each player (even split)", 0.2, 0.84, 0.77)
	Line("  Per run", ns.Money(e.avgShare, true))
	Line("  Per hour", Rate(e.shareGph))
	Line("  Best run", ns.Money(e.best, true))
	tt:AddLine(" ")
	tt:AddLine("Whole group", 0.2, 0.84, 0.77)
	Line("  Per run", ns.Money(e.avgTotal, true))
	Line("  Per hour", Rate(e.gph))
	if e.bestItem then
		tt:AddLine(" ")
		tt:AddLine("Best drop", 0.2, 0.84, 0.77)
		tt:AddDoubleLine(e.bestItem, ns.Money(e.bestItemValue, true))
	end
end
