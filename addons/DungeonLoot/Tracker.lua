-- DungeonLoot: run lifecycle and loot / money parsing.
--
-- A run is "active" while you are inside the dungeon, "paused" while you are outside (a ghost
-- run-back or a quick trip to a vendor), and "finished" when the instance is reset, you enter a
-- different instance, you stay out longer than the pause timeout, or you stop it yourself.
local _, ns = ...
local T = ns:NewModule("Tracker")
local P = ns.Pricing

local time, tonumber, ipairs, pairs = time, tonumber, ipairs, pairs
local GetInstanceInfo = GetInstanceInfo

function T:GetRun()
	return ns.char and ns.char.current
end

local function PlayerName()
	return (UnitName("player"))
end

-------------------------------------------------------------------------------
-- Chat message patterns (built from the client's own localized strings)
-------------------------------------------------------------------------------

local function ToPattern(fmt)
	if type(fmt) ~= "string" then return nil end
	fmt = fmt:gsub("%%%d%$", "%%")                         -- "%1$s" -> "%s"
	fmt = fmt:gsub("([%^%$%(%)%.%[%]%*%+%-%?])", "%%%1")   -- escape magic characters
	fmt = fmt:gsub("%%s", "(.+)"):gsub("%%d", "(%%d+)")
	return "^" .. fmt
end

local lootPatterns = {}
local function AddPattern(global, isSelf, pushed)
	local p = ToPattern(_G[global])
	if p then lootPatterns[#lootPatterns + 1] = { pattern = p, self = isSelf, pushed = pushed } end
end
-- Multiple-quantity forms first: the single forms would otherwise swallow the "x5".
AddPattern("LOOT_ITEM_SELF_MULTIPLE", true, false)
AddPattern("LOOT_ITEM_PUSHED_SELF_MULTIPLE", true, true)
AddPattern("LOOT_ITEM_SELF", true, false)
AddPattern("LOOT_ITEM_PUSHED_SELF", true, true)
AddPattern("LOOT_ITEM_MULTIPLE", false, false)
AddPattern("LOOT_ITEM_PUSHED_MULTIPLE", false, true)
AddPattern("LOOT_ITEM", false, false)
AddPattern("LOOT_ITEM_PUSHED", false, true)

-- Players are keyed by name without realm: the roster gives "Name-Realm" for
-- players from another realm while loot messages may give just "Name".
local function ShortName(name)
	if not name then return nil end
	return (name:gsub("%-.*$", ""))
end
T.ShortName = ShortName

-- One key per player: the character name alone, without surname or realm.
local function PlayerKey(name)
	if not name then return nil end
	return (ShortName(name):match("^%S+")) or name
end
T.PlayerKey = PlayerKey

local function CleanName(name)
	if not name then return nil end
	name = name:gsub("|Hplayer:.-|h%[?(.-)%]?|h", "%1"):gsub("|c%x%x%x%x%x%x%x%x", ""):gsub("|r", "")
	return ShortName(name)
end

-- Merges "Name-Realm" and "Name" entries in runs saved before names were shortened.
function T:NormalizeNames(run)
	if not run or run.namesShort then return end
	for _, r in ipairs(run.items or {}) do r.who = ShortName(r.who) end
	if run.party then
		local merged = {}
		for name, class in pairs(run.party) do
			local short = ShortName(name)
			merged[short] = merged[short] or class
		end
		run.party = merged
	end
	run.namesShort = true
end

-- Returns looter, itemLink, quantity, pushed
function T:ParseLoot(msg)
	for _, p in ipairs(lootPatterns) do
		local a, b, c = msg:match(p.pattern)
		if a then
			local who, link, qty
			if p.self then
				who, link, qty = PlayerName(), a, b
			else
				who, link, qty = CleanName(a), b, c
			end
			if link and link:find("|Hitem:", 1, true) then
				return who, link, tonumber(qty) or 1, p.pushed
			end
		end
	end
end

local GOLD_PTN = GOLD_AMOUNT and GOLD_AMOUNT:gsub("%%d", "(%%d+)")
local SILVER_PTN = SILVER_AMOUNT and SILVER_AMOUNT:gsub("%%d", "(%%d+)")
local COPPER_PTN = COPPER_AMOUNT and COPPER_AMOUNT:gsub("%%d", "(%%d+)")

-- "Your share of the loot is ..." means the coin was split with the group nearby.
local SPLIT_PREFIX = LOOT_MONEY_SPLIT and LOOT_MONEY_SPLIT:match("^(.-)%%s")
function T:IsSplitMoney(msg)
	return SPLIT_PREFIX ~= nil and SPLIT_PREFIX ~= "" and msg:sub(1, #SPLIT_PREFIX) == SPLIT_PREFIX
end

function T:ParseMoney(msg)
	local g = GOLD_PTN and tonumber(msg:match(GOLD_PTN)) or 0
	local s = SILVER_PTN and tonumber(msg:match(SILVER_PTN)) or 0
	local c = COPPER_PTN and tonumber(msg:match(COPPER_PTN)) or 0
	return g * 10000 + s * 100 + c
end

local RESET_PTN = ToPattern(INSTANCE_RESET_SUCCESS)

-- "The Deadmines" vs "Deadmines": instance names are compared loosely.
local function SameName(a, b)
	if not a or not b then return false end
	if a == b then return true end
	local function norm(s) return (s:lower():gsub("^the ", ""):gsub("[^%a]", "")) end
	a, b = norm(a), norm(b)
	return a ~= "" and b ~= "" and (a == b or a:find(b, 1, true) ~= nil or b:find(a, 1, true) ~= nil)
end

-------------------------------------------------------------------------------
-- Records and totals
-------------------------------------------------------------------------------

function T:ValueRecord(rec)
	local r = P:Evaluate(rec.link)
	if not r then
		rec.pending = true
		return false
	end
	rec.pending = nil
	rec.unit, rec.src = r.unit, r.source
	rec.value = r.unit * (rec.qty or 1)
	rec.vendor, rec.ah, rec.age, rec.ahFrom = r.vendor, r.ah, r.age, r.ahFrom
	rec.de = r.de
	-- Gear the enchanter takes to disenchant is the group's: its value is split evenly.
	rec.shared = (r.source == "de" and ns.settings.deSplit) or nil
	rec.stale = r.stale or nil
	rec.noAH = r.noAH or nil
	rec.closeToVendor = r.closeToVendor or nil
	rec.rule = r.rule
	rec.ignored = r.ignored or nil
	rec.tradeable = r.tradeable or nil
	rec.q, rec.bind = r.quality, r.bind
	return true
end

function T:AddLoot(run, who, link, qty, pushed)
	local rec = { link = link, id = P.ItemID(link), qty = qty or 1, who = who, t = time(), pushed = pushed or nil }
	table.insert(run.items, rec)
	if self:ValueRecord(rec) then
		ns:Fire("RUN_UPDATED", run, rec)
		ns:Fire("LOOT_RECORDED", run, rec)
	else
		ns:Fire("RUN_UPDATED", run)
		P:WhenReady(link, function()
			if self:ValueRecord(rec) then
				ns:Fire("RUN_UPDATED", run, rec)
				ns:Fire("LOOT_RECORDED", run, rec)
			end
		end)
	end
	return rec
end

function T:Duration(run)
	if not run or not run.startTime then return 0 end
	local stop = run.endTime or (run.state == "paused" and run.pausedAt) or time()
	return math.max(0, stop - run.startTime)
end

-- Items are everything anyone in the group looted; coin is your own share, groupCoin the whole group's.
-- shared is the disenchant value split evenly over the group (in items too, but not in anyone's loot).
function T:Totals(run)
	local t = { items = 0, trash = 0, coin = run and run.coin or 0, groupCoin = 0, count = 0, mine = 0, byWho = {}, countBy = {}, players = {}, pending = 0, ah = 0, vendor = 0, de = 0, shared = 0 }
	if not run then
		t.total, t.duration = 0, 0
		return t
	end
	for _, r in ipairs(run.items) do
		local v = r.value or 0
		if r.pending then t.pending = t.pending + 1 end
		if r.q == 0 then
			t.trash = t.trash + v
		else
			t.items = t.items + v
		end
		if r.src == "ah" then t.ah = t.ah + v
		elseif r.src == "de" then t.de = t.de + v
		else t.vendor = t.vendor + v end
		if r.shared then t.shared = t.shared + v end
		if not r.ignored then t.count = t.count + (r.qty or 1) end
		if r.who and not r.ignored then
			t.byWho[r.who] = (t.byWho[r.who] or 0) + (r.shared and 0 or v)
			t.countBy[r.who] = (t.countBy[r.who] or 0) + (r.qty or 1)
		end
		if r.who == run.char and not r.shared then t.mine = t.mine + v end
	end
	t.mine = t.mine + t.coin

	-- Players. The roster gives the character name ("Kimjong") while loot messages can carry the
	-- surname too ("Kimjong Jonas"), so the same player is merged by PlayerKey and shown by the
	-- longest name seen.
	local byKey = {}
	t.players = {}
	local function AddPlayer(name)
		if not name then return end
		local key = PlayerKey(name)
		local p = byKey[key]
		if not p then
			p = { name = name, key = key, items = 0, drops = 0, coin = 0 }
			byKey[key] = p
			t.players[#t.players + 1] = p
		elseif #name > #p.name then
			p.name = name
		end
		p.class = p.class or (run.party and run.party[name]) or nil
	end
	local youKey = PlayerKey(run.char or "")
	AddPlayer(run.char)
	for name in pairs(t.byWho) do AddPlayer(name) end

	if run.presence then
		-- Runs that track who was actually in the dungeon: the group size is the most players
		-- that were together at once, and coin is credited to whoever was nearby when it dropped.
		-- Players running DungeonLoot send their exact coin, which replaces the estimate.
		for key in pairs(run.present or {}) do
			if not byKey[key] then
				for name in pairs(run.party or {}) do
					if PlayerKey(name) == key then AddPlayer(name) end
				end
				if not byKey[key] then AddPlayer(key) end
			end
		end
		for key in pairs(run.syncCoin or {}) do if not byKey[key] then AddPlayer(key) end end
		t.groupCoin = 0
		for _, p in ipairs(t.players) do
			if p.key == youKey then
				p.coin, p.coinExact = t.coin, true
			elseif run.syncCoin and run.syncCoin[p.key] then
				p.coin, p.coinExact = run.syncCoin[p.key], true
			else
				p.coin = run.coinBy and run.coinBy[p.key] or 0
			end
			p.addon = run.addonUsers and run.addonUsers[p.key] or nil
			t.groupCoin = t.groupCoin + p.coin
		end
		t.groupSize = math.max(1, run.peak or 1)
	else
		-- Older runs only know the biggest roster seen, which also counted people who were
		-- grouped but never came in, or who grouped up outside for the next run. The players who
		-- looted something are the better guess for who was there.
		t.groupSize = math.max(1, #t.players)
		for _, p in ipairs(t.players) do p.coin = t.coin end
		t.groupCoin = t.coin * t.groupSize
		t.estimated = true
	end
	t.total = t.items + t.trash + t.groupCoin
	t.sharedEach = t.shared / t.groupSize
	t.mine = t.mine + t.sharedEach
	for _, p in ipairs(t.players) do
		p.shared = t.sharedEach
		p.total = p.items + p.coin + p.shared
		p.you = p.key == youKey
	end
	for name, value in pairs(t.byWho) do
		local p = byKey[PlayerKey(name)]
		p.items = p.items + value
		p.total = p.total + value
		p.drops = p.drops + (t.countBy[name] or 0)
	end
	table.sort(t.players, function(a, b)
		if a.total == b.total then return a.name < b.name end
		return a.total > b.total
	end)
	t.duration = self:Duration(run)
	t.gph = t.duration >= 60 and (t.total / t.duration * 3600) or nil
	-- Gold per hour per player: the run's value split evenly over the group (nil when solo).
	t.gphEach = t.gph and t.groupSize > 1 and (t.gph / t.groupSize) or nil
	t.share = t.total / t.groupSize
	t.shareGph = t.gph and (t.gph / t.groupSize) or nil
	t.mineGph = t.duration >= 60 and (t.mine / t.duration * 3600) or nil
	t.luck = t.mine - t.share
	return t
end

-- Highest value records first.
function T:TopItems(run, n, includeGreys)
	local list = {}
	for _, r in ipairs(run.items) do
		if (r.value or 0) > 0 and (includeGreys or r.q ~= 0) then list[#list + 1] = r end
	end
	table.sort(list, function(a, b) return (a.value or 0) > (b.value or 0) end)
	if n and #list > n then
		for i = #list, n + 1, -1 do list[i] = nil end
	end
	return list
end

-------------------------------------------------------------------------------
-- Run lifecycle
-------------------------------------------------------------------------------

function T:UpdateRoster()
	local run = self:GetRun()
	if not run then return end
	run.party = run.party or {}
	local function Add(unit)
		local name = UnitName(unit)
		if name and ns.canaccess(name) and name ~= UNKNOWNOBJECT then
			local _, class = UnitClass(unit)
			run.party[name] = class or run.party[name] or false
		end
	end
	Add("player")
	if run.state == "active" then
		run.maxGroup = math.max(run.maxGroup or 1, IsInGroup() and GetNumGroupMembers() or 1)
	end
	if IsInRaid() then
		for i = 1, GetNumGroupMembers() do Add("raid" .. i) end
	else
		for i = 1, GetNumSubgroupMembers() do Add("party" .. i) end
	end
end

local function GroupUnits()
	local units = {}
	if IsInRaid() then
		for i = 1, GetNumGroupMembers() do units[#units + 1] = "raid" .. i end
	else
		for i = 1, GetNumSubgroupMembers() do units[#units + 1] = "party" .. i end
	end
	return units
end

-- Group members close enough to see right now (you included), as a set of player keys.
function T:NearbyPlayers()
	local near, n = { [PlayerKey(PlayerName() or "?")] = true }, 1
	for _, unit in ipairs(GroupUnits()) do
		if not UnitIsUnit(unit, "player") and UnitIsConnected(unit) and UnitIsVisible(unit) then
			local name = UnitName(unit)
			if name and ns.canaccess(name) and name ~= UNKNOWNOBJECT then
				local key = PlayerKey(name)
				if not near[key] then
					near[key] = true
					n = n + 1
				end
			end
		end
	end
	return near, n
end

-- Notes who is in the dungeon with you and the most players together at once.
function T:UpdatePresence(run)
	run = run or self:GetRun()
	if not run or not run.presence or run.state ~= "active" or run.test then return end
	run.present = run.present or {}
	local near, n = self:NearbyPlayers()
	for key in pairs(near) do run.present[key] = true end
	if n > (run.peak or 0) then run.peak = n end
end

function T:NewRun(name, mapID, difficulty, instanceType, manual, startTime)
	local _, class = UnitClass("player")
	local run = {
		id = string.format("%d-%04d", time(), math.random(0, 9999)),
		instance = name or "Manual run", mapID = mapID, difficulty = difficulty, instanceType = instanceType,
		startTime = startTime or time(), lastSeen = time(), state = "active", manual = manual or nil,
		char = PlayerName(), realm = GetRealmName(), class = class,
		items = {}, coin = 0, party = {}, namesShort = true,
		presence = true, present = {}, peak = 1, coinBy = {}, syncCoin = {}, addonUsers = {},
	}
	ns.char.current = run
	self:UpdateRoster()
	self:UpdatePresence(run)
	ns.Print(string.format("tracking |cffffffff%s|r.", run.instance))
	ns:Fire("RUN_STARTED", run)
	ns:Fire("RUN_UPDATED", run)
	return run
end

function T:Pause()
	local run = self:GetRun()
	if not run or run.state ~= "active" then return end
	run.state = "paused"
	-- After a disconnect or logout the last time we saw ourselves inside is the better stop time.
	if run.lastSeen and time() - run.lastSeen > 60 then
		run.pausedAt = run.lastSeen
	else
		run.pausedAt = time()
	end
	ns:Fire("RUN_UPDATED", run)
end

function T:Resume()
	local run = self:GetRun()
	if not run or run.state ~= "paused" then return end
	run.state = "active"
	run.lastPausedAt = run.pausedAt
	run.pausedAt = nil
	run.lastSeen = time()
	ns:Fire("RUN_UPDATED", run)
end

function T:Finish(reason)
	local run = self:GetRun()
	if not run then
		if reason == "manual" then ns.Print("no run is being tracked.") end
		return
	end
	run.endTime = (run.state == "paused" and run.pausedAt) or time()
	run.state = "finished"
	run.pausedAt = nil
	run.reason = reason
	run.shardSeen = nil
	ns.char.current = nil

	self:Compact(run)
	local totals = self:Totals(run)
	local minValue = run.test and 0 or (ns.settings.minSaveValue or 0)
	local saved = (#run.items > 0 or (run.coin or 0) > 0) and totals.total >= minValue
	if saved then
		table.insert(ns.db.history, 1, run)
		local cap = ns.settings.historyCap or 500
		while #ns.db.history > cap do table.remove(ns.db.history) end
		ns.Print(string.format("|cffffffff%s|r finished: %s in %s.", run.instance, ns.Money(totals.total, true), ns.Duration(totals.duration)))
		if ns.settings.autoReport and not run.test and reason ~= "timeout" then
			ns.Report:Send(run)
		end
	else
		ns.Print(string.format("|cffffffff%s|r ended with %s, not saved.", run.instance,
			totals.total > 0 and ("only " .. ns.Money(totals.total, true)) or "no loot"))
	end
	ns:Fire("RUN_FINISHED", run, saved)
	ns:Fire("HISTORY_CHANGED")
	ns:Fire("RUN_UPDATED", nil)
end

-- Saved runs are kept small: repeated loot of the same item by the same player (cloth, greys)
-- becomes one record, and working fields are dropped. History can hold hundreds of runs, and
-- all of it is loaded on every login.
function T:Compact(run)
	local merged, byKey = {}, {}
	for _, rec in ipairs(run.items) do
		local key = (rec.link or "") .. "\001" .. (rec.who or "") .. (rec.pushed and "\001p" or "")
		local into = byKey[key]
		if into and not into.pending and not rec.pending then
			into.qty = (into.qty or 1) + (rec.qty or 1)
			into.value = (into.value or 0) + (rec.value or 0)
			into.t = math.max(into.t or 0, rec.t or 0)
		else
			byKey[key] = rec
			merged[#merged + 1] = rec
		end
	end
	run.items = merged
	run.shardSeen = nil
	run.compact = true
end

-- Blackrock Spire is a single instance for both halves; a raid group means UBRS.
local BLACKROCK_SPIRE = 229

local function InstanceInfo()
	local name, instanceType, _, difficultyName, maxPlayers, _, _, mapID = GetInstanceInfo()
	local zone = name
	if mapID == BLACKROCK_SPIRE then
		name = IsInRaid() and "Upper Blackrock Spire" or "Lower Blackrock Spire"
	end
	return name, instanceType, difficultyName, mapID, maxPlayers, zone
end

-- Dungeons, plus small (10-15 player) raid instances like UBRS, which play like dungeons. Bigger raids are optional.
local function IsTracked(instanceType, maxPlayers)
	if instanceType == "party" then return true end
	if instanceType == "raid" then
		return (maxPlayers and maxPlayers > 0 and maxPlayers <= 15) or ns.settings.trackRaids
	end
	return false
end

function T:ManualStart(test)
	local run = self:GetRun()
	if run then
		if run.state == "paused" then
			self:Resume()
			ns.Print("run resumed.")
		elseif not test then
			ns.Print("a run is already being tracked. Use |cff33d6c4/dl new|r to split it.")
		end
		return run
	end
	if test then
		run = self:NewRun("Test run", nil, nil, nil, true)
		run.test = true
		return run
	end
	local name, instanceType, difficultyName, mapID, _, zone = InstanceInfo()
	if instanceType == "party" or instanceType == "raid" then
		local run = self:NewRun(name, mapID, difficultyName, instanceType, false)
		run.zone = zone
		return run
	end
	return self:NewRun(GetRealZoneText() or "Manual run", nil, nil, nil, true)
end

function T:Split()
	if self:GetRun() then self:Finish("split") end
	self:ManualStart()
end

-- The area of the dungeon you're in ("Earth Song Falls"), or nil.
function T.Spot()
	local spot = (GetSubZoneText and GetSubZoneText()) or ""
	if spot == "" and GetMinimapZoneText then spot = GetMinimapZoneText() or "" end
	return spot ~= "" and spot or nil
end

-- Logged back in somewhere else in the dungeon than where you logged out.
function T:MovedSinceLogout(run)
	local before, now = run.logoutSpot, T.Spot()
	run.logoutSpot = nil
	return before ~= nil and now ~= nil and before ~= now
end

-- Names in your group (offline members too), short form.
local function GroupNames()
	local names = {}
	for _, unit in ipairs(GroupUnits()) do
		local name = UnitName(unit)
		if name and ns.canaccess(name) then names[name] = true end
	end
	return names
end

-- "X has been reset" messages are kept account-wide, so a reset done on an alt is known when you
-- log back in on the character that was inside.
local function RememberReset(name)
	ns.db.resets = ns.db.resets or {}
	local now = time()
	for k, rec in pairs(ns.db.resets) do
		if now - (rec.t or 0) > 6 * 3600 then ns.db.resets[k] = nil end
	end
	ns.db.resets[name] = { t = now, by = UnitName("player"), group = GroupNames() }
end

-- A reset of this run's dungeon, by someone in its group, after you logged out. Returns who did it.
function T:ResetWhileAway(run)
	local me = UnitName("player")
	for name, rec in pairs(ns.db.resets or {}) do
		if (rec.t or 0) > (run.lastSeen or run.startTime or 0) and rec.by ~= me
			and (SameName(run.instance, name) or SameName(run.zone, name))
			and ((run.party and run.party[rec.by]) or (rec.group and rec.group[me])) then
			return rec.by or "your group"
		end
	end
end

-- You logged in at the entrance of a copy that was reset while you were away: end the old run
-- and start one for the new copy.
function T:RestartAfterReset()
	local name, instanceType, difficultyName, mapID, _, zone = InstanceInfo()
	-- Spotted just after the run resumed: it still ends when you logged out.
	local run = self:GetRun()
	if run and run.state == "active" and run.lastPausedAt then
		run.state, run.pausedAt = "paused", run.lastPausedAt
	end
	self:Finish("reset")
	ns.Print(string.format("you logged in somewhere else in |cffffffff%s|r than where you logged out: it was reset, started a new run.", name or "the dungeon"))
	if ns.settings.autoTrack and mapID then
		local fresh = self:NewRun(name, mapID, difficultyName, instanceType, false)
		fresh.zone = zone
	end
end

-- reload: the UI was reloaded without zoning. login: you just logged in. See PLAYER_ENTERING_WORLD.
function T:CheckZone(reload, login)
	local s = ns.settings
	local name, instanceType, difficultyName, mapID, maxPlayers, zone = InstanceInfo()
	local tracked = IsTracked(instanceType, maxPlayers)
	local run = self:GetRun()
	-- Which dungeon you're standing in, and since when: a reset spotted later from GUIDs still dates
	-- the new run from the moment you entered. The instance cap logs every entry, tracked or not.
	local inDungeon = instanceType == "party" or instanceType == "raid"
	if inDungeon and mapID then
		if self.insideMap ~= mapID then
			if self.insideMap then ns.Cap:Left() end -- straight from one instance into another
			self.insideMap, self.enteredAt = mapID, time()
			self:ResetCopyStreaks()
			if ns.Cap.Counts(instanceType, maxPlayers) then ns.Cap:Entered(mapID, name, reload) end
		end
	elseif self.insideMap then
		self.insideMap = nil
		self:ResetCopyStreaks()
		ns.Cap:Left()
	end
	-- Your group reset the dungeon from an alt while you were logged out (the alt saw the message).
	if login and run and run.state == "paused" and not run.test then
		local by = self:ResetWhileAway(run)
		if by then
			run.logoutSpot = nil
			self:Finish("reset")
			ns.Print(string.format("%s reset |cffffffff%s|r while you were logged out: the run ended at logout.", by, run.instance or "the dungeon"))
			run = nil
		end
	end
	if tracked then
		if run then
			if run.mapID == mapID then
				if login and run.state == "paused" then
					-- The server puts you at the entrance when the copy you logged out in was reset
					-- (by your group while you were offline). WoW Forever gives addons no copy id,
					-- so where you are is the tell.
					local spot = run.logoutSpot
					if self:MovedSinceLogout(run) then
						self:RestartAfterReset()
						return
					end
					-- The move can land a moment after the loading screen: look once more.
					if spot then
						C_Timer.After(4, function()
							local now = T.Spot()
							if self:GetRun() == run and run.state == "active" and self.insideMap == run.mapID
								and now and now ~= spot then
								self:RestartAfterReset()
							end
						end)
					end
				end
				if run.state == "paused" then
					self:Resume()
					ns.Print(string.format("back in |cffffffff%s|r, run resumed.", run.instance))
				end
				return
			elseif run.manual and not run.mapID and not run.test then
				-- A manual run started outside adopts the first dungeon you enter.
				run.instance, run.mapID, run.difficulty, run.instanceType, run.zone = name, mapID, difficultyName, instanceType, zone
				self:Resume()
				ns:Fire("RUN_UPDATED", run)
				return
			else
				self:Finish("new instance")
			end
		end
		if s.autoTrack then
			local fresh = self:NewRun(name, mapID, difficultyName, instanceType, false)
			fresh.zone = zone
		end
	elseif run and run.state == "active" and run.mapID then
		self:Pause()
	end
end

-------------------------------------------------------------------------------
-- Reset detection: creature GUIDs, and the GUIDs of your own spell casts, can carry the id of the
-- instance copy they belong to (Creature-0-server-mapID-zoneUID-npcID-spawn,
-- Cast-3-server-mapID-zoneUID-spellID-castID). A new copy of the same dungeon means a reset.
--
-- Not every client fills that field with a steady copy id (on WoW Forever cast GUIDs change from
-- cast to cast), so a value only counts once it has come up several times in a row from the same
-- kind of GUID, and values are only ever compared with ones of the same kind.
-------------------------------------------------------------------------------

local CONFIRMATIONS = 3
local streaks = {} -- kind ("Creature" | "Cast") -> { value, count, guids }

-- Last GUID samples, kept for troubleshooting (/dl copy).
local samples = {}
local function Sample(kind, mapID, zoneUID)
	table.insert(samples, 1, string.format("%s %s map %s id %s", date("%H:%M:%S"), kind, tostring(mapID), tostring(zoneUID)))
	samples[13] = nil
end

-- A new copy of the dungeon the live run is in: the old run ends, a new one starts.
local function NewCopy(run, kind, value)
	local wasManual = run.manual
	local leftAt = run.lastPausedAt
	-- The old copy was really over when we last left it, not now.
	if leftAt then
		run.state, run.pausedAt = "paused", leftAt
	end
	T:Finish("reset")
	if ns.settings.autoTrack or wasManual then
		local name, instanceType, difficultyName, instanceMap, _, zone = InstanceInfo()
		local enteredAt = T.insideMap == instanceMap and T.enteredAt or nil
		if enteredAt and leftAt and enteredAt < leftAt then enteredAt = nil end
		local fresh = T:NewRun(name, instanceMap, difficultyName, instanceType, false, enteredAt)
		fresh.zone = zone
		fresh.shards = { [kind] = value }
		ns.Print("this is a fresh copy of the dungeon (it was reset), started a new run.")
	end
end

local function SeenGUID(guid)
	if not guid or not ns.canaccess(guid) or not T.insideMap then return end
	local kind, _, _, mapID, zoneUID = strsplit("-", guid)
	if (kind ~= "Creature" and kind ~= "Cast") or not zoneUID or zoneUID == "0" then return end
	Sample(kind, mapID, zoneUID)
	if tonumber(mapID) ~= T.insideMap then return end
	local streak = streaks[kind]
	if not streak or streak.value ~= zoneUID then
		streak = { value = zoneUID, count = 0, guids = {} }
		streaks[kind] = streak
	end
	if streak.guids[guid] then return end
	streak.guids[guid] = true
	streak.count = streak.count + 1
	if streak.count ~= CONFIRMATIONS then return end
	-- Confirmed: this kind of GUID says we're in copy zoneUID.
	ns.Cap:SeenShard(T.insideMap, kind, zoneUID)
	local run = T:GetRun()
	if not run or run.state ~= "active" or run.mapID ~= T.insideMap then return end
	run.shards = run.shards or {}
	local known = run.shards[kind]
	if not known then
		run.shards[kind] = zoneUID
	elseif known ~= zoneUID then
		NewCopy(run, kind, zoneUID)
	end
end

-- Forget the streaks when you zone, so values from the last copy don't carry over.
function T:ResetCopyStreaks()
	wipe(streaks)
end

function T:PrintCopyInfo()
	local run = self:GetRun()
	ns.Print(string.format("inside map %s. Run copy ids: creatures %s, casts %s.", tostring(self.insideMap),
		run and run.shards and tostring(run.shards.Creature) or "-", run and run.shards and tostring(run.shards.Cast) or "-"))
	for _, line in ipairs(samples) do print("  " .. line) end
	if #samples == 0 then print("  no GUIDs seen yet: target a mob or cast a spell inside a dungeon.") end
end

local function CheckUnit(unit)
	if not T.insideMap or not UnitExists(unit) or UnitPlayerControlled(unit) or not UnitCanAttack("player", unit) then return end
	SeenGUID(UnitGUID(unit))
end

-------------------------------------------------------------------------------
-- Repricing
-------------------------------------------------------------------------------

function T:Reprice(run, quiet)
	if not run then
		ns.Print("nothing to reprice.")
		return
	end
	local done, waiting = 0, 0
	for _, rec in ipairs(run.items) do
		if self:ValueRecord(rec) then
			done = done + 1
		else
			waiting = waiting + 1
			P:WhenReady(rec.link, function()
				self:ValueRecord(rec)
				ns:Fire("RUN_UPDATED", run)
			end)
		end
	end
	run.repriced = time()
	ns:Fire("RUN_UPDATED", run)
	if run.state == "finished" and not quiet then ns:Fire("HISTORY_CHANGED") end
	if not quiet then
		ns.Print(string.format("repriced %d items%s.", done, waiting > 0 and string.format(" (%d still loading)", waiting) or ""))
	end
end

-- Turning the disenchant value on or off applies to the whole live run (the enchanter was there all
-- along), so its gear is valued again. Other items keep the price they had when they dropped.
function T:ApplyDisenchantSetting()
	local run = self:GetRun()
	if not run or run.test then return end
	for _, rec in ipairs(run.items) do
		if rec.q and rec.q >= 2 and rec.q <= 4 and P.CanDisenchant(P:Info(rec.link)) then self:ValueRecord(rec) end
	end
	ns:Fire("RUN_UPDATED", run)
end

ns:On("SETTING_CHANGED", function(key)
	if key == "deValue" or key == "deSplit" then T:ApplyDisenchantSetting() end
end)

-- Re-values only the records of one item (after its item rule changed), keeping every other
-- price as it was. allHistory also updates saved runs.
function T:ApplyRule(itemID, allHistory)
	local function Apply(run)
		local changed = false
		for _, rec in ipairs(run.items) do
			if rec.id == itemID then
				self:ValueRecord(rec)
				changed = true
			end
		end
		return changed
	end
	local live = self:GetRun()
	if live and Apply(live) then ns:Fire("RUN_UPDATED", live) end
	local viewed = ns.MainFrame and ns.MainFrame.viewRun
	local historyChanged = viewed and Apply(viewed)
	if allHistory then
		for _, run in ipairs(ns.db.history) do
			if Apply(run) then historyChanged = true end
		end
	end
	if historyChanged then ns:Fire("HISTORY_CHANGED") end
end

ns:On("RULES_CHANGED", function(itemID)
	T:ApplyRule(itemID, ns.settings.rulesApplyHistory)
end)

-------------------------------------------------------------------------------
-- Events
-------------------------------------------------------------------------------

ns:RegisterEvent("CHAT_MSG_LOOT", function(_, msg, ...)
	local run = T:GetRun()
	if not run or run.state ~= "active" or type(msg) ~= "string" or not ns.canaccess(msg) then return end
	local who, link, qty, pushed = T:ParseLoot(msg)
	if not who then return end
	if pushed and not ns.settings.countPushed then return end
	-- Shards and dust from disenchanting a drop: the drop itself was already counted.
	if ns.settings.skipEnchantMats and P.IsEnchantMat(link) then return end
	-- "You receive item" also fires for things bought from a vendor (BRD has a few).
	if pushed and T.merchantOpen and who == PlayerName() then return end
	run.lastSeen = time()
	if run.party[who] == nil then
		T:UpdateRoster()
		local guid = select(11, ...)
		if run.party[who] == nil and guid and ns.canaccess(guid) and GetPlayerInfoByGUID then
			local ok, _, class = pcall(GetPlayerInfoByGUID, guid)
			run.party[who] = ok and class or false
		end
	end
	if run.presence then
		run.present = run.present or {}
		run.present[PlayerKey(who)] = true
	end
	T:AddLoot(run, who, link, qty, pushed)
end)

ns:RegisterEvent("CHAT_MSG_MONEY", function(_, msg)
	local run = T:GetRun()
	if not run or run.state ~= "active" or type(msg) ~= "string" or not ns.canaccess(msg) then return end
	local copper = T:ParseMoney(msg)
	if copper > 0 then
		run.coin = (run.coin or 0) + copper
		run.lastSeen = time()
		if run.presence then
			T:UpdatePresence(run)
			-- A split share went to every group member nearby; a plain "You loot" was yours alone.
			if T:IsSplitMoney(msg) then
				run.coinBy = run.coinBy or {}
				local near = T:NearbyPlayers()
				local you = PlayerKey(run.char or "")
				for key in pairs(near) do
					if key ~= you then run.coinBy[key] = (run.coinBy[key] or 0) + copper end
				end
			end
		end
		ns:Fire("MONEY_LOOTED", run, copper)
		ns:Fire("RUN_UPDATED", run)
	end
end)

ns:RegisterEvent("CHAT_MSG_SYSTEM", function(_, msg)
	if not RESET_PTN or type(msg) ~= "string" or not ns.canaccess(msg) then return end
	local name = msg:match(RESET_PTN)
	if name then RememberReset(name) end
	local run = T:GetRun()
	if not name or not run or not run.mapID or run.test then return end
	if not (SameName(run.zone, name) or SameName(run.instance, name)) then return end
	if run.state == "active" then
		-- Reset right after zoning out, before the run noticed you left: you can't reset a copy
		-- you're standing in, so if you're not in it, it's over.
		local _, _, _, mapID = InstanceInfo()
		if IsInInstance() and mapID == run.mapID then return end
		T:Pause()
	end
	if run.state == "paused" then T:Finish("reset") end
end)

ns:RegisterEvent("PLAYER_ENTERING_WORLD", function(_, isLogin, isReload)
	-- Instance info can lag a moment behind the loading screen. A UI reload inside a dungeon carries
	-- on in the same instance; logging in inside one counts as entering it again, as the server may
	-- have put you in a fresh copy (someone reset it while you were offline).
	C_Timer.After(1, function()
		T:CheckZone(isReload and not isLogin, isLogin)
		T.zoneReady = true
	end)
end)
-- Your own casts tell which copy of the dungeon you're in, right after zoning in.
ns:RegisterEvent("UNIT_SPELLCAST_SUCCEEDED", function(_, unit, castGUID)
	if unit == "player" and T.insideMap then SeenGUID(castGUID) end
end)
-- Only after the first PLAYER_ENTERING_WORLD check, so a UI reload is never mistaken for zoning in.
ns:RegisterEvent("ZONE_CHANGED_NEW_AREA", function() if T.zoneReady then T:CheckZone() end end)
ns:RegisterEvent("GROUP_ROSTER_UPDATE", function()
	T:UpdateRoster()
	T:UpdatePresence()
end)
ns:RegisterEvent("MERCHANT_SHOW", function() T.merchantOpen = true end)
ns:RegisterEvent("MERCHANT_CLOSED", function() T.merchantOpen = nil end)
ns:RegisterEvent("NAME_PLATE_UNIT_ADDED", function(_, unit) CheckUnit(unit) end)
ns:RegisterEvent("PLAYER_TARGET_CHANGED", function() CheckUnit("target") end)
ns:RegisterEvent("UPDATE_MOUSEOVER_UNIT", function() CheckUnit("mouseover") end)
ns:RegisterEvent("PLAYER_LOGOUT", function()
	local run = T:GetRun()
	if run and run.state == "active" then
		run.lastSeen = time()
		-- Where in the dungeon you logged out, to spot a reset copy when you log back in.
		run.logoutSpot = T.insideMap == run.mapID and T.Spot() or nil
	end
	-- Logging out inside a dungeon leaves it as far as the instance cap is concerned. A UI reload
	-- fires this too; the instance carries on when the reload is seen (CheckZone(true)).
	if T.insideMap then ns.Cap:Left() end
end)

-- Takes disenchanting results (shards, dust, essences) out of a run. Returns how many records went.
function T:RemoveEnchantMats(run)
	if not run or not run.items then return 0 end
	local removed = 0
	for i = #run.items, 1, -1 do
		if P.IsEnchantMat(run.items[i].link) then
			table.remove(run.items, i)
			removed = removed + 1
		end
	end
	return removed
end

-- Moves everything from run b into run a (same dungeon, one run that got split in two).
local function MergeInto(a, b)
	for _, rec in ipairs(b.items or {}) do a.items[#a.items + 1] = rec end
	table.sort(a.items, function(x, y) return (x.t or 0) < (y.t or 0) end)
	a.coin = (a.coin or 0) + (b.coin or 0)
	for _, field in ipairs({ "coinBy", "syncCoin" }) do
		if b[field] then
			a[field] = a[field] or {}
			for k, v in pairs(b[field]) do a[field][k] = (a[field][k] or 0) + v end
		end
	end
	for _, field in ipairs({ "present", "party", "addonUsers" }) do
		if b[field] then
			a[field] = a[field] or {}
			for k, v in pairs(b[field]) do if a[field][k] == nil or a[field][k] == false then a[field][k] = v end end
		end
	end
	a.peak = math.max(a.peak or 1, b.peak or 1)
	a.maxGroup = math.max(a.maxGroup or 1, b.maxGroup or 1)
	a.startTime = math.min(a.startTime or b.startTime, b.startTime or a.startTime)
	if a.endTime or b.endTime then a.endTime = math.max(a.endTime or 0, b.endTime or 0) end
end

-- 1.1.1 took every spell cast for a new copy of the dungeon and split runs into many small ones.
-- Those pieces overlap in time (each started when you entered), which a real reset never does.
function T:RepairSplitRuns()
	local history, cutoff, merged = ns.db.history, time() - 3 * 86400, 0
	local function Split(older, newer)
		return older and newer and older.mapID and older.mapID == newer.mapID and older.reason == "reset"
			and (older.endTime or 0) > cutoff and (newer.startTime or 0) <= (older.endTime or 0)
	end
	local i = #history
	while i > 1 do
		local older, newer = history[i], history[i - 1]
		if Split(older, newer) then
			MergeInto(older, newer)
			older.reason = newer.reason
			table.remove(history, i - 1)
			merged = merged + 1
		end
		i = i - 1
	end
	local live = self:GetRun()
	while live and Split(history[1], live) do
		local older = table.remove(history, 1)
		MergeInto(live, older)
		live.endTime = nil
		merged = merged + 1
	end
	for _, run in ipairs(history) do self:Compact(run) end
	if merged > 0 then
		ns.Print(string.format("joined %d run piece%s that v1.1.1 split off by mistake.", merged, merged == 1 and "" or "s"))
		ns:Fire("HISTORY_CHANGED")
	end
end

function T:OnLogin()
	if not ns.db.repairedCastSplits then
		ns.db.repairedCastSplits = true
		self:RepairSplitRuns()
	end
	-- Logged out inside a dungeon a while ago: the run stopped when you logged out. If you log back
	-- in to the same copy it resumes; if the copy was reset meanwhile, the old run ends at logout.
	-- (A UI reload is back within seconds; logging out to an alt and back takes longer.)
	local live = self:GetRun()
	if live and live.state == "active" and live.mapID and live.lastSeen and time() - live.lastSeen > 20 then
		local loggedOut = live.lastSeen
		self:Pause()
		live.pausedAt = loggedOut
	elseif live then
		live.logoutSpot = nil -- a reload, not a logout
	end
	-- Runs saved before 1.1.0 counted disenchanting results as loot; clean them out once.
	if ns.db.cleanEnchantMats then
		ns.db.cleanEnchantMats = nil
		if ns.settings.skipEnchantMats then
			local removed = 0
			for _, saved in ipairs(ns.db.history) do removed = removed + self:RemoveEnchantMats(saved) end
			for _, c in pairs(ns.db.chars) do removed = removed + self:RemoveEnchantMats(c.current) end
			if removed > 0 then
				ns.Print(string.format("removed %d disenchanting result%s (shards, dust, essences) from your saved runs.",
					removed, removed == 1 and "" or "s"))
			end
		end
	end
	-- Values that were still loading when the UI was last reloaded.
	local run = self:GetRun()
	self:NormalizeNames(run)
	for _, saved in ipairs(ns.db.history) do
		self:NormalizeNames(saved)
		if not saved.compact then self:Compact(saved) end
	end
	if run then
		for _, rec in ipairs(run.items) do
			if rec.pending then
				P:WhenReady(rec.link, function()
					self:ValueRecord(rec)
					ns:Fire("RUN_UPDATED", run)
				end)
			end
		end
	end
	C_Timer.NewTicker(5, function()
		local r = T:GetRun()
		if not r then return end
		if r.state == "active" then
			r.lastSeen = time()
			T:UpdatePresence(r)
		elseif r.state == "paused" and r.pausedAt and time() - r.pausedAt > (ns.settings.pauseTimeout or 15) * 60 then
			T:Finish("timeout")
		end
	end)
end

-------------------------------------------------------------------------------
-- /dl test: feed sample loot through the real parsers
-------------------------------------------------------------------------------

local TEST_ITEMS = {
	{ id = 4306, qty = 6 },   -- Silk Cloth (unbound trade good)
	{ id = 2589, qty = 10 },  -- Linen Cloth
	{ id = 7073, qty = 2 },   -- Broken Fang (grey)
	{ id = 3300, qty = 1 },   -- Rabbit's Foot (grey)
	{ id = 869, qty = 1 },    -- Dazzling Longsword (BoE)
	{ id = 7230, qty = 1, other = true }, -- Smite's Mighty Hammer (BoP)
	{ id = 1529, qty = 1, other = true }, -- Jade
	{ id = 5191, qty = 1, other = true }, -- Cruel Barb (BoP)
}

function T:Test()
	local current = self:GetRun()
	if current and not current.test then
		ns.Print("a real run is being tracked. Stop it first (|cff33d6c4/dl stop|r) so test loot doesn't mix in.")
		return
	end
	local run = self:ManualStart(true)
	if not run then return end
	if run.state ~= "active" then self:Resume() end
	local other
	for name in pairs(run.party) do
		if name ~= run.char then other = name break end
	end
	other = other or "Testbuddy"
	if run.party[other] == nil then run.party[other] = "PALADIN" end
	run.maxGroup = math.max(run.maxGroup or 1, 2)
	run.present = run.present or {}
	run.present[PlayerKey(other)] = true
	run.peak = math.max(run.peak or 1, 2)
	ns.Print("injecting sample loot...")
	for i, item in ipairs(TEST_ITEMS) do
		C_Timer.After(i * 0.35, function()
			P:WhenReady("item:" .. item.id, function()
				local _, link = (C_Item and C_Item.GetItemInfo or GetItemInfo)(item.id)
				if not link then return end
				local msg
				if item.other then
					msg = item.qty > 1 and LOOT_ITEM_MULTIPLE:format(other, link, item.qty) or LOOT_ITEM:format(other, link)
				else
					msg = item.qty > 1 and LOOT_ITEM_SELF_MULTIPLE:format(link, item.qty) or LOOT_ITEM_SELF:format(link)
				end
				local who, l, qty, pushed = T:ParseLoot(msg)
				if who and T:GetRun() == run then T:AddLoot(run, who, l, qty, pushed) end
			end)
		end)
	end
	C_Timer.After(#TEST_ITEMS * 0.35 + 0.35, function()
		if T:GetRun() ~= run then return end
		local moneyMsg = (LOOT_MONEY_SPLIT or "Your share of the loot is %s."):format(
			GOLD_AMOUNT:format(1) .. ", " .. SILVER_AMOUNT:format(23) .. ", " .. COPPER_AMOUNT:format(45))
		local copper = T:ParseMoney(moneyMsg)
		run.coin = (run.coin or 0) + copper
		run.coinBy = run.coinBy or {}
		run.coinBy[PlayerKey(other)] = (run.coinBy[PlayerKey(other)] or 0) + copper
		ns:Fire("RUN_UPDATED", run)
		ns.Print("sample loot added. |cff33d6c4/dl stop|r ends the test run (delete it from History afterwards).")
	end)
end
