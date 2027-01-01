# WoW Forever in Parse Mirror

Parse Mirror runs on WoW Forever from v0.9.0. TBC Anniversary is removed: profile, data, specs and
tests. This page collects what's particular to Forever, and how the sim is kept up to date.

## Logs

- **Two sites.** Links go to `forever.warcraftlogs.com`, but the v1 API doesn't exist there
  (404). Report data (fights, tables, events) is fetched from `classic.warcraftlogs.com/v1`, which
  reads the same reports (`reportHost` in `server/game.ts`, `WCL_HOST` overrides).
- **Rankings come from v2.** v1 gives empty rankings for Forever encounters. Rankings, parses and
  raid rankings are fetched from v2 (GraphQL, `server/wcl/v2.ts`) with `WCL_CLIENT_ID` and
  `WCL_CLIENT_SECRET`, which live only on the server. v2 is also fetched from `classic.warcraftlogs.com`
  (`WCL_V2_HOST`), since the Forever site issues tokens but has no v2 API. Rankings opened with the
  raids on 9 December; empty answers (a boss nobody has killed yet) are remembered for 15 minutes. See [architecture.md](architecture.md).
- **Dungeons** are one fight per run, with `dungeonPulls[]` and the dungeon's ID as boss, or one fight per dungeon boss (a
  raid's log that went on into Scholomance). `raidBossesOnly` (`server/wcl/forever.ts`) sets the boss to 0 on every
  encounter outside `RAID_ZONES` (`server/raids.ts`), so only raid bosses are offered and counted, also in reports that
  mix dungeons and raid kills. A new raid shows up once it is in `RAID_ZONES`. (Until the raids opened, each dungeon boss pull was analyzed as a test mode.)
- **Bosses typed as NPCs.** Warcraft Logs types some encounter bosses as NPCs (Sylvestris Dusksong beside Stormwraith).
  `BOSS_NPCS` in `server/wcl/forever.ts` lists them per encounter, and `isBossEnemy` counts them as bosses (for the
  tank pages, the boss's health and its melee; damage counts on every target, as Warcraft Logs ranks it).
- **Combatant info** comes at each boss pull, not at the start of the fight, and has no hit rating.
  The talents only exist as `talentTree` (trait entries). `talent-entries.json` (from wago.tools'
  `TraitNodeEntry`, product `wowf`) translates them into the sim's talent string
  (`normalizeCombatantInfo`), so talents come from the log and not from a preset.

## Comparison before rankings

`?vs=` picks the group; without it, it's `auto`:

| Group | Who | When `auto` picks it |
|---|---|---|
| `top` | Top 10 parses on the boss | When Warcraft Logs ranks the boss |
| `peers` | Same item level, a slightly better parse | Only when you pick it |
| `reference` | Other players of your spec on the same boss in this report and in pasted reports (`&refs=CODE,CODE`, at most 5), best DPS first | When there are no rankings, but someone else has your spec on the boss |
| `baseline` | No group: your fight against the sim of your own setup | When there are neither rankings nor other logs |

In `baseline` the sim makes one row, "Your sim": your setup, played the way the sim plays it, without
luck. It has rank 1, so the DPS gap tiles and Play by ability work unchanged: gear, raid buffs and kill length are 0,
and the difference is split into play and luck. The sim isn't scaled (k = 1); nor is it with fewer than
three players in the group (`simScale` in `shared/dpsGap.ts`), because one or two players' own play
would otherwise set the scale. Execution follows the same rule: below three players it's against your own sim, unscaled. Findings in `baseline` are only those with a fixed answer (hit cap, missing
consumables); fixed bounds for cast efficiency don't fit a warrior who's short on rage.

## The sim

WoWSims Forever (`github.com/wowsims/forever`) releases several times a day, and new versions can rename
fields, move files and change rotations. Updating is kept manual, so every change gets a look before it
reaches visitors, but it takes two commands:

```powershell
npm run check-wowsims
```

```powershell
npm run update-wowsims -- --latest
```

`check-wowsims` (`scripts/check-wowsims.ts`, `server/sim/wowsimsReleases.ts`) asks GitHub for releases newer
than `data/wowsims/version.json`, prints their notes, and sorts the files they changed by what matters here:

- **Removed or renamed files Parse Mirror reads:** the update fails, or reads stale data, until they're fixed.
- **Changed files Parse Mirror reads or copied from:** rotations, presets copied into a spec by hand, the
  database, files our patches change. Which files these are isn't a list to keep up to date: it's every path
  into the sim's source (`ui/`, `sim/`, `proto/`, `assets/`) named in our code, comments included, plus the files
  in `wowsims-patches/`. So a comment like "presets from `ui/specs/rogue/dps/presets.ts`" puts that file on watch.
- **Protos**, and **simulation code** per class (tests left out).
- Files whose change is only in comments are counted, not listed (the sim restyles comments across hundreds of
  files at times).

GitHub lists at most 300 files per release; the check says when a release hit that. The dev server
(`npm run dev`) also says at start when a newer release is out. It asks GitHub at most once an hour, and only on a
machine with the `WoW Forever Wowsims/` folder, so never on Render or in the Windows package.

`update-wowsims -- --latest` (or a version, `-- 1.0.35`, or a source folder) downloads the release's source to
`WoW Forever Wowsims/forever-<version>`, prints the same report exactly, from the previous version's folder
when it's still there, and then builds WebAssembly (`-tags with_db`) and the command line tool with our patches
(`wowsims-patches/`), deletes the old extracted data and extracts new (items, enchants,
consumables with their buff IDs, each food's Well Fed aura and value, talent trees, the APLs, spell names from
`sim/core/spelldata`, warrior stance requirements), generates TypeScript types from the sim's protos, runs
`tests/simSmoke.test.ts` and typecheck and shows what changed. A renamed field in the request
therefore fails in typecheck or the smoke test, not for a visitor. From 1.0.156 to 1.0.164 (29 December 2026) nothing in the extracted data changed, and the same
requests with the same random seed gave the same DPS to one decimal on 56 of 60 kills (three per DPS spec) and the same threat on 15 tank kills. The rest: Shadow
within 0.05% (Shadowform isn't cast twice), one Affliction kill 0.75% lower (Amplify Curse's cooldown starts when it's used up) and one Arms kill 0.3% (within noise). The version is shown at the bottom of
the page.

From 1.0.164 to 1.0.184 (1 January 2027), the same requests and seed on 96 kills, six per spec: no change for Frost, Fury, Assassination, Feral and most of
Affliction, Shadow and Retribution. Fire −0.4 to −0.9% (Ignite loses what a target's level adds to its damage), hunters up to −0.6% and now and then +0.1% (their
base stats, measured again), Arcane −0.1 to −0.2%, Elemental and Balance 0 to −0.2%, Subtlety with Death Mark +0.2 to +0.3%, Enhancement within ±0.4% (noise). Arms, Combat, Demonology and
Destruction had no stored kill to compare. Eight tank kills: the same threat for warriors and the bear, −0.1% for the paladin. New in the sim and used here: Inferno (a warlock's
Infernal), other raiders' Arcanite Dragonlings, and the scrolls that put Striking or Quickening on a mage's staff. The rogue and Elemental rotations changed too
(Elemental casts Chain Lightning on one target only when it's off cooldown).

The patch `timed-adds.patch` adds a target AI (preset 99990, "Timed Add") that spawns and dies at
the times in its target inputs, so a sim can fight a log's adds; see [Adds](#adds) under The raids. `logged-hits.patch` gives a
player rage and Enrage at the times in the log, `logged-fears.patch` takes them out while a boss has them feared, `logged-sunders.patch` has other warriors' Sunder Armor land when it did,
`damage-windows.patch` gives a boss its phases, `consecration-bonus.patch` puts Consecration's bonus on 16 enemies instead of 4, and `totals-json.patch` gives the browser its sim calls with JSON in and out, small answers and a readable error for an unknown field; see [sim-accuracy.md](sim-accuracy.md#patches-in-wowsims-wowsims-patches).

## Consumables and boss mechanics

- **Food:** a Forever food casts "Nutritious Food", which hands its value to a Well Fed aura that every food of
  that stat shares (1249520 is spell damage for every fish that gives it). The log's Well Fed can't say which
  food it was, so the sim gets the strongest food behind the aura ("Well Fed, simmed as Lobster Stew"). The
  extract script reads the link from the sim's spell data (`wf` in `consumables.json`).
- **Class spells in the consumable list:** Magic Candle and Brimstone cast Fireball ranks 1 and 2, so their
  spell IDs aren't used to find consumables (`CLASS_SPELLS` in `server/data/consumes.ts`).
- **Free casts:** Well of Sorrow's Power Overwhelming (a debuff on the player, about a minute at a time) keeps
  mana full. The sim has no such thing and ran out of mana, so the mana of the casts made while it was up goes
  to the sim as MP5 over the fight (`FREE_MANA_DEBUFFS` and `freeManaOf` in `server/wcl/forever.ts`). The log gives no cost for a free cast,
  so it counts as what the spell cost the player before the debuff. Until v0.9.31 it counted as nothing: Destruction's sims Life Tapped 12 to 30 times a kill,
  which the players never did, and cast 49 Incinerates against 67. Their fit went from 122 to 101%. It also
  stacks every 3 s while the player stands in it, 3 % attack speed and spell haste per stack, added up (measured
  from a Retribution paladin's swings: 3.6 s at none, 1.7 s at about 38). `averageStacks` gives the sim that haste
  as haste rating at its average over the kill, for melee players too. Hunters' pets and warlocks' demons take their
  owner's haste rating in the sim since WoWSims 1.0.156, and do so in the logs: on Well of Sorrow a succubus swings every
  2.0 s at no stacks on its warlock and 0.88 s at about 45. The sim setup lists both.
- **Mana with no buff:** Blessing of Wisdom (a tick every 5 s from the paladin) and Mana Tide Totem (four ticks, 3 s
  apart) show only as mana gains on the player, never in the buff table or the pull's auras. Mana Spring Totem the same, every 2 s, at full mana too. `manaTicksAsBuffs` in
  `collect.ts` makes them into buffs (uptime from the ticks, Mana Tide's uses from their groups), so the sim's
  environment finds them.
- **Class buffs off at each death:** the log removes Arcane Intellect, Fortitude, Mark of the Wild, Divine Spirit,
  Shadow Protection and the blessings when a player dies, but rarely logs them coming back (no apply, no cast), and
  combatant info has no auras from others. Warcraft Logs' tables then show the player without them for the rest of
  the night. `longBuffs.ts` reads their events over the whole log: on at the pull when the next event removes them,
  when the last one before left them on, or when the last one removed them and nothing follows; off when an apply
  follows a removal, or when the log never shows them on the player. One request per player (the analysis, the raid
  page; `playerLogEvents`, which also brings the player's combatant info at each pull for the flask search) or per
  report (the guild page). It can't tell a raid that really stopped rebuffing after the last death.
  On top of that, `assumedClassBuffs` takes them as up all fight whenever a class that brings them is in the kill
  (mage, priest, druid; one blessing per paladin in `blessingOrder`: Kings, then Might or Wisdom by role, Kings, Wisdom, Might for a hunter and Kings, Might, Wisdom for Enhancement, Retribution and Feral; Forever has no Salvation), as the log
  still loses some. The raid and guild pages mark these "assumed".
- **The new flasks:** combatant info lists the old flasks but not WoW Forever's Flasks of Natural Accuracy,
  Aggression, Precision and Swiftness (30 Stamina, and 2 % hit, crit, less dodge and parry, or haste in Hyjal Summit
  and the Barrow Deeps). The log shows one only now and then, when it sends the player's own auras again (an apply
  together with their stance). `flasksAtPulls` in `server/analysis/flasks.ts` takes, per pull: a flask in the
  combatant info; else a flask event at most 2 hours before the pull; else the Stamina, two ways:
  - **Against a model** (`newFlaskByStamina`, `server/analysis/stamina.ts`): the Stamina, Intellect and Spirit the
    player would have without a new flask, from the sim's own numbers (`data/wowsims/stat-sources.json`, written by
    the extract script): class base stats, race offsets and multipliers, gear and enchants, the player's own auras
    (elixirs, scrolls, Well Fed) and talents (Toughness, Demonic Embrace...). What the log doesn't say is tried both
    ways: the race, each random suffix an item could have rolled ("of the Bear"; the log names the item only), the
    other players' Kings, Mark of the Wild, Fortitude, Arcane Intellect and Divine Spirit (the combatant info lists
    only the player's own auras), a Well Fed's value, and the flask. Intellect and Spirit pin down what Stamina
    shares with them. A pull gets an answer only when every way that fits agrees. Blood Pact, Songflower, Spirit of
    Zandalar and Mol'dar's Moxie are tried only on players the log shows them on somewhere (they come with the long
    buff request), as each one alone can pass for a flask. No answer for a druid in bear form (Heart of the Wild's
    Stamina) or gear the sim doesn't have. Where a player's pulls then disagree, a pull's answer stands only if its
    Stamina also steps by a flask against a pull with the other answer: a new gear set can fit a flask by chance.
    Checked against 2,451 pulls whose flask the log named (an old flask, or a new one), hidden for the test, in our
    raids and eight top logs: no false new flask, and 15 of the 20 new ones found.
  - **Against the player's other pulls**, net of the gear, when Intellect and Spirit and the player's own stat auras
    match (so Kings, Gift of the Wild or a Stamina food didn't change): the same as on a pull with a new flask is that
    flask, and 30 more (33 with Kings) than on a pull without one is a new one, also between two pulls with no
    known flask.

  The rated stats at the pull leave out the 2 %, so a new flask seen only in the Stamina is the one the player
  used elsewhere in the log, else a guess by spec, marked "(guessed)" (`likelyNaturalFlask`: Accuracy for casters,
  Swiftness for healers, Aggression for the rest). The sim gets the guess. A class icon without its spec gives no
  guess: that flask has no name and the sim can't have it. The game calls Swiftness's buff (1293743) "Flask of
  Natural Accuracy"; `spellName` and `fixedSpellName` (`server/data/spellNames.ts`) fix it. The raid and guild pages
  and the analysis use it; the analysis
  fetches the other pulls' combatant info only when no flask is in sight. The sim grants the 2 % only when the
  encounter's `zoneId` is one of those raids, so `bossInfo` (`server/game.ts`) sends Hyjal Summit (16597) or the
  Barrow Deeps (16871) by encounter ID.
- **Pre-pull potions:** Warcraft Logs' events start at the pull, so a potion drunk before it has no cast. Its buff is
  in the combatant info at the pull (Greater Stoneshield, 17540, the same ID as the cast), and `potionsUsed` in
  `raidAudit.ts` counts it as "(pre-pull)" unless the cast is logged in the first 3 s.
- **Potions against a creature type** (Demon Slaying, Elemental Purging, Beast Slaying): 5 minutes, so raiders drink one before
  the pull and another potion in the fight. The buff table mostly has it, but on Old Gloomlurker only one of the top ten warlocks had it there. Another's
  log has it 100 s before the pull, so on Elementals, Demons and Beasts the whole-log request asks for that buff too (`slayerPotion.ts`; no extra call). The sim
  drinks it as long before the pull (`ConsumeUse.prepull`), which leaves the potion slot to the other one. Some logs have nothing at all while the
  damage shows it: Corruption ticks on Gloomlurker 9.3% harder than on a Foglurker with the same curse, Siphon Life 7%, which is just what 105 spell damage gives each. Those sims stay without.
- **Gear the sim lacks:** new items reach WoWSims' database a release or two after the game (Onyxia's loot and the
  Hyjal items came in 1.0.37). Such an item is left out of that player's sim; a weapon (a hunter's ranged one) or two
  items or more, or a log without the weapon (disarmed or changing weapons at the pull: 1 of 813 rows in the review), make the sim `partialSim` (`unsimmedGear` in `sim/request.ts`), and the player stays out of the
  group's medians, sim scale and tiles (`groupRows` in `shared/dpsGap.ts`).

## Game numbers

| What | Forever |
|---|---|
| Level | 60 against a level 63 boss (3731 armor) |
| Ratings per 1 % | Hit 10, crit 14, haste 10, expertise 10; hit and crit are shared by melee and spells |
| Melee miss | 8 % for special attacks without extra weapon skill, 6 % with +5; dual wield +19 % on white swings; boss dodge 6.5 % (`server/analysis/weaponSkill.ts`) |
| Rage from damage | 2.5 rage per 243.6 damage from a level 63 boss, times 0.6: of a melee swing before armor, and of twice the damage of anything else (`server/analysis/hits.ts`) |
| Tanks | Defense 300 + gear (1 rating per point), 440 to be crit immune (a warrior is with Shield Block up: 7 s, two blocks); armor against level 63: armor / (armor + 5755) |
| Base health | Level 60 values from the sim's `base_stats.go` |

## What has been ported

- **Fury Warrior:** full analysis and sim. The APL is picked by weapon (`fury` or `fury_2h`), and
  the groups Sunder Armor, Overpower, Rend, Hamstring and Recklessness are turned on by what
  the player cast themselves.
- **Arms Warrior:** full analysis and sim with the sim's `arms` APL in Battle Stance (Mortal Strike, Slam,
  Overpower, Rend, Spearing Strike, Sweeping Strikes). Recklessness, stance dance, Hamstring and
  Sunder Armor are turned on by what the player did. Fury and Arms share `server/specs/warrior.ts`
  (cooldowns, hit, options); the spec is found from the icon or, without it, the tree with the most points.
  Tried on a real Arms log from Lower Blackrock Spire: weapon speed and damage per swing match
  the sim; the difference was the play (late start, pauses, Sunder Armor over Mortal Strike).
- **Rogue (Assassination, Combat, Subtlety):** full analysis and sim with the sim's one rogue APL
  (`rogue.apl.json`), which picks Mutilate, Hemorrhage or Sinister Strike from the talents. Its
  variables (Use Slice and Dice, Use Backstab, Use Expose Armor, Start In Stealth, Use Ambush Opener, Use Vanish
  for Damage) are set from what the player did. Slice and Dice became a variable between WoWSims 1.0.74 and 1.0.101
  (off by default; the sim's UI turns it on with 3 points in Improved Slice and Dice), in place of a talent check.
  The three specs share `server/specs/rogue.ts`.
- **Enhancement Shaman:** full analysis and sim. The sim has no `apls/` file for Enhancement; the rotation
  is in the spec's saved build (`ui/specs/shaman/enhancement/builds/default.build.json`, `player.rotation`)
  and is extracted to `shaman-enhancement.apl.json` (`aplFromBuild` in `extract-wowsims-data.mjs`). Shamans
  don't dual wield in Forever. The imbue isn't in combatant info, so it's found from the damage ("Windfury
  Weapon" 439440, "Flametongue Attack"); Windfury Totem's attacks (10610) on the shaman themselves don't count as
  a raid buff, since the sim's rotation drops its own totem. Tried on four UBRS logs: swing speed and
  Windfury Weapon procs match the sim; the differences were the play (pauses, death mid-fight, no
  Lightning Bolt at five Maelstrom stacks). Tidal Focus (Restoration) gives 1 % melee and spell hit per rank;
  the sim's build takes 2.
- **Elemental Shaman:** the rotation is only in the spec's `defaults.siml` (`shaman-elemental.apl.json`, like Shadow).
  Elemental Mastery is called Lightning Mastery (16166) in Forever; the logs call it "Master of the Elements" or
  "Lightning Mastery", and `spellName` gives the sim's name, so it matches. It's simmed at the player's time
  (`timedCooldowns`), like Arcane Power. The rotation drops Strength of Earth, Windfury, Mana Spring and Searing
  Totem itself (`excludeBuffs` like Enhancement) and Mana Tide Totem (1325256) under half mana; the player's own Mana Tide
  is taken out of the raid environment when they cast it (`selfProvidedIfCast`, buff "Mana Tide" from cast "Mana Tide
  Totem"). The imbue is found from the damage; otherwise none (a caster uses oil). Tidal Focus gives 1 % spell hit per
  rank, and the sim's build takes 5.
- **Totem damage:** the log gives a totem's damage as a combined pet row (Searing Totem with "Attack" 10436),
  the sim as the player's own spell (the totem's summon, 10438). `petsOf` in `collect.ts` used to drop totems entirely
  from the player's hits, so Play by ability showed 0 for the totem; now the hits count under the totem's name. Tried on
  dungeon logs: Elemental was at 82 % and 87 % of the sim with Lightning Bolt casts almost equal (22 vs 22.9 and 19
  vs 19); a player with 75 % active time was at 63 %.
- **Hunter:** the sim has one hunter spec with three play styles (`Hunter.Rotation.playstyle`), each with its own SIML rotation
  (`ui/specs/hunter/dps/apls`): `turret`, `turret_hawk` (the hawks before Serpent Sting and Aimed Shot), `default`
  (weave) and `melee`, extracted as `hunter-*.apl.json`. The sim's UI picks the rotation and sets its "Use
  ..." variables in `simpleRotation` (`spec.ts`); `hunter.ts` does the same from the log: under 3 melee attacks
  (Raptor Strike, Mongoose Bite, Strider Kick) a minute is turret, otherwise weave with at least 8 Auto Shots a
  minute and melee without. A weaver gets the weave rotation with the sim's `missed_weaves` (WoWSims 1.0.64): at each
  Auto Shot the rotation rolls whether to walk in. `missedWeaves` takes it from the log as 1 − melee swings (white
  swings and the Raptor Strikes that replace them, misses included) per Auto Shot. On 28 top Survival weavers on
  six Hyjal bosses (no Beast Mastery or Marksmanship hunter weaved) they let 42-85 % of the windows go by, and the
  sim swung 89 % as often as they did (median; it fires more Auto Shots, as it loses none walking). Execution went
  from 114 % of their sim with the turret (middle half 109-123 %) to 96 % (94-101 %), leaving out Bandalar, where
  every hunter is far over the sim, weave or turret. `whatIfs` (`hunterWhatIfs`) adds "Full melee weave" (`missed_weaves` 0, when they let
  10 % or more of the windows go by) and "No weaving" (the turret); `weaveDamage` (Melee, the melee specials and
  Windfury Attack, the pet's left out) gives the what-if's melee DPS from the log. The pet families are Forever's (`pet_families_auto_gen.go`); `petFamily` in `collect.ts`
  finds them from the family's own ability (Lightning Breath, Savage Rend ...), Bite and Claw as Cat. A pet's Faster
  Attack and Cobra Reflexes are normalized in the sim (same damage per second), so they aren't set. The sim's Auto
  Shots now count as casts (`simRatesByName`). Tried on seven dungeon logs: turret hunters were at 94-108 % of
  the sim with Aimed and Arcane Shot casts equal, a BM with the pet out half the time at 70 %. Melee hunters were at
  89-114 %: in the log they swing their weapons more often than in the sim (65 vs 54 swings in one pull). Running out after Serpent
  Sting, as the sim does, costs as much in swings as Serpent Sting gives, so that isn't the cause.
- **Retribution Paladin:** full analysis and sim. The sim's rotations are SIML (`apls/*.apl.siml`); the built
  `wowsimcli siml parse -json` turns them into APL JSON (`aplFromSiml` in `extract-wowsims-data.mjs`, so
  `update-wowsims` must build the CLI before the extraction, which it does). The sim's own UI picks the rotation and sets its
  variables in TypeScript (`ui/specs/paladin/retribution/spec.ts`, `simpleRotation`); `paladin-retribution.ts`
  does the same from the log, and `sim.aplGroupCasts` switches the groups "Activate assigned aura" and "Cast
  assigned judgement" to the player's aura and seal. Tried on UBRS logs: a Holy Shock paladin hit the sim within
  1 DPS; Undead paladins need the race from Touch of the Grave, since the Tauren guess gave about 30 % too little melee damage.
  Without Wisdom or Mana Spring the sim's rotation spends its mana on Consecration and has none left for Hammer
  of Wrath at the end.
- **Feral Druid (cat):** full analysis and sim with the sim's one cat APL (`adaptive.apl.siml` → `druid-feral.apl.json`),
  which adapts to the talents itself; it has no `simpleRotation`. Warcraft Logs gives bears the same `Druid-Feral` icon:
  `roleOf` in `server/analysis/role.ts` sends a druid who was in bear form longer than in Cat Form to the tank page
  (`inBearForm` in `analysis/tank/data.ts`, `auraIcons`/`rivalAura` in `specs/tanks.ts`). Not the share of the fight, since
  a bear who died early was only in form for part of it. On a kill's melee-taken table a bear off-tanking adds has the
  same icon, so `isTanking` counts a `Druid-Feral` who took a fifth of the melee and was in bear form as a tank, and the
  tank raid summary looks at Feral icons too (Bandalar and Old Gloomlurker: 51 % and 32 % of the raid's melee).
- **Mage (Arcane, Fire, Frost):** one shared mage module (`specs/mage.ts`) with the sim's five APLs as JSON
  (`arcane`, `arcaneFireFill`, `deepFire`, `ffb`, `frost` → `mage-*.apl.json`). The sim's UI always uses Arcane;
  `mageAplFile` picks instead: Frost for a player deepest in Frost (Frostfire Bolt or not: the `ffb` rotation is a
  Fire one with Scorch and Fire Blast and no Ice Barrier, and a top Frost mage there simmed 413 instead of 537),
  Frostfire Bolt for a Fire or Arcane build that cast it, otherwise the deepest tree, and Arcane with Fire fill on
  Heating Up or Pyroblast. Forever logs Arcane Missiles without a channel event, only one cast
  (10274) per missile; `spec.tickedChannels` (`foldTickedChannels` in `collect.ts`) folds each run of missiles
  into a begincast one missile before the first and a cast at the last, so casts, active time and Play by
  ability match. Missile Barrage is also logged as a cast (the proc), but doesn't count. The hit cap is 17 % against a
  level 63 boss (17 % spell miss, no 1 % floor in Forever), and Precision gives 2 % per rank to all schools. Tried on
  dungeon logs: Frostbolt hit the sim within 1 DPS on a Drakkisath pull; Arcane with Fire fill was at 78 %.
- **Warlock (Affliction, Demonology, Destruction):** one shared module (`specs/warlock.ts`). The rotations are
  only in the sim's saved builds (`ui/specs/warlock/dps/builds/*.build.json`, `player.rotation`, extracted with
  `aplFromBuild` to `warlock-*.apl.json`). The sim's UI picks a build from its `simpleRotation`; `warlockAplFile`
  picks from the deepest tree, the Wrack talent and Searing Pain vs Shadow Bolt. WoWSims dropped its SM/Ruin build in
  1.0.119, so that rotation is our copy of its last version (`data/rotations/warlock-sm-ruin.apl.json`). `demonsOf` takes the demon from
  the pet damage (an Imp without damage is in phase shift) and the sacrificed demon from `demonicSacrificeOf`
  (a `fightExtras` hook, run after the rest of `collectPlayerFight`). Demonic Sacrifice's buff (18789 Burning Shadow,
  +15 % shadow, the Imp's; 18791 Touch of Fire, +15 % fire, the Succubus's; 18790 and 18792 give health and mana) is
  almost never in the log: the sacrifice before the pull isn't logged, and the combatant info doesn't list it, so
  Warcraft Logs' table has it only on a kill where it ended (a death). With the talent and no buff in the fight, the
  kill counts as the sim build's sacrifice (`BUILD_SACRIFICE`: the Imp for Affliction and Shadow Brand, the Succubus
  for Fire Brand), unless the player's DoT ticks (Corruption, Bane of Agony, Wrack, Siphon Life; Immolate for fire)
  of two of those the player cast were 84-90 % of the upper quartile of their other boss fights in the report with the same flask, elixirs and food
  at the pull (`sacrificeTickPct`; one request for plain hits on bosses over the whole report, which fits one page of 5,000 events; the combatant infos come with the
  player's long buffs, see `playerLogEvents`).
  Then it counts as missing: a finding and a "With Demonic Sacrifice" what-if. On a guild raid, the warlock who
  forgot on Bandalar ticked 86.8 % (1/1.15 is 87 %), and every other kill of both warlocks 98-100 %. Assuming the
  sacrifice took Affliction's scale `k` on The Wild King from 105 to 91; Gharalis and Ancient of Decay are at 81-83. The curse choice (`curseOptions`) is the
  curse the player cast; Banes are cast by the rotation. Tried on dungeon logs: Demonology was at 97 % and 94 %
  of the sim, Affliction at 72-76 %.
- **Shadow Priest:** the rotation is only in the spec's `defaults.siml`, a whole saved player (gear, buffs, encounter and
  APL). `aplFromSiml` now takes `player.rotation` when the SIML file is a whole player, and otherwise the APL itself
  (`priest-shadow.apl.json`). Mind Flay and Starshards log one cast at the start of the channel (`channels`).
  Inner Fire is only armor in the sim; Shadowform starts up when the player has the talent. Tried on
  dungeon logs: 82 % of the sim on a Valthalak pull, with Shadow Word: Pain and Devouring Plague almost equal.
- **Hit and dodge by the boss's level:** `hitChance` and `expertiseOf` in `collect.ts` get the boss's level from
  `bossInfo` (63 for every raid boss). Spells miss 4 % + 1 % per level and 17 % from three levels up
  (`spellMissPct`), special attacks follow `specialMissPct`, and the boss's dodge is 5 % + 0.5 % per level
  (`bossDodgePct`), all like the sim's `target.go`.
- **Spell hit cap:** 17 % for all casters against a raid boss. The sim's `spellChanceToMiss` (`sim/core/spell_result.go`) gives 17 %
  miss against level 63 with no floor, and the sim's own stat caps for Balance and Warlock are 17. Mage, Warlock and Shadow
  used to be at 16.
- **Balance Druid:** the rotation is only in the spec's `defaults.siml` (`druid-balance.apl.json`, like Shadow).
  Innervate follows the log (`innervateUse` in `specs/druid-balance.ts`): cast on yourself gives no target in
  the sim (then it goes to the druid); given away it goes to a target dummy (`sim.targetDummies`, raid slot 1, like
  the sim's own "Innervate on other"), so only Dreamstate's share comes back. The share is logged as the same
  Innervate buff (29166) on the druid, so `sim.selfProvidedIfCast` takes the buff out of the raid environment when the druid
  cast Innervate. Nature's Reach gives 2 % spell and melee hit per rank, also for Feral. Tried on
  dungeon logs: 92 % of the sim on a Drakkisath pull and 76 % on a Valthalak pull; a druid who cast Wrath
  instead of Starfire during Eclipse was at 49 %.
- **Weapon totems:** Windfury Totem's times come from its extra attacks
  (see [architecture.md](architecture.md#raid-buffs-and-totems)). Flametongue Totem is found from its hits (Flametongue Attack 16368)
  per melee swing and only counts when it was up at least 40 % of the fight (`weaponTotemUp` in `sim/environment.ts`), as Windfury does in tank sims.
  The sim reports Flametongue Totem's hits under the totem's summon (16387), so `luck.ts` calls it "Flametongue Attack".
  Tried on UBRS logs: a cat with 3 Windfury hits on 69 swings had the totem a fifth of the time; the sim gave them
  it all fight and 44 DPS too much.
- **Poisons** are found from the damage: the log's poison damage carries the poison's name ("Instant Poison VI"). In Forever
  a poison sits next to a stone or oil, and combatant info only shows the stone, so poisons have
  their own categories (`Poison (MH)`, `Poison (OH)`) and fields in the request (`mhWeaponImbueId`).
  The hand isn't logged: with two poisons Instant goes on the main hand and Deadly on the off hand, with one on both hands.
- **Starting rage** is read from the log's rage graph (type 101) at the pull: the last reading at most 5 s before,
  otherwise 0, since rage decays out of combat without being logged (`resourceAt` in `collect.ts`).
- **Protection Warrior (tank):** threat with the sim's Forever values, which the sim reads from the game's data
  (`core/spelldata/spells_auto_gen.go`): Defensive Stance +80 % (7376), Defiance 7/13/20 % by rank and only with a
  shield, Heroic Strike, Cleave and Shield Slam with flat threat per rank (Cleave's is split between the targets), Revenge
  ×2.25, Sunder Armor 206 + 5 % of attack power, Demoralizing Shout 47 per target and Battle Shout none. Rage gives
  5 threat per rage times stance and Defiance, except Bloodrage's instant rage (2687) and Shield
  Specialization. `scripts/check-threat.ts` checks the values against the sim. Anticipation gives 4 defense per rank.
  Attack power for Sunder is taken from the hits on the tank: on the tank's own hits the field is the boss's (`resourceActor`
  2). A Sunder that lands logs no damage, but one that's missed or dodged logs a damage event of 0;
  threat is therefore counted from casts, except those with a miss at the cast. The tank sim runs the sim's `protection/apls/default.apl.json` in Defensive Stance with Battle Shout as in
  the log, and the sim's tank is healed for what the tank took per second in the log. Without healing the rotation used Last
  Stand and Shield Wall on every pull and cut the damage taken. The boss: Demoralizing Shout takes 204 attack power
  at level 60 (TBC 300), Thunder Clap makes the swings 1.2 times as long (TBC 1.1). Tried on four dungeon pulls:
  threat per cast for Shield Slam and Revenge is the same in the sim and the log, and tanks were at 50-60 % of the sim,
  mostly because the sim uses Revenge on cooldown and Heroic Strike with all spare rage. Retaliation, Recklessness,
  Death Wish, Shield Wall and Last Stand are `timedCooldowns`: they're used when the player first did, otherwise
  never (the sim's rotation cast Retaliation before every pull). `prepullAura` keeps a Retaliation that was up from
  the pull before the pull; `stanceSwap` wraps a stance swap around a cooldown the rotation's stance can't cast
  (`inStance` in `sim/request.ts`, an APL sequence: stance, cooldown, back), and the prepull stance swaps that
  were only for Retaliation are removed with it. Arms doesn't get `stanceSwap` on Recklessness, since its stance dance
  swaps by itself. Fury and Arms have Retaliation the same way.
- **Protection Paladin (tank):** Righteous Fury (25780) is +80 % threat on every school and +90 % more on Holy, so Holy
  damage is ×3.42; Improved Righteous Fury is less damage taken in Forever, not threat. Holy Shield's damage (also the
  shield strike of a Shieldsworn Holy Strike, 456544) ×1.2, Iron Creed +10/20/30 % on Holy Strike by rank. No paladin
  spell has flat threat. Righteous Fury lasts 30 minutes and is cast before the pull, and Warcraft Logs shows it neither
  in combatant info nor in the pull's buff table. Its events earlier in the report can't tell either: Warcraft Logs leaves so
  many out that going by them had 37 of 60 paladin tanks without it, three of them holding Amethrax with 274-436 threat per second next to
  players doing 877-1,078 DPS. So it counts as up unless the pull shows it being put on or taken off (`withHeldAuras` in
  `analysis/tank/data.ts`), and the page says that the log doesn't state it. It stays through a death, but Warcraft Logs writes a
  removebuff at each death anyway (the recast after it is a refreshbuff), so removebuffs within a second of the
  paladin's death don't count (`survivesDeath`). The sim's
  threat per damage matched ours on every ability (Holy ×3.42, Holy Shield ×4.104, Holy Strike with Iron Creed 3/3
  ×4.446, melee ×1.8). The tank sim runs the sim's `protection/apls/default.apl.siml` (Righteous Fury, Retribution
  Aura and Seal of the Crusader before the pull, Judgement, Swift Judgement, Seal of Fury, Consecration, Holy Shield,
  Holy Strike); a player who used Seal of Righteousness and not Seal of Fury gets that (`aplEdit` gets the player's
  casts), and Templar's Bulwark is a `timedCooldown`.
- **Bear (tank):** Bear Form (Passive2) 21178 is +115 % threat in Bear Form and Dire Bear Form; Feral Instinct is no
  threat in Forever. Maul ×1.2, Swipe ×1.75, Lacerate ×1.5 on the hit and ×2.3 a tick (`tickMult`), Primal Bite ×2.1,
  Faerie Fire 120 flat (2 a level) only in bear form (`onlyInTankAura`), Demoralizing Roar 48 flat. Rage threat
  takes the form's multiplier except Blood Frenzy's. Enrage's 2 rage a second for 10 s has no line in the log, so
  `unloggedRage` adds its threat from the casts. Dire Bear Form from before the pull is in neither combatant info nor
  the pull's buff table either (`tankAura.kept`). The report before the pull can't tell: Warcraft Logs misses some of
  the form's applybuffs (two removebuffs in a row), which read bears who never left the form as out of it. So the
  pull decides: its first Dire Bear Form event (a removebuff means it was up, an applybuff that it wasn't), else
  whether the druid cast what only a bear form allows (StanceMask 0x90: Maul, Swipe, Lacerate...). The "Bear Form" buff 17057 next to it is the shift's proc, not
  the form. `inBearForm` uses the same, so a bear with the cat's icon reaches the tank page. On three bears Dire Bear
  Form read 99-100 %, and the sim's threat per damage matched ours on every ability (Maul ×2.58, Primal Bite ×4.515,
  Lacerate ×3.225 and ×4.945 a tick, Faerie Fire 258). The tank sim runs the sim's `feralbear/apls/adaptive.apl.siml`
  (Enrage before the pull, Faerie Fire and Demoralizing Roar unless the raid has them, Primal Bite, Lacerate or Swipe,
  Maul); the bear's own Faerie Fire and Demoralizing Roar are `selfProvided`, and Barkskin and Frenzied Regeneration are
  `timedCooldowns`.
- **Healing threat (all tanks):** Forever's sim gives heals threat, as the game does: 0.5 a point of health restored
  (overhealing none), times the spell's multiplier (Holy Light, Flash of Light and Holy Shock's heal ×0.5; `healMult`
  in `specs/tanks.ts`), the school's (Righteous Fury on Holy heals) and the player's, split between the enemies in
  combat. Absorbs (Seal of Fury's Light's Fury, Templar's Bulwark) are `absorbed` events and make none. Heals and
  mana gains whose spell has the game's no-threat attribute make none either; the extract writes them to
  `no-threat.json` (Shield Specialization's mana on a block is one). The sim gives healing potions no threat (the
  item's spell gets no threat multiplier there); we count them as the game does. A peer tank's heals come with their
  casts in the same request.
- **Stance:** the game's stance requirement per spell (`StanceMask` in `spells_auto_gen.go`, which the sim enforces) is extracted to
  `warrior-stances.json`. `startingStance` in `analysis/stance.ts` finds the stance from the pull: the first
  `removebuff` of a stance, otherwise the one stance that every stance-bound cast before the first swap allows. Used
  for tanks without a stance in combatant info; tried on seven warriors where combatant info had the stance, and all matched.
- **Tank logs:** Forever logs health as points (`hitPoints`/`maxHitPoints`), not percent; max health is read
  directly. A stance the tank had before the pull isn't in Warcraft Logs' buff table for the pull, but in
  combatant info; `heldAuraBands` in `analysis/tank/data.ts` puts it back from the pull and from stance swaps.
- **Raid pages:** from the log only.
- **Healers** (`server/specs/healers.ts`, `server/analysis/healer/`): Forever's healer spells as seen in 30 healers'
  dungeon boss pulls. New heals: Penance, Holy Binding (priest), Light's Vigil (paladin), Riptide (shaman), Wild Growth
  and Bloom (druid). New mana: Litany of Light and Dark Sacrifice (priest), Illumination and Sanctified Judgement
  (paladin), Water Shield (shaman). Earth Shield, Lifebloom, Circle of Healing and Pain Suppression weren't seen but are
  in WoWSims Forever's spell data, so they stay. Mana reads from `classResources` as before (3,400–5,700 max mana at
  level 60). Proc heals are in `AUTO_HEALS`, so they're neither overheal by choice nor a reaction. Peers come from the
  boss's raid rankings as before; without them, the other healers of your spec in the same kill (`sameKillPeers` in
  `compare.ts`). Carrion Swarm and Shadow of Death are found by boss and debuff name.
- **Healer score:** on since v0.9.11, with its own pool of Forever raid kills (`shared/healerScoreRef.json`, marked
  `"game": "forever"`; one marked `"tbc"` turns the score, the healing split and the held-back check off, `scoreReady`).
  The healing split and the held-back check are off (`splitChecks: false`): too few kills per boss since the hotfix.
  All five healing specs are scored since v0.9.33. `healer-pool.ts` collects more kills and
  `healer-score-ref.ts` fits the pool (see [healer-score.md](healer-score.md#the-wow-forever-pool)).
- **Every DPS spec** is ported. A new spec follows [new-spec.md](new-spec.md); a spec without a module answers "not
  ported yet".

## The raids

Three raids opened Wednesday 9 December 2026, all with their own bosses (not TBC's). Warcraft Logs ranks them from
the first kills:

| Zone | Raid | Players | Encounter IDs |
|---|---|---|---|
| 3001 | Onyxia's Lair | 40 | 251084 Onyxia |
| 3002 | Hyjal Summit | 20 | 3337–3349, Bandalar to Nythus the Dreambound |
| 3003 | Barrow Deeps | 10 | 3483–3491, Chillhowl to Sonya Darkhollow |

Fight names in logs aren't always the boss's name: Anara Chillwind is "Priestess of the Eclipse", Elder Minderel
"The Restoration of Ala'ro", Sylvestris Dusksong "Sylvestris and Stormwraith". Council fights have several Boss
actors (Bandalar and four others, the Time-Lost Battalion's three); all of them count as the boss. Some bosses are
typed NPC and listed in `BOSS_NPCS` (`server/wcl/forever.ts`) by NPC ID and name (tables give only the name):
Sylvestris Dusksong, Broodweaver Arrax (Khalith's spider, which takes most of the damage and all the tank melee) and
Well of Sorrow (a Boss in some reports, an NPC in others).

What the fights do to the analysis (measured on two kills of each boss, December 2026):

| Boss | What's different | How it's handled |
|---|---|---|
| Elder Minderel | 30–45% of a player's damage on Druids of the Talon and the two Huntresses; the boss can't be hit for 60–80 s | Warcraft Logs ranks all damage, adds included, and so do DPS, Execution and the sim comparison. Each sim fights the adds its player hit ([Adds](#adds)). The gaps everyone has don't count as your idle time |
| Gharalis the Abyssal | Kathris comes out (a quarter of the damage) and Gharalis takes none for about 30 s | Two bosses in turns ([Boss phases](#boss-phases)) |
| Kathris the Haunted, Council of Thorns, Bandalar, Elder Tangleclaw, Onyxia | Adds take 10–50% of the damage, depending on the raid's plan | As above |
| Bandalar, Summit Guardian | Treants come in waves of up to eight; a Fury warrior's Cleave and Whirlwind hit them all, and their swings and your Thorns on them feed rage. Against a one-target sim the top 10 Furies did 130–157% | The sims fight the Treants too ([Adds](#adds)); what's left over is against the group, who had them as well |
| Well of Sorrow | Corrupted Tears take about a tenth of the damage; Consecration and Seal of Command hit them. The top 10 Retribution Paladins do 98–123% of their sim (115–135% before Power Overwhelming's haste) | As for Bandalar |
| Kathris, Elder Minderel, Onyxia | The boss swings at the tanks only 20–45% of the kill | The tank sim's damage taken compares per second it swung |
| Time-Lost Battalion, the councils | Each tank holds a different boss | The tank sim uses the boss you tanked |
| Torment of the Sayaad | They charm raid members. Warcraft Logs counts the damage on those, up to 9% of a player's, but it's in no damage event | A row of its own in "What the top 10 do differently". It stays in the DPS the sims are compared with: the player spent the time on it, and leaving it out took Retribution from 93 to 87% |
| Tracker Stillwind, Elder Tangleclaw | Swing about once a second | From the log, as for every boss |

### Boss phases

Some bosses take more damage for a while, or none. The log shows it as a buff on the boss itself (`BOSS_PHASES` in `server/game.ts`,
read by `server/analysis/phases.ts`), and the damage was measured from players' normal hits:

| Boss | Buff | Damage taken |
|---|---|---|
| Nythus | Unstable Dream (1270643), 30 s | +15% (measured 1.148), and the raid is 20% faster |
| | Dreamless Waking (1270648), the 10 s after | double (2.004) |
| Gharalis | While Kathris is out | None: hits on him do 1 damage |
| | Unstable Possession (1287664), from her leaving to the kill | +20% (1.194) |
| Sonya | Avatar of Vengeance (1292836), about a minute | None: hits on her do 1 damage |

Unstable Dream's speed has no buff in the log. It was found in the players' own times (December 2026): melee swings and Auto Shots come 1.20 times as fast
in it, and so does every cast measured, from Scorch to Chain Heal, with the spells' global cooldown (1.45 to 1.20 s). A warrior's stays at 1.5 s.
In Dreamless Waking all of it is back to usual. In the sim it is attack and cast speed on each player (`raid_speed` in `damage-windows.patch`). A hunter's pet speeds
up with its owner there and in the logs; a warlock's Infernal doesn't in either.

No event marks the start of Gharalis' immune phase, so it runs from the player's last real hit on him to Unstable Possession. Kathris is a second
boss for that time only (`phaseTurns` in `severalBosses.ts`), from the player's first hit on her: only one of the two can be damaged at a time, so the sim switches to her, with her own
armor and debuffs, and nobody has damage on adds there. Warcraft Logs types her as an NPC in nearly all logs before 28 December 2026 and as a Boss in newer ones; `BOSS_NPCS` in
`server/wcl/forever.ts` makes her a boss in both. An add not hit for 20 s and then hit again is two visits. With the phases in, the top 10 went from 73 to 95% of their sims there for Fury, from 81 to 97% for Shadow. With Kathris as a boss (ten kills a spec, all logs alike) the middle half
of the top players narrowed: Fire from 93–111 to 103–113%, Fury from 82–103 to 90–97%, Shadow from 88–103 to 99–102%, Affliction from 90–104 to 97–106%. On Nythus Fury went from 119 to 110% with the damage, and to 97% with the speed and the boss's real armor.

**Breaks.** Some bosses stop the whole raid with nothing in the log to say so, only everyone's idle time (`BOSS_BREAKS` in `server/game.ts`). Measured on the top
players' kills of December 2026: on Sonya they were idle under 20% of the time before 75, 50 and 25% health and 45 to 95% of it for about 24 s from there; on Del'lynar from
0:45 and 1:45 for about 20 s, and for the last 6 to 14 s of nearly every kill (her Time Stop). How long each player stands still differs, so a sim sits out (as `loggedFears`)
only the player's own idle time in a break, as far as at least half of the others were idle there too (`bossBreaks`). Someone who keeps casting loses nothing in their sim. Pets
stop too (in the logs a third to none of their usual hits land then), so in the sim the hold is a stun on them as well (`holdsAll`). This needs no extra request. The top 10's fit went from 78 to 91% on Sonya
(Enhancement; Subtlety from 76 to 100%), and on Del'lynar from 76 to 83% for Marksmanship, 72 to 86% for Demonology and 84 to 89% for Affliction. Marksmanship's rest is Auto Shots lost to moving: 78% of the sim's, as on Council and Umbrinoth (81%).

Khalith is fought together with Broodweaver Arrax. A second boss a player hits at the same time counts as an add
(`severalBosses.ts`); Fury's top 10 went from 121 to 105% of their sims, and to 102% with each boss's own armor and debuffs.

**Several bosses.** The sim's boss stands for the one the player did the most damage to of those they were hitting at the moment, "Boss 2" for the next. The debuff table has all
bosses together, so on the encounters with more than one Boss (Council of Thorns, Time-Lost Battalion, Khalith, Bandalar with the Council's elders, Sylvestris and
Stormwraith, the Sayaad) one more request, the sims' debuffs applied and removed (13 to 170 events a kill), says which boss had them. The first boss gets the bands of the one it stands for. A second boss gets the
debuffs that were on it for 40% of that time or more, and the armor from the player's own hits on it, which has the Sunders taken off already. On the Council that ranged from 976 to 3731 between
kills. Curse of the Elements was on nearly every second boss.

### Adds

Warcraft Logs ranks damage on adds, so a sim with the boss alone put AoE players far over it (Kimjong Jonas, Frost, on
Bandalar: 116% of a one-target sim). `server/analysis/adds.ts` reads the adds from the player's own damage events:
each add they hit (by its instance in the log) is up from their first hit on it to a second after their last, or to
its death if that came sooner. Until v0.9.30 it stayed until it died, also when the player had turned away and the raid finished it: on Onyxia Balance's top 10 went from
79 to 82% of their sims with the change, and the other bosses moved 2 points at most. The deaths come with the
player's summary events request (`type="death"`, everyone's: `target.disposition` is missing for some bosses, Nythus among them), so it costs no extra request. An add
without a death whose last hit came in the last 3 s stays to the end. Under 3% of the
player's damage on adds makes no add fight; at most 40 adds go in, the most hit first. Each sim (yours, each top
player's, the what-ifs) gets its own player's adds.

On the Council of Thorns the log's numbers aren't enough to tell the Treants apart (`server/analysis/enemies.ts`). Two that are alive can have the same number: one tick then
hits "Treant 2" twice, yards apart. And one that dies stands up again under its number 1 to 6 seconds later. The first is known from such a tick and followed by health, the second
from the death event; a jump back to full health alone is a heal. Counted that way the top 10's kills had 35, 36, 42, 48 or 54 Treants, waves of six, and
the sims have as many up at once as the logs show being hit. Before, up to half of them were missing. Retribution's top 10 went from 156 to 97 % of their sims there with this,
Consecration's bonus and the old Dragonbreath Chili left out, Enhancement's from 125 to 94 %.

Elder Minderel's Huntresses (Aelandra, Sylandris and the Blackthorne Huntress) fight on mounts, and since WoWSims 1.0.145
a mounted target takes double from an Arms warrior's Spearing Strike: `MOUNTED_ADDS` in `server/sim/request.ts` marks
them by NPC ID (names are in the log's language), the Blackthorne Huntress by name. Add armor goes by NPC ID too (`addArmor` in `server/game.ts`): 3566,
and 3022 for the casters among them.

The WoWSims APLs that count targets (Frost mage, warriors, hunters, Elemental and Enhancement, Balance, Destruction
and Demonology) switch to their AoE group at three targets, the boss included; on Bandalar Kimjong's sim casts about
eight Blizzards and puts 40% of its damage on the Treants, and his execution reads 95% instead of 116%. The rest
(Arcane mages, rogues, Feral, Retribution) stay on the boss, and only what hits several targets by
itself (Consecration, Seal of Command, Whirlwind's extra targets) reaches the adds. Shadow (since WoWSims 1.0.131) and
SM/Ruin only put their DoTs on them (`rotationAdds` says 'dots'). The note under the findings says
which a player got.

Warlocks follow the log (`warlockAdds` in `specs/warlock.ts`). Every Affliction warlock on the Bandalar kills
Hellfired the Treants (2-7 casts) and kept their DoTs on the boss. WoWSims' Affliction rotation instead curses and DoTs
every target, which cost its sim 25% (805 to 612 DPS). So Affliction with Wrack keeps its DoTs and curse on the boss,
and a warlock who cast Hellfire gets the Destruction rotation's own: step within 5 yards and channel it while three
targets are there, ahead of the DoTs, cutting a Wrack channel short. Dotty Mcnutty's sim went from 805 to 925 DPS with
4.4 Hellfires, 67% of its damage on the boss as in his log (68%); placed at the filler instead, a running Wrack held
it to half the log's Hellfires, and SM/Ruin, which DoTs every target, never got to it. A warlock who never cast
Hellfire gets none, in the Destruction and Demonology rotations too, and doesn't step in for it.

On Old Gloomlurker the top 10 do keep Corruption and Bane of Agony on Foglurkers, for a quarter of their damage. So the sim puts each of the two on as many adds as the player's
own ticks on adds say they kept it on, on average while adds were up (`addTicks`, after the boss's DoTs). Their fit went from 120 to 114%. Most
of the rest is Potion of Elemental Purging, drunk before the pull and missing from most logs (see above): 109% when everyone whose ticks show it has it. Then there are Bane of Doom and sapper charges, which
the sims don't use.

Arcane mages who cast Arcane Explosion get it in the sim at three or more targets (`mageAoe` in `specs/mage.ts`). The top 10 on
Bandalar cast it all the time a wave was up and never otherwise, for half their damage: 160% of their sims before, 111% after,
with 62 simmed casts against 61 for rank 1 and 36 against 34 for rank 2. It goes first in the rotation, above the Fire fill's Pyroblast and Fire
Blast. Their Flamestrikes (one a wave at most) are left out. The sim still runs short of mana: 600 more MP5 adds 8–9%.

Fire mages follow the log too (the same `mageAoe`): WoWSims' Fire rotations have no AoE, while the top 10 on
Bandalar did 37% of their damage to the Treants, so they stood at 138% of their sims. In most waves they cast one Flamestrike,
then Blast Wave, then Arcane Explosion until the adds were dead. Now the sim does that with those of the three spells the
player cast, while three or more targets are up, stepping within 5 yards for the last two. The top 10 stand at 109% of their
sims, as far apart as before (92–119% of their median); they cast 13 Arcane Explosions, 3.0 Flamestrikes and 1.8 Blast Waves a kill, their
sims 17, 2.0 and 1.7.

The page compares damage on adds as share and DPS (Rotation tab, "Damage on adds"), adds the abilities that did a
tenth of someone's damage on adds to Casts per minute, and `addFindings` (`findings.ts`) names the group's spells on
the adds against yours when you did at least 3% of your DPS less on them. Spawns are your own first hits, so the sim
fights the adds you engaged, not the ones you ignored: not hitting adds at all shows in the finding, not in Execution.

- **Bosses:** `npx tsx --env-file=.env scripts/dev/raid-encounters.ts` shows the encounter IDs per zone and which
  ones `server/game.ts` lacks. Add each boss under its ID with `mobType`. The sim's bonuses against a creature type
  (Spearing Strike against Giant and Dragonkin, Mark of the Champion) only work when the type is set; without an
  entry the boss is simmed as level 63 with 3731 armor and unknown type. Check the armor too: every damage event in a log
  carries the target's `armor` at that moment, so the first hits before a debuff show it. Six bosses have 3022
  ([sim-accuracy.md](sim-accuracy.md#armor)). The logs and the game's client tables give
  no creature type, and Wowhead's NPC pages draw it with JavaScript; its tooltip JSON has it:
  `https://nether.wowhead.com/forever/tooltip/npc/<NPC ID>` ("Humanoid (Elite)"). The boss NPC IDs are the `guid` of
  the report's enemies of type Boss. Every Hyjal and Barrow Deeps boss is in `server/game.ts` this way (12 December
  2026, the rest from WoWSims' [issue 1722](https://github.com/wowsims/forever/issues/1722)); a boss of mixed types
  (Time-Lost Battalion, Sylvestris and Stormwraith) stays without one. The same issue has each boss's creature family
  (`creatureFamily`), counted from items that hit only some families harder: Prism of Duality does three times its damage
  to Elves, Secare'alas' proc to Winged, Rotcleaver to Plants. The adds in a sim get the boss's type but not its family.
- **Rankings:** `auto` takes the top 10 when a boss has rankings, else other logs of it, else your own sim. A
  failed lookup (a rate limit) says so in the note instead of "no rankings yet".
- **Parses:** a fresh kill is listed in a character's rankings before Warcraft Logs works out its percentile: 0 %
  out of 0 parses. `isPending` (`server/analysis/characters.ts`) treats that as no parse yet, so it isn't shown as
  a 0 parse. The raid and whole-raid pages work without parses: a rate limit leaves them out with a note
  (`optionalParses`, `raidPercentiles`).

## Known gaps

- A boss nobody has killed yet has no rankings, so `auto` lands on `reference` or `baseline` for it.
- Time-Lost Battalion and Sylvestris and Stormwraith have no creature type or family, and the Wild King, whose family
  changes with his form, has no family (see
  [The raids](#the-raids)).
- Hunters do 79–89 % of their sim: the turret loses no Auto Shots to moving.
- WoWSims' mages regain much less mana while casting than the log shows, so a mage's sim can run dry first.
- In the luck, a DoT's application misses count against its casts on the boss and are valued at one global cooldown
  (the recast), not by what the sim lost; the knock-on sim measures that when the gap is large enough.
- A warlock who never sacrificed a demon all night has no kill to compare the DoT ticks with, so the sacrifice is
  assumed (see the warlock entry above). DoTs on several bosses (the Bandalar council) put Affliction far over its
  one-target sim, for the top 10 too.
- The Battle Chicken trinket hits the boss for 0 in the log, but the sim gives it about 27 DPS. That
  is a difference between the sim and the game, not in Parse Mirror.
- **Destruction's fire spells hit about 1.2 times harder in the game than in the sim.** Non-crit Incinerate and
  Conflagrate hits on raid kills were 1.18-1.26 times the sim's for the same warlock, while Shadowburn matched for
  one of the two warlocks checked. What the sim gets was checked and matches the log: talents (Fire and Brimstone
  3/3, Shadow and Flame 5/5), the sacrificed demon (Touch of Fire, now +15 % fire), Flame and Shadow uptimes,
  Curse of the Elements, no partial resists, spell power including fire spell damage on gear, and mana. So it's in
  how the sim models Destruction (Fire and Brimstone's first effect is a dummy the sim leaves out). Against the top
  10 it cancels out; a Destruction warlock's Execution against their own sim reads high.
- **Race** isn't in Forever logs. It's found from a racial that's cast (Blood Fury, Berserking,
  Elune's Light, Skyborne racials), or Undead's Touch of the Grave damage. Otherwise the player is looked up in
  Blizzard's official armory (`worldofwarcraft.blizzard.com/<locale>/forever/<region>/armory/character/<first-last name>`,
  `server/armory/race.ts`): the page has the character as JSON (`characterProfileInitialState`) with class and race.
  Only the report's region is asked (from Warcraft Logs v2, `reportRegion`), since the same name can be another
  character in another region, and the class must match. Answers are cached in `.cache/armory` (a week, 6 hours for one
  that doesn't exist). If the player isn't found, the race is guessed from the spec, and the page says "(guess)". The armory
  shows the race now, not on the log's day. Humans' +1 % crit is passive and can't be seen in the log.
- The `debuff-uptime-windows` patch isn't ported to Forever's buff system. The sims split their iterations over the
  debuffs that were up instead (`sim/debuffSplit.ts`), tank sims too.
- **Auras that share a slot** in WoW Forever don't overwrite each other and can all be up, but only the strongest
  works; the sim puts them in one category. Faerie Fire and Curse of Recklessness (`MinorArmorReduction`),
  Demoralizing Shout, Demoralizing Roar, Vindication, Hex of Weakness and Demoralizing Screech (`Demoralizing`; a
  Retribution paladin's own Vindication is `selfProvided`, as the sim's paladin applies it), and Leader of the Pack and Moonkin Aura
  (`RaidCrit`) are each one row on the raid, guild and tank pages, with the time any of them was up. The sim gets the
  one up longest, for the time any of them was up (`analysis/auraSlots.ts`, `slotAuras` in
  `sim/environment.ts`).
- **Personal debuffs:** Improved Shadow Bolt, Shadow Weaving, Improved Scorch and Winter's Chill raise only their own
  caster's damage in WoW Forever, so the raid page doesn't list them.
