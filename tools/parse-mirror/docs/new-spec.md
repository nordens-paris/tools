# How to add a new spec

A spec is one file in `server/specs/` that describes what to measure in the log and how
the WoWSims player is built. The rest of the tool (analysis, findings, sims, UI) is shared.

## 1. Find a good log

Pick a kill with a player of the spec, preferably from the guild, and run:

```bash
npx tsx --env-file=.env scripts/log-probe.ts <report> <fight> <source>
```

It shows the player's icon (e.g. `Mage-Arcane`), pets, damage per ability, casts with spell ID and
`begincast` counts (cast time or instant/channel), every buff with uptime, combatant stats and
the talent split.

## 2. Find WoWSims' part

In the sim's folder (`WoW Forever Wowsims/forever-<version>`, see [forever.md](forever.md)):

- `ui/specs/<class>/<spec>/apls/*.apl.json`: the rotation. Add a `copy(...)` line in
  `scripts/extract-wowsims-data.mjs`, so it ends up in `data/wowsims/`. If the spec has no `apls/` folder
  (Enhancement), the rotation is in `builds/*.build.json` under `player.rotation`: use `aplFromBuild(...)`.
  If it's written in SIML (`*.apl.siml`, Retribution), the built CLI translates it: use `aplFromSiml(...)`.
  Also check the spec's `spec.ts` for `simpleRotation`: the sim's UI can pick an APL and set variables there, and
  that has to be done in the spec module here.
- `ui/specs/<class>/<spec>/presets.ts`: default talents, consumables and options.
- `proto/<class>.proto` and `proto/api.proto` (`oneof spec`): the name of the spec field
  (e.g. `mage`, `dpsPriest`) and its options.

## 3. Write the spec file

Copy the spec that's most alike (`priest-shadow.ts` or `warlock.ts` for casters, `warrior-fury.ts` for
melee), and add it in `server/specs/index.ts` and `SUPPORTED` in `web/src/brand.ts`. Another spec
of the same class can build on an existing one (`warrior-fury.ts` and `warrior-arms.ts` share
`warrior.ts` and only hold what differs). `scripts/top-probe.ts <encounterId> <class id> <spec id>` shows what
the top players of a spec do (weapons, talent split, casts per minute) before a spec file exists.

| Field | Meaning |
|---|---|
| `specName` | As in Warcraft Logs' icon (`BeastMastery`); the page shows it with spaces |
| `wcl.classId` / `wcl.specId` | Warcraft Logs' IDs for rankings (Druid 2, Hunter 3, Mage 4, Paladin 6, Priest 7, Rogue 8, Shaman 9, Warlock 10, Warrior 11; spec 1–3 in tree order, Druid: Balance 1, Feral 2, Guardian 3, Restoration 4) |
| `caster` | Cast time counts as active time; gaps between casts matter; spell hit and partial resists |
| `trackedCasts` | Abilities whose casts per minute are compared (`higherIsBetter`: `true`, `false` or `null`) |
| `efficiency` | Core abilities with a cooldown: casts vs the most possible (`delaySec` if the damage lands later, like Curse of Doom) |
| `hit` | Combatant stat (`hitSpell`, `hitMelee` or `hitRanged`), rating per 1 %, cap against a raid boss, talents that give hit; `whiteCapPct` for dual wield (27 %), so hit over 8 % isn't called waste |
| `expertise` | Melee: talents that give expertise (per point). Rating and racial weapon skill (Human swords/maces, Orc axes) are added on their own |
| `gcdAbilities` / `channels` | Instants on the GCD and channels (length in seconds) for active time |
| `tickedChannels` | Channels that log one cast per tick and nothing for the channel itself (Forever's Arcane Missiles), with the most ticks per channel; each run of ticks counts as one cast |
| `cooldowns` / `finishers` | Cooldowns whose timing is compared; finishers (Shadowburn) aren't judged on timing |
| `castLabels` | Nicer names ("Restore Mana" → "Super Mana Potion") |
| `petUptime` | Measure how long the pet attacked (one more call per player); WoWSims takes it as pet uptime (hunters) |
| `castIds` | Abilities whose name covers more than the cast itself (Stormstrike logs a cast per weapon, Seal of Command per proc): only that spell ID counts |
| `outcomeAliases` | Names in the log's damage that should be read as the sim's in luck (Seal of the Martyr → Seal of Blood, Windfury Attack → Windfury Weapon) |
| `chanceProcs` | Procs whose number is luck, from `server/specs/chanceProcs.ts`: how each shows in the log, what rolls for it and what one is worth. Check a new one on logs first: got ÷ expected about 1 for players not picked for their DPS |
| `procSpells` | Spells only cast on a proc (Pyroblast on Heating Up), so casting them less isn't called a mistake |
| `uptimes` / `debuffUptimes` | Buffs on the player and own debuffs on the boss whose uptime is compared |
| `selfDebuffs` | Auras the log has as debuffs on the player but that act as buffs (Forever logs Death Wish that way); they're read along with the buffs |
| `talentPresets` | WoWSims talents for when the log has no talents for the player (picked by the closest tree split) |
| `sim.specField` / `sim.specOptions` | The WoWSims spec field and its options (armor, pet etc.) |
| `sim.aplFile` | The rotation in `data/wowsims/` (can depend on what the player cast) |
| `sim.whatIfs` | Optional what-ifs on your own setup (a hunter's full melee weave, a warlock's missing Demonic Sacrifice) |
| `fightExtras` | Optional: more of the fight summary from the log, read after the rest (a warlock's Demonic Sacrifice) |
| `sim.timedCooldowns` | Cooldowns the sim should use when the player did (`keepCondition` keeps the APL's own checks; `pet` is a pet that shows it was used before the pull, so it's used at 0 s; `prepullAura` is an aura that shows the same; `stanceSwap` lets the sim swap stance for the cast; `castSec` is its cast time, as the log has the end of it; `prepullSec` is how long before the pull a use at 0 s goes; `onlyIfUsed` keeps one you didn't use out of the cooldown what-if). WoWSims uses cooldowns without an APL action at the pull, so anything with a cooldown the players use differently belongs here. A cooldown here that the player never cast isn't used by the sim |
| `sim.unmodeledDamage` | Damage the sim can't do, by the ability's or summon's name; subtracted in execution. No spec needs it now. If it's something a player should use, measure it from the logs instead, as `analysis/infernal.ts` does |
| `sim.onlyIfCast` | Rotation spells the sim only casts if the player cast them (Immolate, Siphon Life); otherwise the APL's actions for them are turned off. With `onSelf` only if the player cast it on themselves (a cat's Innervate) |
| `sim.targetDummies` | Number of target dummies in the raid, from the log: someone to cast on when the player cast something on someone else (a Balance druid's Innervate). They go in the player's party after the player, so the first is raid slot 1 |
| `sim.aplVariables` | APL variables set from the simmed gear (Arms: dual-wield or two-hand branch; follows gear swaps in what-ifs) or what the player did: casts, pets, own auras and buffs (Balance: "Use Faerie Fire") |
| `sim.aplGroupsByCast` | APL groups switched on when the player cast a spell often enough for it to be part of their rotation (`castOften`), and off when they didn't (a warrior's Overpower, Rend and Hamstring); with `once`, any cast is enough |
| `sim.aplEdit` / `sim.aplRewrite` | Code that changes the rotation when the fields above can't: the priority list, or the whole APL with its groups and variables (`warlockAdds`) |
| `sim.aplGroupCasts` | APL groups whose actions are switched to one cast from what the player did (Retribution: aura and the seal judged for the raid); `null` empties the group |
| `sim.excludeBuffs` | Buffs the sim's rotation always gives the player itself (an Elemental's totems); taken out of the raid environment, whoever gave them, because WoWSims would stack them |
| `sim.selfProvidedIfCast` | Buffs taken out of the raid environment when the player cast the spell that gives them, on anyone (buff name → cast name): Innervate (the druid's own, or Dreamstate's share of one given away), an Elemental's Mana Tide (cast as Mana Tide Totem) |
| `sim.selfProvided` | Buffs and boss debuffs that the class's own code or rotation in WoWSims gives the player (Trueshot Aura from talents, Judgement of the Crusader from the rotation). If the player gave them themselves in the log, they're taken out of the raid environment so they don't count twice. Check WoWSims' `sim/<class>/` for whether the class sets the aura itself before writing it here |
| `sim.knockOn` | What crits pass on, for the luck panel's text |
| `sim.notes` | Assumptions shown under "How the sim was set up" |

## 4. Check against the top 10

```bash
npx tsx --env-file=.env scripts/validate-spec.ts <spec-key> <encounterId...> --n=10
npx tsx --env-file=.env scripts/full-run.ts <report> <fight> <source>
npx tsx --env-file=.env scripts/exec-breakdown.ts <report> <fight> <source> 1000
```

`validate-spec` is the sign-off: the top players should land around 90–105 % of their sim after luck,
with a small spread, and the list of abilities, gear and enchants the sim doesn't see should be empty
or explained. `full-run` shows findings, what-ifs and execution for the top 10. `exec-breakdown` shows per ability where
real and simmed DPS part (casts per minute, hit size, crit, miss) and which auras have
different uptime. The goal is that the top 10 with luck removed land within about ±5 % of each other.
Typical causes of large swings:

- A buff or debuff the sim doesn't get (check "Raid buffs detected" in the sim notes and
  `scripts/totem-check.ts` for totems).
- A self-buff that isn't logged (armor, form) and has to be assumed in `specOptions`.
- A cooldown the APL uses differently than the players (use `timedCooldowns`).
- Damage the sim doesn't do (`unmodeledDamage`).

Finally run `npm run typecheck`, open the fight in the browser and check every tab.

## Healer specs

Healers aren't simmed, so a healer spec is only an entry in `server/specs/healers.ts`: the icon
(`Priest-Holy`), Warcraft Logs' class and spec id for rankings, the heals only that spec casts
(`signature`, which decides the spec for a plain class icon like "Priest"), and the buffs/HoTs it keeps
on others (`upkeep`). Check with `scripts/healer-check.ts` on a kill, and with `scripts/healer-peers.ts`
that peers exist.

## Tank specs

A tank spec is an entry in `server/specs/tanks.ts`: the icons, Warcraft Logs class and spec id,
the tank aura (stance/form/Righteous Fury) with threat multiplier, talent multipliers, the spells' threat
(`mult`, `flat`) with the WoWSims source file and the text `scripts/check-threat.ts` looks for, plus
mitigation buffs, debuffs on the boss, cooldowns, threat drops, taunts and the abilities on and off the
global cooldown (`gcd`, `offGcd`, for the opener). The tank sim gets an entry in
`server/specs/tank-sim.ts` (the DPS format: `sim.specField`, options, APL file and talent preset from
WoWSims' `ui/specs/<class>/<spec>/`); the APL is copied with `scripts/extract-wowsims-data.mjs`. Check
with `scripts/tank-check.ts`, `scripts/tank-analyze.ts` and `scripts/tank-sim.ts`.
