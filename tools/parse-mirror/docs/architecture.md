# Architecture

Parse Mirror is one TypeScript code base: a Node/Express server that fetches and analyzes logs, and
a React UI built with Vite. WoWSims runs as WebAssembly in the visitor's browser (or, with
`SIM_MODE=cli`, as a command line tool on the server). Types shared between the two live in
`shared/types.ts`.

```
web (React)  ──/api──▶  server (Express)  ──▶  Warcraft Logs v1 API (report data, cached in .cache/wcl)
   │  ▲                       │            ──▶  Warcraft Logs v2 API (rankings and parses)
   │  └── sim jobs ───────────┘
   └──▶ Web Workers with WoWSims (WebAssembly, web/public/sim/)
```

## Folders

| Folder | Contents |
|---|---|
| `server/index.ts`, `server/app.ts`, `server/http/` | `index.ts` reads the settings and starts the server; the routes are in `app.ts` (`createApp`, which tests run with a fake client); per-visitor limits, security headers and the sim routes in `http/` |
| `server/wcl/` | Warcraft Logs v1 client with disk cache and rate limit handling; v2 client (GraphQL) for rankings and parses; `fetchCore.ts`, the request handling both v1 readers (server and browser) share |
| `server/analysis/` | Fetches one player's fight, finds the comparison group, builds metrics and findings |
| `server/analysis/healer/` | The healer analysis: raid-wide data, metrics, peers from well-played raids, comparison |
| `server/sim/` | Builds WoWSims requests from the log, runs what-ifs, luck and "where does the difference come from" |
| `server/specs/` | Everything spec-specific; one file per spec (see [new-spec.md](new-spec.md)); healer and tank specs in `healers.ts` and `tanks.ts` |
| `server/data/` | Lookups in WoWSims data: items, enchants, spell names, talents, consumables |
| `server/game.ts` | Everything that depends on the game version (see [forever.md](forever.md)) |
| `web/src/` | The UI. The product name is in `web/src/brand.ts`, the URL scheme in `web/src/route.ts` |
| `data/wowsims/` | Extracted from WoWSims (`npm run extract-wowsims`): names, icons, talent trees, rotations (APLs), procs |
| `wowsims-patches/` | Our patches to WoWSims, applied by `scripts/build-wowsims.mjs` |
| `scripts/` | Dev tools (see [developer-tools.md](developer-tools.md)) |

## The Warcraft Logs client (`server/wcl/client.ts`)

- **Cache.** Report data doesn't change, so it's cached forever in `.cache/wcl`, gzipped (event data
  takes about a tenth; older uncompressed files are still read). `events(..., fields)` only stores
  the fields that are used: raid-wide events have position, stats and much more on every line. Exception: the fight list
  for a report that ended less than 12 hours ago is refreshed every 5 minutes (it can still
  be logging). A fight list saved within 12 hours of the report's last fight is fetched again, so a list from the middle of a raid doesn't stick. Rankings and a player's parses are cached for 6 hours. The cache (with the armory lookups in `.cache/armory`) is trimmed at startup and every hour
  (`WCL_CACHE_MB`). The answers read or written lately are also kept parsed in memory (`WCL_MEMORY_CACHE_MB`, 32 MB
  of JSON), which takes about two thirds off a cached analysis's CPU; callers share those objects, so nothing may
  change them (the replay tests freeze them to catch it). Identical requests for the same key in flight at the same
  time share one call: another key's refusal is never passed on.
- **The guild's logs** (`server/wcl/shippedLogs.ts`). `data/guild-logs` has the answers behind the whole-raid page of the guild's
  latest raids, one `.pack` per log, made by `npm run prefetch-logs` before a release. `readCache` looks there after
  the disk cache, so the raid pages cost no calls on a new install or on the hosted site, whose cache is empty after every
  restart. Only the packs' indexes are kept in memory. Parses and rankings change and the comparison players come from
  them, so those are always fetched. Healer and tank pages on a visitor's own key read Warcraft Logs from the browser and don't use the packs.
- **Requests** (`server/wcl/fetchCore.ts`, shared with the browser's reader): each call has 60 s to answer, and a
  network error or timeout is tried twice more. The limit on calls at once is held only while a call is out, never
  while waiting for a retry or the rate window. Event views come page by page, at most 50 pages (500,000 events);
  a view cut off there is logged.
- **Rate limits.** Every response has `x-ratelimit-limit`/`x-ratelimit-remaining` for a window of
  about a minute (800 on the current plan). The client runs at most 8 calls at once per key (`WCL_CONCURRENCY`), and three times that for all keys together, so
  one visitor's slow or rate-limited key doesn't hold up the others; it pauses
  when fewer than 25 are left. On 429 it waits as the server asks (otherwise 15–120 s), and on
  network errors or 5xx it retries twice. Warcraft Logs also limits single endpoints
  on their own: after many character lookups `parses/character` can give 429 with `Retry-After` of a
  quarter of an hour, even when the window has 799 left. If the server asks for more than 20 s, the client doesn't wait
  (that made the pages hang on "Fetching logs"), but fails right away for that kind of call
  until the time has passed. The server's own key can have a reserve (`WCL_API_KEY_2`, `serverKeys.ts`): it is asked only while the first is rate limited, and
  while its account keeps 800 points for the rankings. A visitor's key never uses it. Parses are optional on the raid pages, so they're just shown without percentiles meanwhile.
- **The hourly budget** (1,000 calls an hour on new keys, 3,600 on older ones) can't be seen through v1, so calls in the last
  hour are counted as an estimate. **Don't** click "Use New Limits" on Warcraft Logs: it lowers the budget
  to 1,000.
- **Language.** Logs in other languages are fetched with `translate=true`, which gives modern English names;
  names are then corrected to WoW Forever's names by spell ID (`spellName()` in `server/data/db.ts`).
- **Usage.** A fresh top 10 analysis costs about 80 to 90 calls (one combatant info for the whole raid,
  tables, cast events, plus events for casters). Top players often share a raid, so fight data is fetched
  once. Repeat views come from the cache.

## Warcraft Logs v2 (`server/wcl/v2.ts`)

WoW Forever's rankings and character parses only exist in the v2 API (GraphQL); report data still comes
from v1 (`classic.warcraftlogs.com/v1`). `WclClient.rankings`, `parses` and `raidRankings`
pass on to the v2 client, which answers in v1's shapes (`server/wcl/types.ts`), so no callers
need to change.

- **Access.** The server's own v2 client (`WCL_CLIENT_ID`, `WCL_CLIENT_SECRET`, created on
  Warcraft Logs under "Clients"): a token from `https://<WCL_V2_HOST>/oauth/token` (client
  credentials) is kept in memory until 5 minutes before it expires and fetched again on 401. Token and
  secret are never logged. Without them the methods give empty answers and one warning in the log; the server still
  starts.
- **Host.** `forever.warcraftlogs.com` has its own API, but answers 401 unless the key is opted into Warcraft Logs' new rate
  limits (22 December 2026; it was a 404 before).
  `classic.warcraftlogs.com` shares a database with Forever (zone 3000 Dungeons, 3001 Onyxia, 3002 Hyjal
  Summit and 3003 Barrow Deeps exist there), so `WCL_V2_HOST` defaults to `classic.warcraftlogs.com`.
- **Translation.** v1's class and spec IDs become names (`Warrior`/`Fury`,
  `Hunter`/`BeastMastery`) in `characterRankings`; the answer's names become IDs again. A
  server name becomes a slug through the region's server list (cached for a day), since Russian, Korean and
  Taiwanese names can't be transliterated (`Хроми` → `chromie`); otherwise the slug is guessed.
  `parses` first fetches the zone's bosses and number of kills (`zoneRankings`) and then every kill of the
  bosses with kills in one call (`encounterRankings` per boss); `rank` is computed from percentile and number of
  parses. A log can hold two raids (Onyxia, then Hyjal) but is filed under one zone, so `reportZones` (`forever.ts`)
  maps each boss fight's map ID (`zoneID`: 249, 2981, 3052) to its ranking zone, and the raid, guild, progress
  and healer pages look parses up in each; one kill's own lookup uses that kill's zone. The region is remembered per
  report (`characters.ts`): server names like "Normal" and "PvP" exist in every region, so a name alone is only a first guess. `raidRankings` uses `fightRankings` (healer and tank counts, damage taken, deaths,
  report code and pull time). `guildReports` (`reportData.reports`) is ready for a coming
  reference group.
- **Search by name** (`/api/characters`, `/api/character/:id/raids`, `server/analysis/characterRaids.ts`). On the classic host, WoW Forever's characters and
  guilds aren't found by name, only by ID, so the front page searches the guild's character list (`GUILD_ID` in
  `server/game.ts`, cached for 6 hours) in the browser. For anyone else the visitor picks a guild first: `/api/guilds` lists every guild on
  `GUILD_SERVERS` (EU, about 5,200, some 55 points, cached for a day), and `/api/characters?guild=ID` that guild's characters. A
  server's own character list is alphabetical, but Warcraft Logs stops it at 5,000 names. A pick reads the character's 20 latest logs (5 minutes) and each log's
  kills and players (about 3 points a log, kept for good once it's finished, and shared by everyone in it), and the character's parses in each
  raid zone (the progress page's lookup, kept for 6 hours; the page works without them). The IDs are
  v1's, so a pick opens without another lookup. Bosses are placed by encounter ID (`RAID_ZONES`): v2 names the wrong zone for some.
- **The guild's newest raids** (`/api/guild-raids`, `server/analysis/guildRaids.ts`), linked on the front page: the guild's 20 latest logs
  (5 minutes) and each log's kills, as for a character's raids. A raid logged twice is listed once, from the log with most kills.
  Without v2 credentials, or an answer, they come from the shipped logs.
- **Cache.** The same folder, gzip, concurrency limit and 429/5xx handling as v1. Rankings and
  parses are cached for 6 hours, but empty answers and "rankings aren't open yet" (`Invalid raid zone
  specified`, or an encounter that doesn't exist) only for 15 minutes, so the page notices quickly when
  rankings open.
- **Budget.** v2 has 3,600 points an hour per client; a rankings lookup costs a few points.
- **The browser.** The browser's client (`web/src/wclBrowser.ts`) uses the visitor's v1 key, which can't
  read v2. When `/api/config` says `rankingsViaServer`, it fetches rankings, raid rankings and
  parses from `/api/wcl/*` on the server's v2 client; the key isn't sent along.
- **Encounter IDs.** Onyxia (3001) has encounter 251084, Hyjal Summit (3002) 3337–3349 and Barrow Deeps
  (3003) 3483–3491. Dungeon bosses aren't ranked per boss (dungeon rankings are per dungeon), so dungeons
  aren't offered (`raidBossesOnly`). `scripts/dev/raid-encounters.ts` shows the encounters and which ones
  `server/game.ts` lacks.

## The analysis (`server/analysis/`)

1. **`analyze.ts`** finds the spec from the player's icon (`Warrior-Fury` etc.). If the log only has
   the class ("Shaman", "Druid"), the tree with the most talent points in combatant info decides; if the player tanks
   (a feral with bear talents), they go to the tank analysis first. Then the
   comparison group is picked, and every player is collected in parallel:
   - *Top 10:* page 1 of the rankings for boss/class/spec.
   - *Same gear, a step ahead:* the player's own parse (`characters.ts`) gives item level and today's percentile
     and number of parses (`today`: the rankings list is today's, while Warcraft Logs' shown percentile is locked in
     when the kill was ranked); from there a rank band 5–25 percentile points above is found, up to three rankings
     pages, filtered on item level ±1 (±2, ±4, ±8 for want of ten players) and higher DPS than you.
   - *Other logs* and *your own sim* while there are no rankings (see [forever.md](forever.md#comparison-before-rankings)).
   Private or broken reports are skipped and replaced by the next.
2. **`collect.ts`** fetches one player's fight: gear and stats (combatant info), buffs, debuffs on
   the boss, casts, damage (on every target, adds included, as Warcraft Logs ranks it; `adds.ts` turns the adds the
   player hit, told apart by `enemies.ts`, into timed targets for the sim and sums their damage on adds by ability), consumables,
   cooldowns, active time and gaps between casts (channels like Mind Flay count), hit chance,
   expertise (melee), Power Infusion, Improved Shadow Bolt share of own hits, the raid's totems (`totems.ts`) and the boss's
   damage windows (`phases.ts`: when it takes more damage, or none). With several bosses, `severalBosses.ts` says which one the player was on
   and which had the raid's debuffs, from one more request. `procSpells.ts` counts the procs a spell waits for (`fight.procs`) and what could have given the procs that are luck (`chanceRolls`).
   The player's own debuffs, a warrior's Death Wish and damage taken come with the request for the casts
   (`fightEventsFilter`). On a fight with adds the debuffs are asked for on the bosses' NPC ids only (`debuffsOn`), and `bossDebuffs.ts`
   counts them over the time the player was hitting the boss. `auraEvents.ts` reads uptimes from events exactly as Warcraft Logs' tables do, and the damage
   taken table counts absorbs and overkill. The damage-done table is still its own request: rebuilt from events, 3 of
   101 fights came out up to 1.7 % off.
   Pets, guardians and totems are combined entries in the damage table with the pet's abilities under them:
   a hunter's pet (the family from its abilities, Gore → Ravager) and a warlock's demon are `pet`,
   Fire Elemental, Shadowfiend and trinket creatures are `guardian`. Their abilities go into luck as
   "Pet: Bite" etc., but not into the player's own crit and hit. A shaman's own totems aren't
   raid buffs (the sim drops them itself), and the player's own auras (`ownAuras`) are used for
   `sim.selfProvided`. Weapon enchants: rogue poisons are consumes, which WoWSims takes as an imbue;
   shamans' own imbues (Windfury Weapon etc.) are class spells and given to the sim as options.
   `collect.ts` also stores every gap (`allGaps`; the browser only gets the 25 longest) and the boss's health
   over time from the player's own hits (`bossHp`, one point per second, with the boss as NPC ID, because
   the names are translated in Chinese and Korean logs). `hitPoints` is a percentage in
   some logs and absolute in others: with `maxHitPoints` the ratio is computed, otherwise absolute
   numbers (over 100) are scaled by the highest seen on that boss.
3. **`gaps.ts`** (`markSharedGaps`, called from `analyze.ts` before the findings) marks how much of each gap was
   shared (`sharedSec`): as long as at least half of those compared with were idle in the same place, so a 1 s mechanic
   doesn't excuse a 10 s gap. It goes by seconds idle, since a mechanic covers less boss health on a slow kill.
   "The same
   place" is the same boss health (±2 %; a gap across a boss swap matches the end of one and
   the start of the next) or the same time (±2 s). A gap that lasts to the end of the kill also goes with the one the others ended theirs with. The group's own gaps decide which one is used: the one
   that lines up most of their gaps. Phases and most mechanics happen at the same health, some on a clock. Your gaps are compared with the whole group, each
   top player's with the rest of the group. `idleShare.avoidableSec` is the rest of the gap
   time; for casters `avoidableDps` is those seconds at your DPS while you cast (melee and hunters
   keep swinging in a gap, so there's no DPS). A pure function without calls: `tests/gaps.test.ts`.
4. **`findings.ts`** makes the ranked list of findings (rotation, cooldowns, consumables, gear,
   hit, talents, raid buffs, kill time). The texts follow the group ("top players" / "players a step
   ahead"). For casters "Time not casting" only uses the avoidable time, and only what's above
   the group's median of their own avoidable time (at least 2 % of the fight).
   A warlock's missing Infernal has its own file, `infernal.ts`: its DPS is measured from the group's kills. The sims cast it only when
   the log did (`timedCooldowns`). Only when the group had one and you didn't, one more request looks for your other Infernos in the
   report (its cooldown is an hour).
5. `raid.ts`, `guild.ts` and `progress.ts` make the cheap overviews. A log named after one of its raids is titled with all of them (`raidTitle`). `raid.ts` (one player's raid)
   and `guild.ts` (the whole raid) use the same calls: per boss the damage and debuff tables, and one event request
   over the whole log (`fetchRaidLog`: combatant info, deaths, potions, raid buffs and flasks, a page or two), so
   they're shared through the cache. `raid.ts` adds the player's buff table per kill, rankings and parses. Consumables,
   gear, raid buffs and debuffs come from shared functions in `raidAudit.ts`. A player's parses are matched to kills by
   boss and pull time, because Warcraft Logs only ranks one report when several log the same raid. `guild.ts` gets
   everyone's percentiles in one v2 request (`raidPercentiles`, `report.rankings`), for every log of a raid. They are
   whole numbers, the player's own parse rounded down (`compare: Rankings`; the same on all but a few of 273 kills in 5
   raids). A new log can lack them for more than a day, so DPS players still without one are looked up one
   by one. A player is a DPS player when they were one on at least half of their kills, but each kill goes by the spec
   they played on it: one they healed or tanked has no `dps` and no `percentile` (`GuildFight`, `RaidBoss`), so it
   stays out of every median, rank and DPS potion count. `progress.ts` and `characterRaids.ts` leave out such parses by
   their spec (`isDpsParse`). An 11-kill raid with 20 players takes about 25 requests.
   The Recap tab is built in the browser from the same `GuildSummary` (`web/src/recap.ts`), so it costs no requests:
   `buildRecap` picks what to say and `recapText` writes the same picks as Discord text. The only thing it
   needs beyond the tables is `bosses[].deaths` (`raidDeaths`, which skips deaths the log marks `feign`).
6. `raidAudit.ts` makes the officer checks on the whole-raid page from the raid log's events (`killEvents` takes one
   kill's part) and each kill's debuff table:
   - *Raid buffs:* in WoW Forever buffs and totems reach the whole raid (only a shadow priest's Dark Inspiration
     and Tremor Totem stay in the party), so there are no parties to work out. `raidBuffCoverage` reads
     each player's uptime from the buffs' events as Warcraft Logs' tables do: per source (two druids' Leader of the
     Pack), and up from the pull when the first event is a removal. Coverage is the summed uptime over
     the players the buff helps (`for`: physical DPS and tanks, casters, mana users or everyone) divided by their
     count times the kill. One player's raid page uses their own buff table (`playerRaidBuffs`). The long class
     buffs (Arcane Intellect, Fortitude, Mark of the Wild, Divine Spirit, Shadow Protection, the blessings) are
     lost by the log after deaths, so `assumedClassBuffs` (`longBuffs.ts`) takes them as up all fight when a class
     that brings them is in the kill, one blessing per paladin in `blessingOrder`; such rows are `assumed`.
   - *Battle Shout* (`battleShout.ts`) is cast by hand and only reaches players near the warrior. Every shout gives each player it
     reaches an apply or refresh, the warrior included, so a living player without one was out of range (`outOfRange` on the
     row); `onCaster` is the uptime on the warrior. A player without events on a kill had it all fight, unless they died without a removal, or others got it or ran out
     of it while this player was last seen without it (it lasts 6 minutes). Who a buff helps goes by the spec on
     that kill (`withKillSpecs`): the player list has only the class for someone who changed spec during the raid.
   - *Potions and runes:* from the event request's casts, plus potions drunk before the pull: their buff is in the
     pull's combatant info, and `potionsUsed` counts it as "(pre-pull)" unless the cast is logged in the first 3 s.
     `othersUsed` lists Thistle Tea, healthstones, mana gems, tubers and explosives apart from them. A few potions the sim
     doesn't have are in `NOT_SIMMED` (consumes.ts). A longer list changes the request, so every raid log is fetched again once.
   - *Debuffs:* uptime per kill from the debuff table, for the debuffs that raise the raid's damage plus Thunder
     Clap and Demoralizing Shout. Sunder and Expose Armor are one row, and so is each slot of `auraSlots.ts`
     (Faerie Fire or Curse of Recklessness, Demoralizing Shout or Roar): the time any of them was up, from the
     bands. Improved Shadow Bolt, Shadow Weaving, Improved Scorch and Winter's Chill only raise their own caster's
     damage in WoW Forever and aren't listed. Leader of the Pack and Moonkin Aura are one raid buff row the same way.
   - *Gear:* enchants on the slots everyone can enchant, and hit for the supported specs with
     the talents from the log (WoW Forever has no sockets or gems).
   - *Flask and elixirs:* Forever lets a flask and elixirs stack, one elixir per exclusive group, so the sim takes all of
     them and the raid pages ask for both. `missingElixirs` (`elixirs.ts`) lists the groups each spec should have, by the
     spec of the kill; elixirs raiders don't drink aren't in it. Agility is the Mongoose (or Greater Agility next to the Grizzly), and Strength an elixir or Juju Power. `wrongFlask` there names a flask that does nothing for the class. The new Natural flasks aren't in the combatant info: `flasksAtPulls` (`flasks.ts`)
     finds them from a flask event elsewhere in the log or from the Stamina (against what the player would have
     without one, `stamina.ts`, and against their other pulls), with a guess by spec of which one when the log never
     names it (see docs/forever.md).

### Raid buffs and totems

In WoW Forever buffs and totems reach the whole raid, not a party; only a shadow priest's Dark Inspiration, Mana Spring's
ticks and Tremor Totem stay in the party. Each player's own buff table says which buffs
they had (auras still have a range, so a player out of range misses them), and that goes to the sim as it is.

Totem buffs aren't logged, and neither are casts before the pull. `analysis/totems.ts` works out when they were up:

- **Windfury Totem** from its extra attacks (damage 8516, 10608, 10610), which are asked for for the whole raid. It counts as
  down when the raid's stop for 10 s or 11 times their usual gap, whichever is longer, while the player kept attacking, and as out of range when the
  player attacked 60 times without one while the raid had them. A player with fewer than three never had it. The finding and card
  (`totemFindings`), the Cooldowns timeline and the `windfury` what-if use the same times.
- **Strength of Earth and Grace of Air** from stats (`analysis/totemStats.ts`). Every cast in the log carries the caster's own armor and
  attack power, and the totems change those by exact amounts: 154 or 168-170 armor, 42 or 46 attack power (twice that for warriors, paladins,
  shamans and druids). A value counts as with the totem when the same player also had exactly the step less, and as without it when they
  had the step more, so procs that come and go in both states don't matter. At the pull, cloth wearers' strength and agility in the combatant
  info say whether it stood. On 42 kills all 57 of the shamans' casts in the log agreed, and the two ways agreed on 151 of 158 pulls. Only when neither
  says anything do the casts below count, with the usual totem assumed before a shaman's first (`assumed` on the row). The rank comes from
  the casts too (`totemRank`), the trainer's best when there are none.
- **Mana Spring, Mana Tide and Healing Stream** from their ticks. Mana Spring ticks every 2 s, at full mana too; Healing Stream only on
  someone hurt, so it is a minimum. The Recap shows Mana Tide's uses instead of its share of the kill (`RaidTotemKill.uses`): its casts, plus one
  that ticks before the first of them, set down before the pull.
- **All others** from the shamans' casts (`totemCastsOf`): a totem stands until the same shaman sets down another of its element, dies, recalls it (Totemic
  Recall; Totemic Call only moves the totems), or it runs out. One set down before the pull isn't in the log, so that is a minimum too.

The raid's Recap has a row per totem (`analysis/raidTotems.ts`, `GuildSummary.totems`), from one more request a kill with only the fields it reads.

The sims have them for that long: `debuffSplit.ts` splits the iterations over them as for the boss's debuffs. Elemental and
Enhancement drop their own totems in the sim, so other shamans' totems don't count on top (`sim.excludeBuffs`).

## Healers (`server/analysis/healer/`)

Healers aren't simmed (WoWSims' healer specs have no rotation or incoming damage), so everything
comes from the log and a comparison with other healers.

1. **`data.ts`** fetches a kill raid-wide in about 10 calls: healing, damage taken, casts, buffs,
   deaths, mana changes (`resourcechange`), combatant info, the healing table (spec icons) and
   the boss's melee per player (finds tanks). One fetch covers every healer in the raid.
2. **`model.ts`** (`FightModel`) builds the shared picture: HP over time for everyone (on events, for the
   actor `resourceActor` points to; Forever logs points and `maxHitPoints`, older logs a *percentage*),
   max health (from the log when it has it, otherwise big hits divided by the
   percentage they took, otherwise the class's base health from WoWSims plus `10 × stamina`), deaths (Feign
   Death is logged as a death at full health and skipped), tanks (tank spec with a real share of the boss's melee, or over 20 % of it,
   e.g. a player the boss fixates on) and healers (healer spec and at least 5 % of the raid's healing).
   Mana is read in two layouts: `amount/max/type 0/cost`, or shifted by one field (`amount` = max,
   `max` = cost, `type` = current), which some loggers write, including the guild's.
3. **`metrics.ts`** computes per healer: assignment (share on tanks), mana and cooldowns, spells with ranks,
   overheal split by cause (judged from the hole when the healer committed: cast start, or
   just before an instant lands; a heal over time by its whole run), cancelled casts, reaction, saves, preheals on tanks, activity and
   idle in 100 ms steps, upkeep (Earth Shield, Lifebloom stacks, players with Rejuvenation and the like) and dispels, plus deaths (burst,
   fast or with time to save, and whether the ability hits on a timer; healers who were dead then are marked). Ranks come from the spell ID
   (`data/wowsims/heal-ranks.json`, from `extract-wowsims-data.mjs`). Four things the log doesn't say outright:
   - **Penance** is logged at 0 mana with a cast per bolt. It counts as one cast at its rank's cost, less 5 % per point of Improved Healing, which matches the mana bars.
   - **Innervate** gives mana without an event, so it's what the mana bar gained while it was up, beyond its usual. One cast on somebody else has `to`: it
     counts as used, but isn't judged by the druid's own mana.
   - **Breaks:** two seconds or more in which no healer casts and the rest of the raid casts less than half as often as usual are the fight's doing (`breakTicks`), and
     aren't idle time or time not casting. No healer casting alone isn't enough: with two healers, both can stand idle in the middle of a fight.
   - **Free casts** (`FREE_MANA_BOSSES`, Well of Sorrow): no healing per mana.
   `untalented` lists the cooldowns the healer has no talent for (`COOLDOWN_TALENTS`).
4. **`peers.ts`** finds five healers to compare with: the boss's `execution` and `speed` rankings
   (whole raids; the rows have number of healers, damage taken and deaths, so the environment is matched without extra
   calls). Rankings' `damageTaken` is exactly the sum of damage on players without absorbs, so peers are matched on
   ours without them too (`raidDtpsRanked`); the pages show both sides with absorbs, from the logs. Per candidate raid one call: the healing table `by=target` (the row's `startTime - reportStart`
   is the fight's start in the report, so the fight list isn't needed), which gives each healer's share on
   tanks and spec icon. Raids are checked 8 at a time and only until there are enough healers to choose from.
   Three steps: the same number of healers and ±25 % damage per healer;
   ±1 healer and ±40 %; otherwise the nearest assignment. Up to 12 candidates per step get their
   parses checked at once (fight list for the server and 1 lookup each): median ≥ 50 over at least 3 kills, and the most stable are picked. (HPS parses are
   low for everyone in raids with many healers, so a higher bound throws exactly them out.)
   With nobody on the boss, `findOtherBossPeers` tries the raid's three nearest bosses, 16 raids on each (`match: 'otherBoss'`).
5. **`compare.ts`** fetches the peers' kills, splits the numbers into *rated* (fair whatever the raid) and
   *context* (HPS, share of the raid's healing, total overheal, mana left) and makes findings. With peers from other bosses only potions, cooldowns,
   cancelled casts and upkeep are rated (`ANY_BOSS`): in the pool the rest differs as much between bosses as between healers. Casting less and spells hardly used are
   findings only when the healer is behind on healing (HPS and share both), left someone low or cast less overall. `habit` on a finding is its name over an evening.
6. **`raid.ts`** makes the healer rows for the raid pages, without peers but with each kill's healer score. Wipes are only
   fetched while the held-back check is on.
7. **`history.ts`** and **`shared/healerScore.ts`** are the healer score. `shared/healerScoreRef.json`
   (about 12 KB, built by `scripts/healer-score-ref.ts` without calls) has per spec and measure a
   linear fit to the raid context and the pool's adjusted values at every 2nd percentile, and
   per boss how far the pool's percentiles are from 50 (subtracted from each part, so every boss
   is on the same scale), plus each spec's usual share of the healing and per boss the threshold for an
   uneven healing distribution (`healingSplit`; off in WoW Forever for now, with the held-back check: `splitChecks`); the score is computed in the browser from a handful of numbers per healer per kill (`HealerScoreInputs`).
   `/api/healer/history` finds the healer's ranked healing kills in the four weeks up to the report
   (one `parses` call per raid zone). With the visitor's own key the browser fetches and
   analyzes each kill itself directly from Warcraft Logs (`web/src/wclBrowser.ts`; the v1 API
   allows it with CORS), with the same code as the server (`healerKillScores`), 3 kills at a time.
   On Render a kill took 2–3 s of the server's tenth of a CPU core, even from the cache, and two at a time
   shared the same core; in the browser it takes 0.7–1.6 s, mostly waiting on the network. Without their own
   key (a local server) `/api/healer/kill` gives the same from the server. The browser stores them in IndexedDB (`parse-mirror` /
   `healer-kills`), because Render free loses the server's cache on every restart; without IndexedDB
   they're only kept in memory. The healer analysis also sends every healer's numbers on its own kill along,
   so it isn't fetched again.

A healer analysis costs about 10 calls for the own kill, 10–60 to find peers and about 50 for
their kills the first time (around 10 seconds cold, against 47 before the calls ran in parallel); peers are shared
by every healer with the same spec on the same boss.

## Healer and tank pages in the browser

With the visitor's own key the healer and tank analysis runs in the browser (`web/src/roleBrowser.ts`,
loaded only when such a page opens) with the same code as the server: `server/analysis/healer`,
`server/analysis/tank` and `raidRoles.ts` take a `WclReader` (`server/wcl/reader.ts`), which both
the server's client and `web/src/wclBrowser.ts` implement; Warcraft Logs' v1 API allows calls from
the browser (CORS). The browser client keeps fight lists, tables, events and rankings in memory
(at most 400 answers) and runs 6 calls at once, with the server's tries, timeouts and page cap (`fetchCore.ts`). So
the code must not read files: tank stats on gear
come from `server/data/gear.ts` as a JSON import, and the error messages don't name the supported
DPS specs (that would pull in every spec file).

- `/api/role/:code/:fight/:source` decides whether the player gets the healer, tank or DPS analysis
  (the same rules as `/api/analyze`); DPS still goes to `/api/analyze`.
- A tank analysis from the browser is sent to `/api/tank/sims` (`analysis` and `simInput`), so
  the server can build the tank sims as for its own; they run in the browser as before.
- `/api/raid/:code/:source?roles=browser` leaves out the healer and tank rows (`player.rolesPending`
  says what the browser should look for), and the browser adds them with `applyRoleRows`.
- **Show healers**/**Show tanks** and the healer score's kills are computed fully in the browser.

Without their own key (a local server on its own key) the server does it all as before. Checked with
both clients on the same raid: the healer page, the tank page, the raid pages, Show healers and Show tanks
gave the same numbers; only rankings (rank ±1) were fresher than the server's cached ones.

## Tanks (`server/analysis/tank/`)

1. **`data.ts`** reuses the healer analysis's raid-wide data (who the boss hit, every kind of outcome,
   casts, deaths, combatant info) and fetches 3 more calls per tank: their damage (threat), their buffs
   with bands (when they were up) and the debuffs on the boss (not its adds: `debuffsOn`) from anyone (another warrior's Thunder Clap
   slows the boss for every tank). Druids get a fourth, their own debuffs, for Lacerate, which stacks per
   druid (`OWN_DEBUFFS`). For peers `fetchTankFightLite` only fetches
   the tank's own data (about 8 calls). `isTanking` decides with the melee-taken table (spec icons)
   whether `/api/analyze` should give a tank or healer analysis. A bear off-tanking adds can have the cat's
   `Druid-Feral` icon there; it counts when it took a fifth of the melee and was in bear form (`inBearForm`).
   - With `hostility=1`, `sourceid` is read as an enemy's id, so "debuffs this player put on the boss"
     (a druid's Lacerate) are fetched with the filter `source.name="…"` (`source.id` doesn't work in tables). That also fixed
     the DPS analysis's own debuff rows, which used to always be empty.
   - A stance or form held from before the pull isn't in the buff table; `withHeldAuras` adds it from
     combatant info, or for a warrior without one from `startingStance` (`server/analysis/stance.ts`). A paladin's
     Righteous Fury and a druid's Dire Bear Form are in neither: the form is proven by what the druid cast in the pull, and
     Righteous Fury counts as up (`assumed`, shown on the page) unless the pull shows it being put on or taken off.
2. **`specs/tanks.ts`** has the threat values from WoWSims with the source file for each;
   `scripts/check-threat.ts` checks them against the WoWSims source. The formula is WoWSims':
   `(damage × the spell's multiplier + flat bonus) × the player's multiplier`, only for hits that land,
   plus 5 threat per rage and 0.5 per mana the tank gains (Bloodrage, Spiritual Attunement...), times the
   stance and talent multiplier where the sim does so. The tank's own heals give 0.5 threat a point of health
   restored, times the spell's `healMult`, the school's and the player's multiplier, as in WoWSims Forever. Heals and
   mana from spells with the game's no-threat attribute (`data/wowsims/no-threat.json`) give none.
3. **`metrics.ts`** computes: who the tank tanked (the enemy that hit them most) and the role (main ≥ 40 %
   of its hits), effective health (armor is the median from the hits, because combatant info only has it from
   the pull; without a Stoneshield potion's armor or a healer's armor proc (Ancestral Fortitude, Inspiration), and for druids only from hits in bear form), defense from gear (`data/wowsims/tank-stats.json`, extracted from WoWSims' database) plus
   talents, the outcomes of the hits (hitType: 0 miss,
   1 hit, 2 crit, 4 block, 7 dodge, 8 parry, 15 crushing), mitigation coverage, threat, cooldowns,
   taunts and how much the boss hit non-tanks.
   - Mitigation that was ready (`mitigationReady`): down, past its cooldown (`mitigationUse` in `specs/tanks.ts`) and, for Shield
     Block, with the rage for it 0.3 s before the swing. Rage is the last the log stated (`rageOf`; logged tenfold).
     `spareSunders` are the tank's Sunder Armor casts on five stacks less than 15 s old.
   - `casts` (per minute alive) and `gcdShare` count only the class's own abilities.
4. **`peers.ts`**: the execution and speed rankings as for healers. The rows have the number of tanks; raids
   where the spec's own (DPS) rankings have a tank of the spec are checked first, so rarer specs (bears)
   are found. Per candidate raid one call (the melee-taken table with spec icons and share of the boss's
   melee). Peers who died are skipped.
5. **`compare.ts`** splits into rated and context and makes findings; **`raid.ts`** makes the rows for
   the raid pages.
   - `sameTarget`: a tank on adds compares only with peers on the same NPC, one on a boss with those on any of its bosses. The
     others (`peer.otherTarget`) are left out of every row that depends on the enemy and of all advice (`advicePeers`), which needs three of the rest.
   - One cause, one finding: `mitigationFindings` has a warrior's crits and crushing blows with Shield Block's uptime. What can't be
     acted on (a bear's crits, bad luck in the opener) is a context row.
   - `castGaps` ranks abilities cast under 70 % as often as the peers' median by the threat those casts are worth. Heroic Strike and Cleave
     count as one, as both go out with the next swing.
   - The opener (`openerOf` in `metrics.ts`): threat in the first 10 s from the pull (`pullThreat`), first
     attack (`startSec`, auto attacks included) and the boss's first hit on the tank (`bossSwingSec`). The rest
     is measured over 10 s from the first attack: only the tank's own attacks (not Thorns or Blessing of
     Sanctuary); avoided attacks are counted at the ability's average threat when it lands, and crits
     per ability against the tank's own crit rate for the rest of the fight (the overall rate for abilities with under 10
     landed hits) at the difference between the ability's crit and an ordinary hit. Both are signed
     (luck is negative). Use of abilities and global cooldowns is counted from casts (damage only stands in
     for abilities without casts in the log; seal and Thorns damage isn't use).
   - `openerVerdict` in `compare.ts` splits the difference to the peers' median: start = seconds after peers
     × your threat per second from the first attack, luck = your bad luck minus the peers' median, the rest =
     rotation and gear. The verdict is the biggest part, or `mixed` if none is close to half. For a warrior it is `sunders`, which makes
     no finding, when threat was low but the enemy had five Sunder Armor in time and swung at nobody but tanks in the first 20 s
     (`opener.lost`; not known for peers).
   - Sunder Armor (`tank/sunders.ts`): `opener.sunders` has when the enemy the tank opened on had five, who cast them and the tank's
     misses, from everyone's Sunder Armor events. The summary view leaves out missed attacks, so a cast landed when the debuff was applied,
     stacked or refreshed right after it (`landedCasts`). It is one request for the analyzed warrior (`fetchSunders`); a peer's come with
     their other events. Left out when the boss had Expose Armor instead. In time is up to 4 s over the usual for as many of the five cast by the
     tank (`USUAL_FIVE_SEC`: medians of 100 peers over all bosses, as one boss has too few who stack alone).
   - `analyzeTank` also returns `simInput` for the tank sim: who to sim (you and peers)
     and the boss's melee (`bossMeleeOf`) from the tank in your raid that took most of its hits. With too few of them (Kathris, Ancient of
     Decay) the swings in the peers' kills count too (`pooledMelee`).

### Tank sims (`server/sim/tank.ts`)

- Tank specs in the DPS format live in `server/specs/tank-sim.ts` (WoWSims' tank talents, options and
  APLs in `data/wowsims/`), so the DPS analysis's `collectPlayerFight` (gear, race, talents from the log,
  raid buffs) and `buildRequest` are reused. `buildRequest` gets `tank`: the player stands in front of the boss
  as its tank (`raid.tanks`, `tankIndex`, `inFrontOfTarget`), and the boss swings with `swingSpeed`,
  `minBaseDamage` and possibly `dualWield` from the log. The sim's tank is healed for the damage per second the tank
  took in the log (`healingModel`), so health-based cooldowns aren't used on every pull.
- The boss: the median of the time between swings (for two weapons: to the swing after next), divided by Thunder
  Clap's slow by its uptime in your raid; `minBaseDamage` = average hit before armor ÷ (1.25 +
  0.00102 × attack power; 0.00052 before WoWSims 1.0.52), with the boss's attack power lowered by
  Demoralizing Shout by uptime (`core/attack.go` `EnemyWeaponDamage`, no creature melee mod). The raid's debuffs split
  the iterations by the times they were up, as in DPS sims (`forTank`, `simWithDebuffs`), and the opener gets those up in its ten
  seconds in the log, from the tank's first attack (`openerEnvironment`). When one isn't up, the warrior and bear rotations put up their own.
- The boss swings only as often as it did at that tank (`swingSpread`): in a sim it hits all fight, the tank has rage and Revenges they
  never had. Spread evenly, nearly every swing finds the mitigation up, so damage taken comes from a second sim with the boss at its own pace.
  Boss phases (`damageWindows`) go in as in DPS sims, but not in the opener's. Fears, breaks and adds stay out.
- A warrior tank's own debuffs (`tankDebuffs` in the spec, `analysis/debuffCasts.ts`): the player's event request also has the raid's casts of Sunder
  Armor, Thunder Clap and Demoralizing Shout. Thunder Clap and Demoralizing Shout the tank cast at least half of are left out of the raid's debuffs, so
  the rotation casts them. Other warriors' Sunder Armor that landed on the boss goes in as `loggedSunders` (`wowsims-patches/logged-sunders.patch`),
  a stack at each time that runs out after 30 s, on the same debuff the simmed tank stacks. The opener's sim casts the tank's own Sunder Armor when
  they did in the log and no others (`openingSunders`, `castAt` in `request.ts`).
- Per tank two or three sims (the whole fight, once more for damage taken when the boss was off them for a while, and the 10 s opener) and two gear swaps for you; at most 1,000 iterations
  (threat and damage taken settle quickly). Sims run as DPS sims through `/api/sim`; the server
  remembers a `simulate` function for each analysis, and the tank sim fetches the peers' gear with the client from
  the request that starts it (with `ROLES_NEED_OWN_KEY` only the visitor's own key).
  `worker.js` sends threat and dtps back along.
- Items WoWSims doesn't have are left out of all sims (before, the whole sim failed) and named in the notes.

## The sim (`server/sim/`)

- **`request.ts`** translates a player's fight into a WoWSims `RaidSimRequest`: gear, talents,
  race, consumables, rotation (APL from `data/wowsims/`) and boss (level, armor, type from
  `game.ts`). The spec's `timedCooldowns` (e.g. Recklessness, Arcane Power) are used at
  the time the player used them, and not at all if they didn't. The adds the player hit follow the boss as targets
  of `wowsims-patches/timed-adds.patch` (preset 99990, "Timed Add"): each spawns and dies at its own target inputs,
  deals no damage and gets none of the raid's debuffs. A second boss is such a target too, with its own armor and debuffs from the log
  (`analysis/severalBosses.ts`; `raid.targetDebuffs`). Tank sims leave them out; `rotationAdds` says whether the
  player's rotation, after the spec's edits, switches to AoE for them (a shown action counts the targets) or only puts its DoTs on them. A spec's
  `aplRewrite` can change the whole APL, groups and variables too: `warlockAdds` adds Hellfire for warlocks who cast it.
  Warriors' sims also get the rage and Enrages from the hits they took (`raw.hits`, made by `analysis/hits.ts`) as `loggedHits`
  (`wowsims-patches/logged-hits.patch`), and one more sim without them for Hits taken in the DPS gap. Tank sims don't: their boss swings.
  When Onyxia had the player feared (`raw.feared`, from `lostControl` in `analysis/phases.ts`), their sim sits it out as `loggedFears`
  (`wowsims-patches/logged-fears.patch`); its request for a player's events asks for that debuff only on bosses in `BOSS_FEARS`.
  The same goes for the breaks a boss forces on everyone (`fight.held`, from `bossBreaks`, for the bosses in `BOSS_BREAKS`), set in `analyze.ts` once `markSharedGaps` has been over the gaps; those hold their pets as well.
  A boss with phases gets the log's `damageWindows` (`wowsims-patches/damage-windows.patch`). When it's away for one of them,
  `onCurrentTarget` has the rotation check its DoTs on the target it's on, not on the boss.
- **`environment.ts`** translates buffs and debuffs from the log into WoWSims' raid/party/individual
  buffs and debuffs, plus mana from others (Innervate, Mana Tide). Buffs WoWSims doesn't
  know (world buffs like Rallying Cry...) are added as stats weighted by uptime. Trinkets' on-use buffs
  aren't: WoWSims
  sims the trinket itself from the gear. Boss debuffs up 10–90 % of the fight keep their times (`partialDebuffs`); one that
  doesn't change what the sim measures, or without times in the log, counts as up the whole fight from 40 %. Auras that share a slot (`analysis/auraSlots.ts`: Faerie
  Fire or Curse of Recklessness, Demoralizing Shout or Roar, Leader of the Pack or Moonkin Aura) count by the time
  any of them was up, as the one up longest (`slotAuras`).
- **`debuffSplit.ts`** splits a sim's iterations over the sets of debuffs in the log, by how long each set was up, and merges the
  results into one (`simWithDebuffs`). Only debuffs that change the spec's damage split it (`forDamageOf`). Each part goes on
  in the random numbers where the one before stopped, so split sims still pair by iteration (`noise.ts`).
- **`scenarios.ts`** runs what-ifs and execution:
  - *Your setup* (your own), *consumes* (the group's most used, swapped in per category; a mana potion of yours
    isn't traded for a damage one),
    *raid buffs* (what most of the group had; nothing you had is ever
    removed), *gear* (rank 1's gear) and *all of the above*. *Missing enchants* and *Top 10 talents* (`whatIfs.ts`): the group's usual enchant on
    slots you left empty and most of them enchant, and the build among theirs closest to all of them, when it's at least three
    DPS points from yours. *Top 10 cooldown times* and *weaves*: the cooldowns the sims use when the log did (`timedCooldowns`) at the
    group's median first use, and the abilities most of them weave in (`aplGroupsByCast`, warriors). *Windfury all fight* for melee who had it under 90 % of the kill. A spec can add its own (`sim.whatIfs`): the
    hunter's full melee weave, the warlock's missing Demonic Sacrifice.
  - *Execution:* real DPS ÷ the sim of the player's own setup on their own kill (length and, for
    warriors, the execute phase from their first Execute), scaled so the group's median is 100 %
    (not with fewer than three players in it, as in the gap tiles). Each
    player is also simmed on your kill, so the difference can be split into gear, cooldowns and weaves, raid buffs, kill length, adds, play and luck: once with
    their raid buffs, once with yours, once with your cooldown times and weaves too (`withYourPlay`, only when they differ), and on their own kill length with your adds when either of you hit any (`simDpsYourAdds`).
    For a player who died, the sim is cut to the time they were alive (`whileDead`): it loses the share of
    the damage that the players who lived did in that part of the kill (`analysis/pace.ts`, `PlayerFightRaw.pace`), or the
    share of the time with fewer than three of them. The abilities go by their own pace, scaled to that total. The rest is `deadSimDps` on the row. Proc uptimes and the luck sims
    count the time alive too.
  - **Order:** all sims share one limit on how many run at once, and are queued
    as soon as they can be: the scenarios and each player's own sim right away, luck and kill-time sims
    when the player's own sim is back. Each sim has a fixed seed, so the order doesn't change
    the results.
  - **Where sims run** (`server/sim/browser.ts`, `web/src/browserSims.ts`): the server makes each
    sim a job and gives the browser up to 24 at a time. The browser fetches jobs
    (`GET /api/sim/:id/jobs`, long poll), gives each job to a free Web Worker (one per core,
    at most 6, or 10 with at least 8 GB of memory; the module is compiled once and shared) and sends
    the results back (`POST /api/sim/:id/results`, tried again after a network error). Workers close a minute after
    the last sim. A sim that runs 10 minutes fails, and its worker is replaced (a stuck WebAssembly sim can't be
    stopped otherwise). Opening the same analysis twice joins one run; leaving it gives the run up
    (`POST /api/sim/:id/leave`), so the server hands its jobs to the next browser at once. Finished sims are kept in
    the browser's IndexedDB with the report data (`sim:<sim build>:<SHA-256 of the request>`): with the fixed seed the
    same request gives the same result, so a top player's sims come back from it in the next analysis of that boss and
    spec (20 of 36 sims in a test). The hosted site runs 500 iterations, other installs 1000 (`SIM_ITERATIONS`).
    The compared players' sims get half of that, but at least 250 (`groupIterationsFor`), and the sims that only split
    their gap into parts half again, at least 125 (`stepIterationsFor`).
  - **Small answers:** the worker calls `raidSimTotalsJson` (`wowsims-patches/totals-json.patch`), which adds each action up over its
    targets and leaves out what the page doesn't use. With twenty adds the full answer is over 2 MB of JSON.
  - **The sim download:** `wowsim.wasm.gz`, 6.8 MB. The hosted site's build also writes a brotli copy (4.9 MB,
    `vite.config.ts`), which the server sends to browsers that take brotli (only over HTTPS).
    The page fetches and compiles it while the server makes the analysis (`preloadSim`); the workers start with the sims.
  - **Failures:** a compared player whose sims fail (gear or talents WoWSims rejects) or a what-if that fails is left
    out with a note; tank sims leave out a peer or gear swap with a warning. Only your own sim failing fails the run.
    Jobs not answered within 90 s are sent out again, and after 20 s if the browser
    that had them has stopped asking. A worker that crashes, or a job over 10 minutes,
    gives an error instead of hanging, and the next run gets new workers. The sim files' URLs have
    a hash of the files (`vite.config.ts`), so a new sim doesn't need a version bump. With `SIM_MODE=cli` up to
    eight `wowsimcli` processes run on the server (`SIM_PARALLEL`), one analysis at a time; each process
    uses every core itself.
- **`luck.ts`**, **`procs.ts`** and **`chanceProcs.ts`**: luck in three parts, see [sim-accuracy.md](sim-accuracy.md). `chanceProcs.ts` counts procs that come one by one (Windfury Totem,
  Clearcasting, overloads) against the sim's rate; what one is worth can take a sim without the totem or talent, for your setup always and for the others when they were at least one proc off.
- **`noise.ts`**: standard errors on sim numbers. Every DPS sim asks for each iteration's DPS
  (`saveAllValues`, `SimDps.values`); two sims are paired iteration by iteration (same seed), so
  `deltaSe` on what-ifs and `noise` (gear, raid buffs, kill length, adds) on each player get the small shared noise, and
  `groupGapSe` gives the sim's noise in the tiles' group average (`noise.group` on your row). Everything but play
  is paired against the sims without hits, where a player has any.
  The values are only used on the server and aren't stored in the result. The browser's worker rounds them to
  0.1 DPS to keep the upload small (about 6 KB per sim at the browser's 1,000 iterations).
- **`abilities.ts`**: per ability real DPS on the boss, the sim's DPS and casts (or hits for Melee,
  procs and pets), with the names matched as in `luck.ts`. Used by Play by ability. When the sim fought adds, both
  sides count them (casts from luck with procs are `procCasts`): the sim's actions sum every target, and the log's damage and hits on the adds
  (`addAbilities`, from `adds.ts`) join its boss outcomes, which stay boss-only for the luck analysis.

`shared/dpsGap.ts` splits the difference to each top player into gear, cooldowns and weaves, raid buffs, kill length, adds, hits taken, time dead,
play and luck (`gapParts`), gives the tiles' ± (`gapNoise`: only what's measured, the sim's noise and the luck numbers') and splits
Play per ability (`playByAbility`). It runs in the browser, so it's tested
without sims (`tests/dpsGap.test.ts`).

`shared/abilityCompare.ts` compares abilities from the logs alone, for "What the top 10 do differently" and Fix first: each
player's `abilityDamage` (`analysis/abilityDamage.ts`: damage, the part on adds, hits and targets per hit) and casts, yours against the group's
median, per second alive. A spell both sides only cast on a proc (`fight.procs`) is held against the procs that came. Survival hunters are held against those who play their way, from range or in melee (`shared/playStyle.ts`), when at
least three do; the findings and what-ifs follow it. Tested in `tests/abilityCompare.test.ts`.

## The web UI (`web/src/`)

- `App.tsx` controls views and URLs (`route.ts`). Opened fights are remembered in the tab, so back/forward
  doesn't run the analysis again. If the server has forgotten an analysis (restart), it's run again
  automatically.
- `group.ts` gives every panel the same words for the comparison group.
- The components in `components/` match the tabs: Overview (`GapStrip.tsx`, Fix first, `TopDifferences.tsx`, findings), Rotation,
  Cooldowns, Consumes, Gear (incl. hit), Sim (luck, what-ifs, where the difference comes from), Players.
- `fixFirst.ts` picks the three Fix first cards and their order, by DPS, and what's named under them.
- `FightNote.tsx` is the note above the DPS gap: most of it is damage on adds, or the boss has phases.
- `findingGroups.ts` merges findings of one kind (`group` on a finding) for the overview and counts them for its tab (`toLookAt`); `fix` on a finding is its
  short wording for a Fix first card. The healer and tank pages use the same panels through `FixAndFindings`.
- `useWidth.ts` measures an element, for charts whose layout or labels depend on the room they have.
- Dark is the default theme, set in `web/public/boot.js` before the page draws. Light is kept in `sessionStorage`, so
  each new visit starts dark.
- `components/tank/` is the tank page (Overview, Survival, Threat with
  the opener in `TankOpener.tsx`, Sim in `TankSim.tsx`, Peers) and the tank parts of
  the raid pages; `/api/analyze` answers with `kind: 'tank'` for tanks. The tank sim starts when the Sim
  tab opens, and is remembered per analysis. `tankEvening.ts` finds what the kills of a raid opened so far have in common, for the raid page;
  the other kills would cost about 100 requests each.
- `components/healer/` is the healer page (Overview, Mana, Spells, Response, Peers)
  and the healer parts of the raid pages. `/api/analyze` answers with `kind: 'healer'` for healers. `healerEvening.ts` is what the opened kills'
  advice has in common, by `habit`; `EveningPanel.tsx` shows it for healers and tanks.
- `RoleOverview` in `FixFirst.tsx` lays out Overview on the healer and tank pages: with nothing to fix, the findings card is one line and the
  numbers move up beside the peers. `RowTable` in `HealerTables.tsx` shows just your numbers when there are no peers, and `roleTabs.ts`
  leaves out the Peers tab.
- Survival on the tank page was four tabs (`TankSection`, `IN_SURVIVAL` in `roleTabs.ts`), and a healer's Overheal and Deaths were their
  own (`HealerSection`; now on Spells and Response). Findings and old links still name them, and the page scrolls to that part.
- `FightBar.tsx` is the one line above every tab but Overview on all three pages (`DpsBar.tsx` fills it for DPS); the full header and
  tiles are on Overview only. The parse on the DPS page (`ParseBadge.tsx`) is an optional lookup in `analyze.ts`: a rate limit leaves it out.
- `Progress.tsx` opens a kill by finding the character in that log by name (`playerIn` in `fightNav.ts`), since a player's ID differs
  per log; it's looked up on click only, and a failed lookup links to Warcraft Logs instead.
- `fightNav.ts` has the report's fights and players (fetched once per visit) for the two menus on a fight page: `BossPicker.tsx` with its
  arrows, and `PlayerMenu.tsx`, which is the name in the heading and gets the route through `FightNavContext`. Switching player drops pasted
  logs (`refs`), which were picked for the first one's spec. `raidSort.ts` is the order of the whole-raid table.
- `DeathBanner.tsx` marks the player's own death under the header on Overview of all three pages, and as a pill in
  the header and the line above the other tabs. `shared/death.ts` (`ownDeathOf`) finds it: the first death on the kill and the first cast after it (a
  resurrection). A hunter who acts again within 10 s had feigned it, and a priest's second death within 16 s is the
  end of Spirit of Redemption, the real one. DPS analyses carry it as `diedAtSec`/`backAtSec` on the fight
  (`collect.ts`), which takes the time dead out of idle time, casts per minute and cast efficiency (`buildMetrics` does
  it for uptimes; `buffs[].uptimePct` stays a share of the kill, as the sims read it). Healer and tank analyses as `died` (`ownDeath` in `healer/metrics.ts`).

## The API

| Endpoint | Answer |
|---|---|
| `GET /api/config` | The public part of the game profile (Warcraft Logs site, Wowhead path) |
| `GET /api/quota` | Usage for the key in use |
| `GET /api/report/:code` | The report's bosses and players |
| `GET /api/raid/:code/:source` | One player's raid |
| `GET /api/guild/:code` | Everyone on every boss |
| `GET /api/guild/:code/healers` | Every healer on every boss (without peers) |
| `GET /api/guild/:code/tanks` | Every tank on every boss (without peers) |
| `GET /api/progress/:code/:source` | One player's parses over time |
| `POST /api/analyze` `{report, fight, source, mode, refs}` | The analysis (`mode`: `auto`, `top`, `peers`, `reference` or `baseline`; `refs`: report codes for `reference`); for a healer the healer analysis (`kind: 'healer'`) |
| `POST /api/sim` `{analysisId}` | Starts sims for an analysis (with `SIM_MODE=cli`: waits and returns the result) |
| `GET /api/sim/:id/jobs` | Browser sims: pending jobs, or the finished result |
| `POST /api/sim/:id/results` | Browser sims: results of jobs that ran |
| `POST /api/sim/:id/leave?runner` | Browser sims: this browser gave the run up |
| `POST /api/tank/sims` `{analysis, simInput}` | A tank analysis made in the browser, kept for its sims (own key only) |
| `GET /api/wcl/rankings/:encounter/:classId/:specId?page&metric` | v2 rankings in v1's shape (`metric`: `dps` or `hps`) |
| `GET /api/wcl/raid-rankings/:encounter/:metric?page` | v2 raid rankings (`metric`: `speed` or `execution`) |
| `GET /api/wcl/parses/:region/:server/:name?zone&metric` | A character's parses from v2 in v1's shape |

Analyses are kept in memory (the latest 50, `MAX_ANALYSES`), so the sim step can reuse the
fetched data; the oldest go first, but never while their sims run, unless no browser has asked for their jobs for two minutes. Tank analyses sent from browsers are at most
5 MB each and 64 MB together (`MAX_UPLOADS_MB`); one sent again keeps the copy already here. Other request bodies
are at most 1 MB.

Errors: the visitor's own mistakes (a bad report code, a trash fight, a player who isn't in the report) are
`BadRequest` (`server/errors.ts`) and answer 400; a healer or tank view without the visitor's key on the hosted site
403 with `needsKey`; Warcraft Logs failures 502. Every answer is JSON, unknown API paths and bodies that are too large
or not JSON included.

Every answer carries a Content-Security-Policy (`server/http/security.ts`: the page's own files, Google Fonts,
Wowhead's tooltips, Warcraft Logs; no inline scripts, which is why the theme and tooltip settings are in
`web/public/boot.js`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` and
`X-Frame-Options: DENY`. A local install (listening on 127.0.0.1) answers only requests addressed to `localhost`,
`127.0.0.1` or `[::1]` (and `PUBLIC_HOST`), so a web page can't reach it through a name of its own (DNS rebinding). Lookups on the server's Warcraft Logs key are limited per visitor
(`VISITOR_LOOKUPS_PER_HOUR`); an analysis counts as three lookups and the healer and tank panels as two, and what a
request fetches beyond 15 calls per lookup is charged while it runs (`server/wcl/meter.ts`). With
their own key there's no limit. `/api/wcl/*` and the search have their own limit of 1,200 points of the v2 account an hour per visitor.
A visitor is an address: the last one in `X-Forwarded-For` that isn't a proxy of the host's or Cloudflare's
(`TRUSTED_PROXIES` in `server/http/limits.ts`), as Render has Cloudflare in front of every site.
Errors that would hit every other lookup too (rate limits, a blocked address, no answer) are a `WclOutage`
(`server/wcl/fetchCore.ts`), which searches over many logs let through instead of skipping the log; the API marks them `outage`.
`web/src/pageError.ts` turns a failed page's error into what `ErrorPanel.tsx` says and offers. It knows the Warcraft Logs
errors by their wording (`client.ts`, `v2.ts`, `wclBrowser.ts`), so change the two together.
