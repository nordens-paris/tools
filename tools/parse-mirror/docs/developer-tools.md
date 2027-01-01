# Developer tools

Every script runs from the project folder with `npx tsx --env-file=.env scripts/<name>.ts ...`.
Scripts that sim use the command line sim (`WOWSIMS_CLI`). They share the server's cache, so repeat
runs cost nothing from the Warcraft Logs budget.
`npm run typecheck` also checks the scripts. `npm test` runs the tests in `tests/`. CI runs typecheck,
tests and build on every change (`.github/workflows/ci.yml`).

One-off scripts live in `scripts/dev/` and run from there. That folder belongs to the private repo only
and isn't copied to the guild's: `buff-list.ts`, `cd-timing.ts`, `ci-keys.ts`, `ci-probe.ts`, `ci-stats.ts`, `dump-request.ts`, `gap-check.ts`, `healer-analyze.ts`, `names-probe.ts`, `parse-probe.ts`, `party-probe.ts`, `pet-probe.ts`, `rage-probe.ts`, `raw-hits.ts`, `resist-check.ts`, `role-sweep.ts`, `sb-auras.ts`, `sb-gap.ts`, `sb-hits.ts`, `seal-procs.ts`, `show-detected.ts`, `show-env.ts`, `sim-one.ts`, `sim-timing-page.ts`, `sim-timing.ts`, `sim-vs-log.ts`, `target-probe.ts`, `temp-enchants.ts`, `totem-probe.ts`, `try-analysis.ts`, `unknown-ids.ts`, `wasm-timing.mjs`, `white-hits.ts`.

Scripts that work across many players (`sim-vs-log`, `crit-unbiased`, `audit-auras`,
`cd-timing`, `show-env`) pick a spec with `SPEC=<key>` (e.g. `SPEC=warlock-destruction`,
`mage-arcane`, `priest-shadow`; the default is `warrior-fury`). The rest find the spec from the player.

## Build and data

| Script | What it does |
|---|---|
| `check-wowsims.ts [--from=x.y.z]` (`npm run check-wowsims`) | Is there a newer WoWSims Forever? Lists the newer releases' notes and sorts their changed files: sim files Parse Mirror reads that were removed or changed, protos, simulation code per class, and how many only changed comments. `--local <old> <new>` does the same from two source folders, exactly |
| `update-wowsims.mjs --latest\|<version>\|<folder>` (`npm run update-wowsims`) | Downloads a release's source (with `--latest` or a version), prints the change report against the previous version's folder, builds, extracts the data, regenerates the request types and runs the smoke test and typecheck |
| `build-wowsims.mjs <clone> [--wasm-only]` | Applies `wowsims-patches/` to a sim clone and builds the WebAssembly sim into `web/public/sim/` and `bin/wowsimcli` |
| `screenshots.ts [url] [--only=landing,healer,...]` | Takes the README screenshots with the example logs (needs `npm run dev` and Chrome/Edge). `--only` takes some groups: landing, warlock, warrior, peers, hunter, healer, tank, raid |
| `extract-wowsims-data.mjs <clone> [--only=file,file]` | Fetches names, icons, talent trees, procs, APLs and tank stats into `data/wowsims/` (`npm run extract-wowsims`); `--only` writes only the named files. SIML rotations are translated with `bin/wowsimcli` (or `WOWSIMS_CLI`), so the CLI must be built |
| `prefetch-guild-logs.ts [--logs=12]` (`npm run prefetch-logs`) | Puts the guild's latest finished raids in `data/guild-logs`, so their raid pages cost no calls after a release. Only fetches what this computer doesn't have: about 2 calls a kill. Older logs leave the folder |
| `gen-sim-types.mjs` | Writes the types of WoWSims' requests (`server/sim/proto/wowsims.ts`) from its `.proto` files, so the typecheck fails when a field is renamed. Run by `update-wowsims` |
| `talent-map.mjs` | Maps Warcraft Logs' talent IDs to WoWSims' talents. Run by `update-wowsims` |
| `package-windows.mjs <tag>` | Builds the Windows package for a release ([operations.md](operations.md)) |
| `check-threat.ts <clone>` (`npm run check-threat -- <clone>`) | Checks the tank threat values in `server/specs/tanks.ts` against the WoWSims source |

## Everyday tools

| Script | What it does |
|---|---|
| `full-run.ts <report> <fight> <source> [top\|peers] [iterations]` | The whole analysis and every sim: findings, what-ifs with changes, and execution split into gear, raid buffs, kill length, adds, hits taken, time dead, play and luck |
| `try-analysis.ts <report> <fight> <source> [--sim] [--dump file.json]` | The analysis as text; `--dump` writes the sim request |
| `log-probe.ts <report> <fight> <source>` | Everything about one player in one fight; the starting point for a new spec |
| `pulls-probe.ts <report> [source]` | A report's boss fights, and one player's combatant info at each: spec icon, talent string and talent IDs the map doesn't know |
| `top-probe.ts <encounterId> <class id> <spec id> [count]` | What the top players of a class/spec do on a boss: weapons with weapon type, temp enchants, hit and expertise rating, pets, talent split and casts per minute, plus the casts most of them use. Needs no spec file |
| `exec-breakdown.ts <report> <fight> <source> [iterations]` | Per ability, where real and simmed DPS part, and auras with different uptime |
| `totem-check.ts <report> <fight> <source>` | Shamans, the totems assumed or seen (raid-wide in WoW Forever) and Moonkin Aura for each compared player |
| `show-env.ts` / `show-detected.ts <report> <fight> <source>` | Buffs and debuffs, and what the sim environment makes of them |
| `dump-request.ts <spec> <report> <fight> <source> <file.json>` | A player's sim request as JSON |
| `healer-check.ts <report>:<fight> [...] [--json file]` | The healer numbers for every healer in one or more kills, one line per healer, plus deaths |
| `healer-peers.ts <report>:<fight> [name ...]` | Which peers each healer gets, from which raids, and what it cost in calls |
| `healer-analyze.ts <report>:<fight> <name>` | The whole healer analysis as text: rated numbers, context, spells and findings |
| `healer-score-ref.ts` | Builds the healer score's reference pool (`shared/healerScoreRef.json`) from the kills `healer-pool.ts` collected, without calls: fit and percentiles per spec and a correction per boss. Checks that the pool sits around 50 for each spec, boss and raid, how healers score against a pool without their own guild, and how steady the score is within a night and between two. A spec with under 30 healers isn't scored. Run again for a new phase, after collecting new kills. `--out=<file>` writes somewhere else, for a trial |
| `healer-pool.ts [--raid=hyjal\|barrow\|onyxia] [--guilds=n] [--kills=n] [--second=n] [--boss=3488] [--per-hour=1500] [--plan] [--spec="Discipline Priest"] [--healers=3]` | Collects WoW Forever kills for the healer score's pool into `.cache/healer-score-samples-forever.json`: one log per guild, spread over the execution rankings, and a second Hyjal night for some. All three raids take about 1,000 requests (2–3 per kill, through `healer-night.ts`). It keeps to `--per-hour`, saves after each night, stops at a rate limit, and goes on where it stopped when run again. `--boss` takes one boss from the top of its ranking, for one too few raids have killed (Umbrinoth). `--spec` looks through raids for ones that brought a spec the pool has too few of, and `--healers` takes raids with that many healers. `--again` measures the kills already collected once more, from the cache, for when a habit's definition changes |
| `tank-check.ts <report>:<fight>[:<name>] [...]` | The tank numbers for every tank (or one) in one or more kills |
| `tank-analyze.ts <report>:<fight> <name>` | The whole tank analysis as text: peers, rated numbers, context and findings |
| `talent-dps.ts <encounter ID,encounter ID...> [spec key]...` | Which talents do nothing for a spec's DPS in the sim, over three top players per boss: writes `data/talent-no-dps.json`, so they aren't given as advice. Take a boss with adds and one without. Run it again after a WoWSims update that changes talents |
| `unknown-ids.ts` | Gear items and enchants in the cached logs (every player in every analysis run on the machine) that WoWSims or our data doesn't know, most used first with a Wowhead link. Unknown items are left out of sims; if an ID is the same item under another ID, it can go in `ITEM_ALIASES` in `server/data/db.ts` |
| `role-sweep.ts <report> [...]` | The healer and tank numbers for every healer and tank on every boss kill in the reports, with checks for NaN, crashes and numbers outside their bounds (e.g. armor over 75 %) |
| `record-fights.ts <name> <report> <fight> <id=Label[:tank]>...` | Records what collecting those players' fights asks Warcraft Logs and the armory into `tests/fixtures/wcl/<name>.json.gz`, with every name and the report code replaced, for the whole-fight tests (`tests/fightReplay.test.ts`, replayed by `tests/helpers/wclReplay.ts`). It starts from an empty cache, so each request goes out once on the `.env` key: keep it to a few players. After a change that's meant to change the collected fights, `UPDATE_FIXTURES=1 npx tsx --test tests/fightReplay.test.ts` rewrites the expected result; check its diff |
| `tank-sim.ts <report>:<fight> <name> [iterations]` | The tank sim with the command line sim (`WOWSIMS_CLI`): the boss, the opener verdict, threat and damage taken against the sim for you and peers, and gear swaps |

## Sim accuracy

| Script | What it does |
|---|---|
| `validate-spec.ts <spec-key> <encounterId...> [--n=10] [--iterations=500]` | The sign-off of a spec's sim setup (`--ids` shows report, fight and source for `exec-breakdown.ts`): sims the top players on each boss and shows execution before and after luck (median and the middle half), plus abilities in the log the sim never used, gear WoWSims doesn't have, and weapon enchants or consumes that aren't wired up. Top players should land around 90–105 % of their sim after luck, with the middle half within about 12 points. Forever's raid encounter IDs come from `scripts/dev/raid-encounters.ts` (see [forever.md](forever.md#the-raids)) |
| `sim-vs-log.ts boss <encounterId> [count]` | Real vs simmed DPS for top players, with crit on the main ability |
| `sim-vs-log.ts player <report> <fight> <source>` | Casts, crit and damage per ability, real vs sim |
| `sim-vs-log.ts crit <encounterIds...>` | White/yellow attack tables outside Recklessness over many players |
| `crit-unbiased.ts` | Crit vs sim over *all* kills for a sample of players (the selection check) |
| `audit-auras.ts <encounterIds...>` | Auras on top players that aren't wired to the sim |
| `cd-timing.ts <cooldown> <encounterIds...>` | When top players use a cooldown, as a share of the fight |
| `swing-table.ts <spec-key> <encounterIds...> [--n=8]` | White swings over a spec's top players, log vs their own sims: crit, glancing, miss, dodge and parry |
| `white-hits.ts <report> <fight> <source> [runs]` | One player's white swings: swings per second, outcomes, attack power and the swing's damage before armor, log (`unmitigatedAmount`) vs the sim's debug log |
| `armor-check.ts <report> <fight> <source>` | The boss's armor measured from the log (every normal physical hit has damage before and after armor) per 10 s, vs what the sim assumes. Blood Frenzy (+4 % after armor) shows as about 500 less armor |
| `armor-timeline.ts <report> <fight> [seconds]` | The first physical hits with the boss's armor next to when armor debuffs landed: the boss's own armor and what each debuff takes |
| `resist-check.ts <report> <fight> <source>` | Share of a player's spell hits with a partial resist, and damage resisted, per ability |
| `seal-procs.ts <report> <fight> <source>...` | What a Retribution paladin's seal procs came from (white swing, Crusader Strike, the other seal) |

## Sim speed

| Script | What it does |
|---|---|
| `sim-timing.ts <report> <fight> <source> [iterations]` | One player's own sim with the command line sim: time, events per second and auras. Saves the request in `.cache/sim/timing-*.in.json` |
| `sim-timing-page.ts <report> <fight> <source> [iterations]` | Every sim behind a DPS page one at a time: count, total time and the slowest |
| `wasm-timing.mjs <request.json>...` | The browser's sim (WebAssembly on one core, as in a Web Worker) on saved requests |

`EXTRA_STATS="13:221,17:140"` adds stats to every sim in `sim-vs-log.ts` (14 AP, 17 hit rating,
18 crit rating) for experiments.

## Investigations (one-off scripts)

Used to find specific bugs; kept as examples and to repeat the check.

| Script | Investigated |
|---|---|
| `sb-gap.ts`, `sb-hits.ts`, `sb-auras.ts` | Shadow Bolt damage in the log vs the sim (Improved Shadow Bolt, spell power) |
| `rage-probe.ts` | Rage from damage taken (Death & Decay) |
| `target-probe.ts` | Damage split across targets (adds) |
| `pet-probe.ts` | Pets and localized pet names |
| `party-probe.ts`, `totem-probe.ts` | Party auras and shamans' totem casts |
| `ci-stats.ts`, `buff-list.ts`, `raw-hits.ts` | Combatant stats, every buff and raw hit details |
| `parse-probe.ts`, `temp-enchants.ts` | A character's raw parses; weapon enchants at the pull |
| `healer-score.ts`, `healer-outcomes.ts`, `healer-crossval.ts`, `healer-weeks.ts`, `healer-pool-bosses.ts` | The healer score's prototype and its TBC pool (WoW Forever's is `healer-pool.ts`): which measures are a trait of the healer and fair across raids ([healer-score.md](healer-score.md)) |
