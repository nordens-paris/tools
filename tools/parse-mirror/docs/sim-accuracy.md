# How well does the sim fit?

The tool stands or falls with WoWSims being able to compute a setup as well as a good player
plays it. Here is what has been checked, what has been fixed, and what are still known gaps.

Most measurements on this page were made on TBC Anniversary (October 2026). The methods are kept for
WoW Forever; the numbers are replaced as they're measured on Forever raid kills (the first are below). What's
particular to Forever is in [forever.md](forever.md).

## First WoW Forever measurements (December 2026)

The scale `k` is the median, over a boss's top 10, of real DPS ÷ the sim of their own setup (100 = the sim
hits them exactly). Swept on two or three bosses per spec in the first days of Hyjal Summit and Barrow Deeps,
1,000 iterations:

| Spec | k | Bosses |
|---|---|---|
| Fury Warrior | 78–90 (127 on Bandalar) | Ancient of Decay, Gharalis, Bandalar |
| Arms Warrior | 94–98 | Old Gloomlurker, Sylvestris and Stormwraith |
| Rogue | 91–104 (115 Subtlety on Priestess of the Eclipse) | Gharalis, Kathris, Khalith, Time-Lost Battalion, Elder Tangleclaw |
| Feral Druid | 92–94 | Ancient of Decay, Amethrax |
| Enhancement Shaman | 100–103 | Chillhowl, Elder Minderel |
| Retribution Paladin | 105–124 | Tracker Stillwind, Well of Sorrow |
| Hunter (turret) | 79–101 (128 on Bandalar) | Ancient of Decay, Gharalis, Tracker Stillwind, The Wild King, Nythus |
| Affliction Warlock | 81–91 (113 on Elder Tangleclaw) | Ancient of Decay, Gharalis, The Wild King |
| Demonology Warlock | 93 (166 on Bandalar) | Chillhowl, Bandalar |
| Destruction Warlock | 82–99 | Gharalis, Old Gloomlurker, Well of Sorrow |
| Shadow Priest | 92–94 | Gharalis, Amethrax |
| Elemental Shaman | 78–95 | Priestess of the Eclipse, Council of Thorns |
| Balance Druid | 100–124 | Kathris, Onyxia |
| Fire Mage | 95–100 | Council of Thorns, Time-Lost Battalion |
| Frost Mage | 83 | Khalith |
| Arcane Mage | 117–190 | Sylvestris and Stormwraith, Onyxia |

Bosses with adds (Bandalar's Treants, Well of Sorrow's Corrupted Tears, Elder Tangleclaw, Onyxia's whelps) put
cleave and AoE specs over a one-target sim. The numbers above are from before the sims got the adds (v0.9.4): now
each sim fights the adds its player hit, so those specs come down (Kimjong Jonas, Frost, on Bandalar: 116% → 95%);
see [forever.md](forever.md#adds). Arcane
regains much less mana in WoWSims than the log shows and runs dry in the sim; hunters lose Auto Shots to moving
that the turret sim doesn't. See [forever.md](forever.md#known-gaps).

## Execution spread

"Execution with luck removed" is real DPS (luck subtracted) divided by the sim of the player's own
setup, scaled so the group's median is 100 %. If the sim explains the top 10 well, they sit close together.
Measured October 2026:

| Spec | Kill | Spread in the top 10 |
|---|---|---|
| Shadow Priest | Rage Winterchill | 97–103 % |
| Destruction Warlock | Kaz'rogal | 92–104 % |
| Arcane Mage | Rage Winterchill | 94–107 % |
| Fury Warrior | Rage Winterchill | 92–104 % |

With `scripts/validate-spec.ts` (8 top players per boss, execution after luck, not scaled to
the median; median and the middle half), October 2026:

| Spec | Kills | Median | Middle half |
|---|---|---|---|
| Fury Warrior | Kaz'rogal, Archimonde | 99.4 % | 97–103 % |
| Arms Warrior | Kaz'rogal, Archimonde | 101.0 % | 98–105 % |
| Destruction Warlock | Kaz'rogal | 98.5 % | 98–100 % |
| Affliction Warlock | Kaz'rogal, Archimonde | 97.8 % | 96–100 % |
| Arcane Mage | Kaz'rogal | 101.4 % | 101–102 % |
| Shadow Priest | Kaz'rogal | 101.1 % | 101–102 % |
| Elemental Shaman | Kaz'rogal, Archimonde | 101.6 % | 95–106 % |
| Balance Druid | Kaz'rogal, Archimonde | 94.8 % | 93–98 % |
| Combat Rogue | Kaz'rogal, Archimonde | 104.7 % | 100–105 % |
| Feral Druid | Kaz'rogal, Archimonde | 91.2 % | 90–94 % |
| Retribution Paladin | Kaz'rogal, Archimonde | 106.4 % | 103–110 % |
| Enhancement Shaman | Kaz'rogal, Archimonde | 107.5 % | 105–109 % |
| Beast Mastery Hunter | Kaz'rogal, Archimonde | 95.7 % | 93–100 % |
| Survival Hunter | Kaz'rogal, Archimonde | 87.0 % | 86–89 % |
| Marksmanship Hunter | Kaz'rogal, Archimonde | 83.2 % | 73–85 % |

Warriors were 5–6 % over 100 %, until the Windfury Totem fix below. `validate-spec` only subtracts
the direct luck (not trinket procs), so proc-heavy melee specs sit slightly high.
Retribution and Enhancement sit 6–8 % over. The boss's armor and armor debuffs fit (see "Armor"
below), and a white swing before armor is the same in the log and the sim (attack power, weapon damage and
talents). Top paladins crit 52.3 % with white swings against the sim's 44.3 % (1,108 swings on four
Hyjal bosses, `scripts/swing-table.ts`), but that's selection as for warlocks (see "Crit"
below): over all 276 kills from 24 Retribution paladins further down the rankings the difference is
+1.0 ± 0.3 points, and the ranked top kills are lucky; the luck analysis subtracts that. What's
left for **Retribution** after luck is mostly that top paladins twist more often than WoWSims' APL
(11–14 seal swaps a minute against 9–10). For **Enhancement** the outcomes of
the white swings are exactly as in the sim; the difference is about 4 % more attack power in the log when
cooldowns are down, not explained yet. The difference is the same for everyone of the spec, so it disappears
in the comparison with the top 10. The hunters dropped 1–4 points with the 100 ms reaction time (see "Reaction time"
below): the hunter APL gives about 2 % more DPS with the reaction time it's written for. Marksmanship is rare and weak in Anniversary: its "top 10" are ordinary players
(2.1–3.6k DPS against 4.3–5k for Beast Mastery), who don't reach a perfect sim. The Survival sim melee-weaves
more than the real ones (Raptor Strike 8.4 against 5.8 a minute), so it sits a bit above them.
Elementals spread more, mostly on luck (Lightning Bolt crits up to 76 % on a short kill) and
Fire Elemental (see below). Balance druids' Starfire and Moonfire hit 7–9 % harder in the log
than in WoWSims for everyone (not explained yet; Curse of the Elements on arcane and Moonfury are included),
but they cast fewer Starfires than the sim, so they end up slightly under 100 %.

What was left was mostly things the sim couldn't do: warriors standing in boss AoE for rage (two top
Rage Winterchill warriors took 26–35k Death & Decay damage, about 250 rage/min; the sims replay it now,
see Hits taken under the DPS gap), and players who beat WoWSims' default rotation (bigger Executes
after pooling rage).

## Crit: no adjustment needed

Ranked parses crit far more than the sim predicts (about +12 points for warlocks and +7 for
warriors, even at rank 200). That's selection: rankings show each player's *best* kill out of
many, and even rank 200 is the top 1 % of ~28,000 parses. Looking at **all** kills from 24 warlocks
(`scripts/crit-unbiased.ts`, 267 kills):

| Kills | Crit difference against the sim (points) |
|---|---|
| Percentile 25–50 | −1.7 ± 1.1 |
| Percentile 50–75 | +0.2 ± 0.7 |
| Percentile 75–90 | +3.8 ± 0.8 |
| Percentile 90–100 | +6.1 ± 1.5 |
| Each player's best kill per boss | +6.6 ± 1.7 |
| All their other kills | +1.0 ± 0.5 |

Fury warriors over 261 kills: −1.0 point overall. Retribution paladins over 276 kills: +1.0 ± 0.3
points overall (+4.1 for percentile 90–100, +8 for ranked top kills). Ordinary kills crit as predicted; good
parses are lucky. The sim's crit also matches the paper value the log's own combatant stats
give. So the sim runs without a crit adjustment, and the top players' extra crit shows as luck.
Arcane mages have the same, just bigger, because a short kill has fewer Arcane Blasts.

## Luck (`server/sim/luck.ts`, `server/sim/procs.ts`, `server/sim/chanceProcs.ts`)

Luck is computed in three parts:

1. **Direct:** the player's crits, miss/dodge/parry and (for spells) partial resists per ability against
   what the sim expects for exactly that setup, converted to DPS and a z-score. Only hits on the boss
   count (from damage events), as in execution: adds have a lower level and roll differently. In WoW Forever
   DoT ticks crit, in the game and in the sim, so tick crits count as well (at the difference between a crit and
   a normal tick), and a DoT's application misses count against its casts on the boss (valued at one global
   cooldown of the player's DPS, the recast). Before, only direct hits counted: an Affliction warlock's handful
   of Shadow Bolts set the crit and hit for the knock-on sim of all their DoTs (one kill read −118 DPS of luck from
   six Shadow Bolts without a crit; with the ticks it's +12).
2. **Knock-on effects:** the sim is run again with crit and hit set so it rolls as the player did.
   That counts what the rolls pass on: rage and Flurry for warriors, own Improved Shadow
   Bolt procs for warlocks. Small in practice.
3. **Procs:** trinkets, enchants and set bonuses that were up more or less than expected
   are simmed with that difference in uptime. Item procs from the WoWSims database, enchant and set procs by
   hand. Mongoose on both weapons is skipped, because the log merges the two buffs. Procs that come one by one are counted instead, see below.

**Spells cast on a proc** (`procSpells` in the specs, `server/analysis/procSpells.ts`). A Fire Mage casts Pyroblast on Heating Up and an Affliction Warlock Shadow Bolt on Shadow
Trance, so the number of casts follows the procs. What's expected is what the sim gives for as many ticks or hits as the player had: casting less of what feeds the proc isn't bad luck.

- *Shadow Trance* rolls on every tick of Corruption, Wrack, Drain Life and Drain Soul (4.7% of 1,039 ticks in ten logs, 4% by the talent). The difference from the expected number, as a share of
  the sim's own procs, times what the sim loses without Nightfall, is DPS from procs. Under one proc of difference isn't simmed. A proc is worth about 2 to 5 DPS on Gharalis.
- *Heating Up* comes from crits, and from every Fire Blast. The knock-on sims, with the player's crit, already have those Pyroblasts, so the panel shows only the numbers.

**Procs counted one by one** (`chanceProcs` in the specs, listed in `server/specs/chanceProcs.ts`). How many came against how many the sim gives for the same hits or casts, so
fewer swings isn't bad luck but fewer procs per swing is. Until v0.9.38 these were in Play. Checked on 634 players' kills over 20 specs (64 of them not picked for
their DPS, the rest top 10s). If the sim's rate is right and the rest is chance, got ÷ expected is about 1 for the unpicked, and the spread is what chance gives (χ² per player about 1):

| Proc | Rolls on | Got ÷ expected: unpicked / top 10s | χ² (top 10s) | Worth |
|---|---|---|---|---|
| Windfury Totem (all melee) | main-hand swings, main-hand specials | 1.01 / 1.05 | 1.0 | its hits × what the sim without the totem loses beyond them (1 to 2.5) |
| Windfury Weapon (Enhancement) | swings, Stormstrike; two hits a proc | 0.86 / 1.12 | 0.8 | its hits |
| Maelstrom Weapon stacks (Enhancement) | white hits, Stormstrike | 0.94 / 1.05 | 0.7 | sim without the talent, per stack |
| Seal of Command (Retribution) | white hits, Windfury Totem | 0.91 / 1.02 | 1.0 | its hits |
| Instant Poison (Assassination, Combat) | every melee hit | 0.95 / 0.99 | 1.0 | its hits |
| Omen of Clarity (Feral) | white hits and specials | 1.18 / 1.18 | 0.8 | a Shred |
| Quick Shots (Marksmanship, Beast Mastery) | Auto Shots | 1.11 / 1.03 | 0.8 | sim without Deadly Aspects, per proc |
| Expose Prey (Survival) | every attack | 1.07 / 1.16 | 0.9 | sim without the talent, per proc |
| Missile Barrage (Fire, Arcane) | Arcane Blast; half as often Arcane Wrath, Fireball, Frostbolt, Frostfire Bolt | 0.97 / 1.01 | 0.6 | sim with a rank less, per proc (without it the rotation falls apart), one cast of Arcane Missiles at most |
| Clearcasting (mages, shamans) | casts | 1.06 / 1.04 | 0.9 | only counted, no DPS |
| Lightning Bolt and Chain Lightning overloads (Elemental) | casts, by the overloads' own log IDs (408477, 408484) | 1.05, 1.28 / 1.12, 1.04 | 1.2, 1.8 | the sim's overload |
| Weapon and trinket hits (Flame Lash, Lightning Strike, Shadow Bolt, Rotcleaver...) | swings and shots | about 1 | about 1 | their hits |

- Top 10s should sit a few percent over 1, because they're picked for their DPS. That used to count as their play.
- **How sure:** only Windfury Totem has enough unpicked players to test the rate by itself (1.01 ± 0.04, 27 players); most others have one to five, or ± 0.1 to 0.3. Omen of Clarity (1.18 ± 0.08), Lightning Bolt
  overloads and Windfury Weapon (both 1.12 ± 0.04) are further over 1 in the top 10s than the rest, so the sims' rates may be a little low there. That shifts everyone in the group alike and mostly cancels in the comparison.
- **Is it really luck?** If it is, what was left as Play followed it one for one before. For Windfury Totem it did: 1 % more from it than expected gave 1.15 ± 0.18 % more Play (260 players). Fury: 0.96 ± 0.19, and the spread of
  Play in a top 10 went from 5.3 to 4.3 %. Seal of Command gave 0.7 ± 0.3 and Windfury Weapon 1.5 ± 0.5. For the rest the players are too few to tell, and over all specs the spread hardly moved (7.25 to 7.17 %): Play is mostly
  other things. For Marksmanship and Arms it went up a little (6.7 to 7.0 and 6.8 to 7.8 %, within the noise).
- **Clearcasting has no DPS.** It saves mana, which is worth nothing until the player would have run out. At 1,500 iterations the sims without the talent put one at 0 to 0.2 % of the DPS on half of 20 kills and at up to 3.7 % where the sim ran dry without
  any, which isn't what one more or less does. Play in the logs didn't follow it either.
- **Not chance:** more than 4 standard deviations off, or none where more than 3 were due, is a totem out of range, a poison that wasn't on or a proc the log doesn't show. It stays in Play.
- **Clearcasting** isn't counted where area spells are over a fifth of a mage's casts: on the Council those mages had 18 ± 7 % more than the sim gives. Elsewhere
  they fit (0.99 ± 0.06), but their casts still say less about how many rolls there were.
- **Left out on purpose:** Flurry, Ignite, Nature's Grace and other procs from crits (in the knock-on sims); Winter's Chill at 5/5 and Seal of Righteousness (certain); Fingers of Frost (its worth is the Shatter crits, which
  are in the crit luck).
- **Left out because they can't be counted:** rage and energy procs (Unbridled Wrath, Ruthlessness, Relentless Strikes) and extra swings logged as Melee (Weaponmaster, Hack and Slash) aren't told apart in the log; Bloodthrill
  and Touch of the Grave don't match the sim's count; Subtlety's Instant Poison and Quick Strikes didn't fit chance. Those are still in Play.

## Uncertainty (`server/sim/noise.ts`, `shared/dpsGap.ts`)

Every ± in the UI is a 95 % interval (1.96 standard errors). There are three kinds:

- **What-ifs** (the Sim tab): every sim has `randomSeed: 1`, so iteration *i* in two sims starts with
  the same random numbers. The difference is computed iteration by iteration: delta = mean(b − a),
  standard error = sd(b − a) / √N. Checked with `wowsimcli`: the same request twice gives exactly the
  same values, and a small change (+88 spell crit on a warlock) gave sd(b − a) = 52 against 151 for one
  sim alone, so the paired interval is about 4 times narrower than for two independent sims. With
  other gear or another kill length the sims follow each other less (for Fury with the top player's
  gear sd(b − a) was only slightly under √2 × sd(a)), but the interval is still correct. A Fury kill with
  500 and 2,000 iterations: the what-if intervals went from ±25 to ±12.5, and the deltas were within
  them (raid buffs +74 and +60, rank 1 gear +344 and +333).
- **Compared players get half your iterations** (at least 250), since they're most of the sims and are shown as averages and
  medians over the group. Their iterations are the same seeds as your first ones, in the browser and with `wowsimcli`, so
  they still pair; `pairedSe` adds the noise of your remaining iterations. At 500 and 250 iterations on six specs, the ± on
  Gear & buffs grew from 2.6–5.8 to 3.0–6.5 DPS, Kill time from 1.1–3.1 to 1.5–4.1 and Play from 2.6–5.9 to 3.0–6.9 (sim noise only,
  unscaled). The group's average sim moved by at most 2 DPS and your relative execution by at most 0.2 points.
  The sims that split their gap into parts (their gear on your kill, your adds on theirs...) get half of that again, at least 125.
- **Boss debuffs up for part of the kill** split a DPS sim's iterations over the sets of debuffs in the log (`debuffSplit.ts`). Sunder
  Armor is worth 13–16 % to Fury, Marksmanship and Subtlety, Faerie Fire or Curse of Recklessness 4–5 %, Curse of the Elements 5–9 % to
  casters. Against separate sims of every set, over 58 players' kills: median 0.1 % and at most 1.1 % off; counting 40 % as all of
  it was up to 2.9 % off there, and by the same worths up to 12 % on the guild's kills. It takes no account of when in the kill the
  debuff was down: Sunder missing in the execute phase costs more. TBC's time windows gave the same as such a mix (below: 2,354 DPS
  against 2,350).
- **Debuffs are the boss's own, over the time the player was on it** (`analysis/bossDebuffs.ts`). The debuffs table counts every enemy, so
  adds kept debuffs "up" (Restoration of Ala'ro: Sunder Armor 100 % on all enemies, 51 % on the boss), and a boss out of reach loses them
  without costing damage. More than 8 s without a hit on the boss is time away. For a Marksmanship Hunter on Gharalis, Faerie Fire went from 87 to 77 %
  and Execution from 82.1 to 84.8 %; for an Affliction Warlock nothing moved.
- **A poor fit** (`poorFit`): with `k` outside 85–115 % the Sim tab says that the split between gear and play is less certain. Arcane Mage
  was the spec furthest off (117–190 % above; 160 % on Bandalar, 111 % since its sim casts Arcane Explosion on the adds).
- **Time dead** takes the sim of the time a player was dead out of Execution and Play. A plain share of the kill would be close
  for most specs, but not for warriors. Damage done by halfway, median of 51 top parses on Bandalar and Gharalis: Fire 50 %,
  Subtlety 49 %, Enhancement 47 %, Affliction 53 %, Marksmanship 50–53 %, Frost 43 %, Fury 38 %. So it goes by when the players
  who lived did their damage. Checked by cutting the logs of 33 players who lived off at 30, 50 and 75 % of the kill (Fury, Fire,
  Affliction; each against the others in their group) and comparing Execution with their whole kill: the median lands at
  97–104 % of it, where a plain share of the kill gives 60–81 % for Fury and 84–100 % for Fire. One player's own pace can be far
  from the group's, so an early death leaves Execution uncertain: 73–138 % at 30 % of the kill, 82–119 % at 75 %.
- **Hits taken** (warriors) is the difference between a player's sim with and without the rage and Enrages the log's hits gave
  them (`analysis/hits.ts`, `wowsims-patches/logged-hits.patch`), less the same for you. The gear, raid buffs, kill length and adds parts compare sims
  without them; Execution and Play use the full sim. Rage follows WoWSims' own rules: a melee swing counts its damage before
  armor, everything else twice what it did, both times 0.6 × 2.5 / 243.6. The rage bars in the logs agree: Thorns hits on
  Bandalar gave 1.25 times the plain 2.5 / 243.6 where the rule says 1.2 (median of 114), and Berserker Rage doesn't change it. A simmed
  boss that swings at the player was the wrong way: Enrage was up 80–86 % of the kill against 0–51 % in the logs, and Retaliation hit back.
  On one Bandalar kill it took the group's scale from 116 % to 105 % (500 iterations), and Hits taken was 66 ± 7 of the group's DPS lead.
- **One step at a time from your sim to theirs** (`gapParts`): your setup on your kill → theirs in your raid, played with your cooldown
  times and weaves (Gear & consumes: `simDpsYourCooldowns`) → with their own (Cooldowns & weaves: `simDpsYourBuffs`) → in their own raid (Raid buffs: `simDpsOnYourTime`) → on their kill's length with your adds, moved to the same points
  of the kill (Kill length: `simDpsYourAdds`) → with the adds they hit (Adds: their own sim). Two parts that boost each other,
  like better gear under more raid buffs, share that by the order: it goes to the later step. The first two were one part, "Gear & buffs", and the last two "Kill time", until
  v0.9.30; the measurements above are from then.
  Cooldowns & weaves was in the gear part too: the sims use the big cooldowns when the log did and weave in Overpower, Rend and Hamstring only for a
  warrior who did. On two Fury kills, taking both out of the top four's setups cost 93–116 (Nythus) and 52–88 DPS (Gharalis), more than their
  gear did on Nythus (51–71); for the other six specs tried it was 12 DPS or less, but for one Retribution Paladin with another seal (−65).
- **The tiles** (Gear & consumes, Cooldowns & weaves, Raid buffs, Kill length, Adds, Hits taken, Time dead, Play, Luck) are averages over the group. The group is
  the comparison, not a sample: the question is how you did against exactly those players,
  not what another top 10 would say. So the tiles' ± only comes from what's measured with noise.
  The server computes the sim's noise in the group's average paired iteration by iteration
  (`groupGapSe`): for each iteration the group's average difference to you (each step above; hits: what theirs add − what yours add; play: their own sim − yours), and the standard error of
  that. It's put on your row (`noise.group`) and multiplied by k in the browser. Play and Luck also get
  the noise in the luck numbers (`estimateSeDps`, the group's average and yours added in quadrature). Saved
  results without `noise.group` get an upper bound: the average of the players' standard errors.
  On the warlock kill (Kaz'rogal, 1,000 iterations): Gear 494 ± 10, Kill 395 ± 5, Play −11 ± 17, Luck
  167 ± 14. With the group spread (resampled with replacement) it was ±111, ±78, ±114 and ±76:
  the top players are very different, and selected on DPS, so play and luck swing opposite each other
  (correlation −0.71 for warlocks, −0.91 for Fury). That says something about how well the top 10 stand for
  "top players" in general, but not about the comparison with them.
- **Luck:** "chance alone" is how far crits, misses and the procs counted one by one typically move DPS on a kill like
  yours: binomial variance per ability (landed × p × (1 − p) for crits, attempts × p × (1 − p) for
  misses, rolls × p × (1 − p) for procs) times the damage per crit, hit or proc squared, summed, square root, divided by the kill length.
  Partial resists, the crits' knock-on effects and trinket uptimes aren't included. The luck number itself is measured, not guessed,
  so its own uncertainty is only the sim's noise in the knock-on and proc sims (`estimateSeDps`),
  typically 3–15 DPS.

Play from one kill also has randomness that luck doesn't catch (damage range, movement, when procs
come, and the few procs the log doesn't show). It isn't in Play's ±, which is about how certain the comparison on exactly those kills
is, not how well one kill shows how you usually play.

## Play per ability (`server/sim/abilities.ts`, `playByAbility`)

For each ability and player: play = real DPS − luck − k × the sim's DPS, as on the tile. Luck is
the ability's direct luck (crits, misses, resists) plus its share of the rest of the player's luck
(knock-on effects and procs), split by real damage: Flameshadow and Improved Shadow Bolt make every
Shadow Bolt bigger, so the extra damage is in Shadow Bolt's row, and the luck must be subtracted there.
A spell that's only cast on a proc (Shadow Bolt on Shadow Trance, Pyroblast on Heating Up) has the casts that more or fewer procs
than expected gave as luck too (`procCasts`), at the sim's damage per cast, and the spell cast in its place (Wrack, Scorch: `instead` in the
spec) the opposite, so that together they're worth what the procs are. An Affliction kill of 72 s with one Shadow Trance of an
expected 3.6 went from 47 DPS behind on Shadow Bolt to 4; the Play tile itself is the same.
Procs counted one by one do the same for their row: hits of Windfury Totem, casts of Arcane Missiles, Mongoose Bite and Enhancement's Lightning Bolt. Seal of Command's row counts the seal's casts and an overload is part of its
bolt, so there the luck comes off the damage per cast. What a proc is worth beyond its row (rage, combo points) is shared out like the knock-on.
The difference per ability is the group's average play minus yours. What's left of a player's
play after the shown abilities is "Other": small abilities (under 2 %, named) and damage the sim
calls something else. The rows and Other add up exactly to the Play tile.

The panel doesn't show the play numbers themselves, but why the difference is there, as shares of the sim that don't
depend on k: casts ÷ the sim's casts and damage per cast (luck subtracted) ÷ the sim's, yours, the group's
average and the group's lowest and highest (over those whose sim uses the ability). One Curse of Doom
against the sim's one is 100 %. Over every ability the sim uses: casts = Σ casts × the sim's damage
per cast ÷ the sim's damage, damage per cast = Σ (real − luck) ÷ Σ casts × the sim's damage per cast.
Multiplied together that's real DPS without luck ÷ the sim's, so the group's two numbers give roughly k: on
the warlock kill 95 % of casts and 100 % per cast, k = 96 %. So k comes from casts, not from damage
per cast.

The shares and the DPS difference go together: on the warlock kill (k = 96 %) you reached 97 % of the sim's
Shadow Bolt casts and 98 % of the damage per cast, the top 10 96 % and 100 %, and you were 8 DPS behind on Shadow
Bolt. Before, "your play" against the sim was in the table, with k in every row: then one Curse of Doom against
the sim's one gave +6, and Other got −86 DPS of luck that wasn't subtracted from any row (Flameshadow up
55 % of the time against an expected 27 %). The split into casts and per cast in DPS (against the sim without k) is only used
for the finding's text. DoTs count casts (not ticks) and all damage (ticks included). Melee, procs and pets
have no casts in the log; hits (hits and misses) are compared instead. Windfury Totem's extra
swings are "Melee" in the log and are therefore added to Melee from the sim; sappers are matched by name.

Damage per cast can be play: cooldowns, trinkets and potions used late or not lined up with
casts, casts on adds, lower ranks, clipped DoTs. But it also moves with buffs and debuffs
the sim doesn't copy exactly, and with the damage range. That's why the panel shows the group's range: on
the warlock kill the top 10's Shadow Bolt per cast (luck subtracted) ranged from 98.2 % to 103.3 % of their
sims, and your 98.3 % was inside.

Arcane Mages on Rage Winterchill (Levmetté's top 10) were at 104 % per Arcane Blast cast
(103-108 %). Investigated with a script (`ab-probe.ts`, since removed), which for each hit compared the log's
`unmitigatedAmount` (the damage after the player's own modifiers, before crit and the boss's debuffs) with
WoWSims' `AfterAttackerMods` from the debug log, split by Arcane Power:

- **Cooldowns lined up (fixed in v0.4.0).** The Arcane APL uses potion and on-use trinkets at
  a fixed 10 s ("Delay Major CDs"), while Arcane Power is used when the player used it (top 10
  around 22 s). The players stack Destruction Potion and trinkets on top of Arcane Power; the sim didn't.
  Inside Arcane Power the log's hits were 0.97-1.26 of the sim's, and for 트립 the sim's
  base damage under Arcane Power was 8 % *lower* than outside. Now "Delay Major CDs" is set to the first
  time the player used Arcane Power or Destruction Potion (`cooldownDelay` in the spec), and
  hits under Arcane Power are at 0.95-1.04 (average 1.00).
- **Adept's Elixir was missing (fixed in v0.4.0)** in translated logs: the buff (33721) is called "Spellpower
  Elixir" there and wasn't recognized by name. Now it's found by ID. 24 spell power, about 1 % per
  Arcane Blast for the players who had it.
- **Not the cause:** the crit multiplier is the same (1.817 in both log and sim, measured hit by hit, so the Spell
  Power talent and Chaotic Skyfire Diamond are computed right), and Tirisfal 2pc is included (+20 %,
  additive with Arcane Power's +30 %, in both). Brilliance Aura (31308, the player's own) doesn't move
  spell power. Arcane Madness (Tirisfal 4pc) is up on 92-96 % of hits in both log and sim.
- **Left:** on hits without Arcane Power, potion or trinket procs the log is 2-3 % over
  the sim for six of the ten (Mörti, Yeazy, Adb, 트립, Xzm, 팀탁헤), while Levmetté, Anarim and Reglia
  are at 1.00. That's about 40-50 spell power the sim is constantly missing. The log's spell
  power figure (on casts) points the same way, but doesn't count every buff, so it can't be used to
  find the single item. For Mörti, Blessed Wizard Oil (+60 spell power against undead, not in
  WoWSims) is about 2 %. Region, language, flask and talents don't explain it. The guess is item data
  (Anniversary stats that differ from WoWSims), but it hasn't been found.

After the two fixes the top 10 are at 103 % per cast and you at 102 %. k (99 %) takes the overall
level, and the band shows the rest as normal. It isn't corrected with a factor.

Checked on a Fury (Rage Winterchill): Other was −70 DPS for you (your knock-on effects and procs) and
+1 for the group. Bloodthirst 6.7 casts/min against the group's 7.3, like cast efficiency (64 % against 67 %).
Heroic Strike was the biggest difference: the top players use it more often than the sim of their setup
does. On an Arcane Mage the sim cast Frostbolt as filler where the player cast Arcane Blast;
the two rows almost cancelled out. That's why an ability is only highlighted when the Play difference is outside
the noise.

## Armor

Warcraft Logs gives every physical hit the damage before armor (`unmitigatedAmount`) and what armor took
(`mitigated`), so the boss's armor can be measured hit by hit (`scripts/armor-check.ts`,
`scripts/armor-timeline.ts`). On Kaz'rogal the first hit before debuffs shows 6,182 (the table says
6,200); Curse of Recklessness takes 800, Faerie Fire 610 and each Sunder Armor 520, exactly as in
the sim. Blood Frenzy (+4 % physical damage, applied after armor) looks like about 500 less armor in
those numbers; counting it in, the boss's armor matches with Improved Expose Armor (1,715) and with five Sunders
(2,190) within ~30. Players with armor penetration (Warp-Spring Coil, 1,000 for 15 s) see lower
armor, and WoWSims sims that itself.

In WoW Forever every damage event carries the target's `armor` at that moment. Before the first debuff it was 3731 or 3022 on every raid boss
(67 pulls, December 2026). 3022: Nythus, The Wild King, Anara Chillwind, Well of Sorrow, Del'lynar Songwood and Sonya Darkhallow, and two that are
fought with others, Lady Starsong (Council of Thorns) and Vaelorian (Time-Lost Battalion). Until v0.9.30 the sims had 3731 for all of them. With five Sunders and Faerie Fire on, that
left 976 instead of 267, 11 % too little physical damage. Adds are simmed with 3566, as the Treants and Nythus' Bramble have (Onyxia's whelps 3402, Kathris' imps 3677).

What didn't fit was the timing: WoWSims puts the raid's Expose Armor on after 10 s, while
raids sunder from the pull until it comes. When the log has Expose Armor and there was also sundering,
the sim gets both: Sunder builds over the first 6 s, and Expose Armor, the strongest, takes over at
10 s. It's worth 1–2 % for melee on a 70-second kill.

## Reaction time

Requests set `reactionTimeMs: 100`, the WoWSims site's default. Without it WoWSims uses 10 ms, and
a rogue waiting for energy, or a hunter waiting for Auto Shot, runs through the whole rotation
every 10 ms: rogue sims took 5 times and hunter sims 2.7 times longer in the browser (14 and
11 ms per iteration against 0.7 for a warlock). Casters and warriors get the same DPS; hunters about 2 %
more, rogues the same.

## Patches in WoWSims (`wowsims-patches/`)

Seven are built into the Forever sim by `scripts/build-wowsims.mjs`:

- **`logged-hits.patch`:** a player field, `logged_hits`, with rage at given times and a warrior's Enrage for as long as it was up in
  the log (10 % physical damage at five points, 25 % when a crit started it). Nothing has to attack the player. Damage a warrior does to themselves, as with a
  sapper charge, starts none (since WoWSims 1.0.164). A sim without the field gives exactly what it gave before the patch.
- **`logged-fears.patch`:** a player field, `logged_fears`, with when a boss had the player feared in the log. They can't cast, swing or shoot for that long, by
  WoWSims' own fear code, so Death Wish, Recklessness and Berserker Rage still make a warrior immune. Used on Onyxia (`BOSS_FEARS` in `server/game.ts`). With
  `holds_all` it is a stun instead, on their pets too: the breaks of Sonya and Del'lynar (`BOSS_BREAKS`).
- **`logged-sunders.patch`:** a debuff field, `logged_sunders`, with when other warriors' Sunder Armor landed in the log. With `sunder_armor` set, each is
  a stack at its time and runs out after 30 s, in place of the raid's usual five that never do. The simmed warrior stacks and refreshes the same debuff.
  A sim without the field gives exactly what it gave before the patch.
- **`timed-adds.patch`:** a target AI, preset 99990 "Timed Add", that spawns and dies at the times in its target
  inputs (spawn, death, kill share), so a sim can fight the adds a log had, each in its own window. Upstream's
  "Dynamic Adds" AI only repeats one wave on a timer. It uses the sim's own target enabling, so the APLs' target
  count, the AoE cap and retargeting work as for any add (see [forever.md](forever.md#adds)). A raid field, `target_debuffs`, gives a target debuffs of
  its own in place of the raid's, for a second boss (see [forever.md](forever.md#boss-phases)).
- **`consecration-bonus.patch`:** Consecration's bonus damage on up to 16 enemies instead of the tooltip's first 4. On ten top Retribution kills of the
  Council of Thorns a fresh Consecration's bonus was on nearly all of up to 16 enemies, and on a median of 17 when there were 17 to 35, at any distance from the paladin.
  Why isn't known, so 16 is a measured number. The top 10's own damage from it went from 2.2 times the sim's to about 1.1 times. With six enemies or
  fewer (Nythus) little changes.
- **`damage-windows.patch`:** a target field, `damage_windows`, with when the boss takes more damage and how much, and how much faster the players are meanwhile (`raid_speed`). At 0 it can't be hit: it
  leaves the fight as a dead add does, its debuffs stay on without doing damage, and the raid turns back to it afterwards.
  See [forever.md](forever.md#boss-phases).
- **`totals-json.patch`:** the browser's sim calls with JSON in and out, which WoWSims dropped in 1.0.164. A request the sim can't read gives an error that
  says why. `raidSimJson` gives the whole result, `raidSimTotalsJson` only what the page uses, every action added up over its targets. The DPS is the same. The fixed cost per sim went from 344 to 53 ms with twenty targets, from 32 to 20 ms with two.

These four were built in on tbc-new `91f869a2c` (26 October 2026). Forever rewrote that code from the game files, so
they're gone (see [forever.md](forever.md#the-sim)):

- **Debuffs in time windows** (`Debuffs.uptime_windows`): a boss debuff can be set to only be up
  in certain parts of the fight, with full stacks from the start of each window. Upstream, most
  debuffs are either up the whole fight or not at all. Curse of the Elements up for the first half gave
  a destruction warlock 2,354 DPS against 2,493 for the whole fight and 2,207 without.
- **Recklessness also hits white swings** in TBC; upstream it only applied to special attacks (+6
  points white crit on a 100-second kill).
- **Windfury Totem procs on 32 % of swings**, not 20 %: over 16 top Retribution kills
  two-hand swings got an extra attack (same millisecond) on 133 of 419 swings. With 20 % top
  warriors simmed 4–6 % and Retribution 9 % under their real DPS; with 32 % Fury and Arms are at 100–101 %.
  Applies to both the raid's Windfury Totem and an Enhancement shaman's own.
- **Level-based partial resists:** against a boss without resistance one code path skipped the 0-to-1 scaling,
  so the sim resisted 13.7 % of spells instead of ~18 %. Over 267 warlock kills
  partial resists took 5.8 % of the direct damage in reality; the fixed sim expects 6.0 %
  (unfixed 4.5 %).
- **Improved Mortal Strike** gave no shorter cooldown with 1–4 points: `time.Duration(0.2*n)` was
  rounded down to 0. Now 200 ms per point. The default builds don't take it, but armory builds can.

## Fixes in how the log is read

- **Fury:** Recklessness turned on and Overpower weaving turned off in the APL. In the execute phase
  Execute is moved above Bloodthirst and Whirlwind, and Heroic Strike may be used under 20 %
  (`aplEdit`): on Rage Winterchill all of the top 10 cast Execute 22-41 times a minute in
  the execute phase and Bloodthirst and Whirlwind almost never (two of them kept Bloodthirst, one
  Whirlwind), while WoWSims' APL keeps Bloodthirst and Whirlwind first. The sim gives their way
  about 1 % less DPS (3,520 against 3,554 for Nuttý), but the sim must play like the top players,
  so Play by ability compares the same thing. All execute shares set (otherwise the sim never reaches
  execute); potions and conjured items listed; Engineering set for
  sappers. Warrior hit cap is 8 % (WoWSims' miss against a level 73 boss; top warriors stop there).
- **Arms:** the top players in Anniversary run dual-wield swords with 33/28/0 ("Kebab"): Heroic
  Strike spam, Mortal Strike, Whirlwind and Hamstring, no Slam or Overpower. WoWSims' Arms APL
  has a dual-wield and a two-hand branch, which it picks by Slam's cast time; here the weapons pick
  (a two-hand player without Improved Slam otherwise got the dual-wield rotation and never used Slam).
  Recklessness and Overpower as for Fury. Blood Frenzy comes from the player's own Mortal Strikes in
  the sim, not from the raid.
- **Affliction:** most top "Affliction" warlocks run 40/0/21 Shadow Bolt with Corruption, a
  curse and a pet out, often without Siphon Life and never Immolate or Unstable Affliction.
  WoWSims' Affliction APL keeps every DoT up, so DoTs the player didn't use are turned off
  (`sim.onlyIfCast`). The demon is the one the player had out.
- **Destruction:** top warlocks with Shadow Bolt don't cast Immolate, but WoWSims' APL does. The sim
  only casts it if the player did (`sim.onlyIfCast`); fire warlocks (Incinerate) always cast it
  and keep it.
- **Retribution:** WoWSims' APL twists Seal of Command and Seal of Blood like the top players;
  Exorcism and Consecration are only simmed if the player used them. Seal of Command logs its
  procs as casts, so only the seal itself counts (`castIds`). Seal of the Martyr (the Alliance's Seal of
  Blood) is read as Seal of Blood in luck. Judgement of the Crusader stays in the raid environment as
  the log had it: many keep it up themselves, while the sim only judges it before the pull. The sim sets
  its own Sanctity Aura itself.
- **Enhancement:** the sim twists Windfury and Grace of Air itself and drops Strength of Earth and Mana
  Spring, so those totems are kept out of the environment. "Windfury Attack" is also the name of Windfury Weapon's
  procs, so it can't show a raid Windfury Totem for an Enhancement. Imbues are taken from the weapons
  (Windfury Weapon when the log shows nothing). Stormstrike logs a cast per weapon swing, so only
  17364 counts. The APL casts Fire Elemental from a group (totem twist), so the timing from the log
  is put on the group's reference; before, it simmed a Fire Elemental for players who didn't use one.
- **Combat:** own Expose Armor is only simmed if the player used it (the APL does otherwise when
  Improved Expose Armor is talented). Adrenaline Rush and Blade Flurry are timed from the log; the APL
  used Adrenaline Rush before the pull. Poisons come from the weapons; with Windfury Totem on the main hand there's
  no poison there, as in the game.
- **Feral:** WoWSims' cat APL powershifts and only casts Mangle and Faerie Fire when the boss doesn't have
  them, so the player's own are kept out of the environment. The sim's druid sets Leader of the Pack itself.
- **Hunter:** WoWSims has one hunter spec; Warcraft Logs ranks Beast Mastery, Marksmanship and
  Survival separately, so they're three modules with the same base. A weaver weaves as often as in the log
  (the sim's `missed_weaves`, from melee swings per Auto Shot): top Survival weavers went from 114 % of their sim as
  a turret to 96 % (docs/forever.md). Melee weaving, Multi-Shot and Arcane
  Shot are only simmed if the player used them; Bestial Wrath and Rapid Fire are timed from the log
  (the APL used them at 5 s). The pet's family comes from its abilities (Gore → Ravager), and its
  uptime from how long it attacked (first to last hit, minus pauses of 8 s or more; one more call
  per player). The log shows neither arrows nor quiver: top hunters' Auto Shot hit 6 %
  harder than with WoWSims' Warden's Arrow (Steady Shot, which doesn't use arrows, only 2 %), so the
  best arrow before Sunwell, Mysterious Arrow, is assumed, plus a 15 % quiver. Survival's own Expose
  Weakness is taken out of the environment; the sim applies it itself. WoWSims has no Marksmanship build, so
  the presets are top players' builds from the armory. Snake Trap's snakes and trinket creatures (Netherwing
  Ally) are kept out of the comparison with the player's pet: Warcraft Logs puts a hunter's and
  the snakes' Melee in one entry split per actor, which are now separated.
- **Dual wield and hit:** for Fury, Combat and Enhancement, hit over 8 % still counts for the white
  swings, so "over hit cap" only shows above 27 %.
- **Elemental:** WoWSims' Elemental APL drops the shaman's totems itself before the pull (Totem of Wrath,
  Wrath of Air, Mana Spring, Strength of Earth), and its own Totem of Wrath stacks with a
  raid-buff Totem of Wrath in WoWSims (+6 % crit and hit). So totems are kept fully out of the
  raid environment for Elementals (`sim.excludeBuffs`). WoWSims uses Fire and Earth Elemental as
  cooldowns at the pull regardless of the APL, so they're timed from the log (at the pull if the elemental was already
  out), otherwise never; without that, players without Fire Elemental got ~500 DPS too much in the sim.
  The sim's Fire Elemental attacks all the time (about 350 against 190 DPS melee for top players, same
  damage per hit), which is the same for everyone who uses it. A shaman's own Bloodlust is a
  cooldown of its own in WoWSims, which is otherwise used at the pull; it's also timed from the log. Hit:
  Elemental Precision 2 % per point, Nature's Guidance 1 % and own Totem of Wrath 3 %.
- **Balance:** Faerie Fire, Insect Swarm, Force of Nature and Innervate on themselves are only simmed
  if the player used them; own Faerie Fire and Innervate are taken out of the raid environment. Moonkin Aura
  only exists as a party buff in WoWSims, so the druid's own stays in the environment. Balance of Power gives
  2 % hit per point; Improved Faerie Fire only helps physical hit.
- **Boss armor** per boss (Hyjal/Teron/Shahraz 6200, most of BT 7700); Hyjal's Rallying Cry
  as bonus AP; stricter Windfury detection; real talents from the armory.
- **Cooldown timing from the log:** Bloodlust and the spec's `timedCooldowns` are used when the player
  used them (the APL used them at the pull before). Icy Veins keeps the APL's own checks, so the second one
  after Cold Snap waits for the first to end.
- **Warlock:** Fel Armor and Demonic Sacrifice aren't logged; Fel Armor is assumed, and Demonic Sacrifice
  is up the whole fight when it's talented (an Infernal doesn't end it). Improved Shadow Bolt
  is measured as a share of the player's own shadow hits (89–93 % for top players against 80–84 % in time),
  because WoWSims uses it as a chance per hit.
- **A warlock's Infernal** is in the sim since WoWSims 1.0.184: cast when the log did, or 10 s before the pull when it was out from the start (at 5 s it pushed out the
  rotation's own Shadow Bolt before the pull). On 23 kills its damage was a median of 1.0 times the log's (0.8 to 1.1), and the sims fit those warlocks a little better than with the
  Infernal left out of both: DPS against the sim spread by 8.1 points instead of 8.4, around the same 102%. Until then its damage was left out of their DPS.
- **Other raiders' Arcanite Dragonlings** put Flame Buffet on the boss (80 more fire damage taken a stack). The sim takes how many there were (from the log's pets, at
  most 5, and only when the boss had the debuff, spell 9658) and has them all summoned at the pull. On two Fire mage kills one was worth 2 to 6%, two 6 to 12%; for a warlock without fire spells, nothing. They're rare:
  one of the stored caster kills had one.
- **Pets** are recognized by icon, not name (a Korean log's Infernal has a Korean name, which
  used to turn Demonic Sacrifice off in the sim: −18 %).
- **Mage and priest:** Mage Armor, Shadowform and Inner Fire are assumed (self-buffs aren't logged).
  Shadowfiend is simmed if the player cast it. Shadowguard (Troll) isn't in the sim and isn't counted
  in execution.
- **Mana from others:** Innervate and Mana Tide go into the sim (TBC's Vampiric Touch mana isn't in WoW
  Forever).
- **Power Infusion** (20 % cast speed for 15 s, doesn't stack with Bloodlust) is in the sims, so
  execution is fair. The DPS numbers show "DPS without Power Infusion": 1/6 of the direct damage
  under it, minus time where it overlapped Bloodlust.
- **Partial resists:** the log's `resisted` is 25/50/75 % of the hit's *base damage* (before talents,
  debuffs and crits), so the real damage lost is computed from the resist step and the damage that landed.
  Full misses and full resists aren't marked in fresh logs; they count as casts without a hit.

## Raid buffs and totems

See [architecture.md](architecture.md#raid-buffs-and-totems). In short: WoW Forever's buffs and totems reach the
whole raid, so each player's own buff table is used as it is. Windfury Totem's times come from its extra attacks, Strength
of Earth's and Grace of Air's from the stats on everyone's casts, and Mana Spring's from its ticks. A Mana Spring up for 30 % of the kill
or more counts as up all of it.

Windfury from its hits is an inference: a proc comes on 9 to 20 % of the attacks, so the edges of a gap are a few seconds off,
and a gap shorter than about 10 s isn't seen. By chance alone a player would look out of range in under 1 of 250 stretches.

## Known limits

- What an Infernal you didn't summon is worth is measured from the logs of the players you're compared with
  (`server/analysis/infernal.ts`): its landing, and the median of their Infernals' damage per second out, over your kill from when they
  summon it (5 minutes at most), less 5 s of your own DPS for the 2 s cast and about two Life Taps (Inferno costs all of
  a warlock's base mana) when most of them summoned it in the fight; before the pull it costs next to nothing. On Hyjal's top kills after the hotfix of 16 December 2026 an Infernal did a median of about
  110 DPS, its landing not counted, on Bandalar (17 of 74 warlocks brought one) and 97–117 on the other bosses with more than one.
  Nobody used one on five of the 13 bosses: with a 1-hour cooldown it's one or two bosses a night.
- Adds are simmed from the player's own hits (forever.md, Adds); a boss that can't be hit for a while is only simmed on Gharalis (forever.md, Boss phases), and
  rotations without AoE in WoWSims (rogues, Feral, Retribution) stay on the boss; Fire and Arcane have none either, but their sims get the AoE spells the player cast (v0.9.23 and v0.9.25). Shadow only puts Shadow Word: Pain on the adds.
- Real warriors spam Execute under 20 %; WoWSims' APL keeps Bloodthirst/Whirlwind above it.
- Self-buffs (armor, Shadowform) before the pull are assumed, not measured.
- On Onyxia the sims never stop, and the players do. The top 10 Balance druids are idle for 15 % of the kill and Beast Mastery hunters for 13 %, against
  2 to 4 % on other bosses: at the pull, when she takes off, around her landing and after it. They do 84 % and 90 % of their sims. The fear is in the sims (`feared`); the rest
  isn't, as some of the top 10 hardly have it, so it is play. With every idle second taken out of the sims as a test it was 91 % and 94 %. Of what is left, a part is reach:
  the sim's Hurricane and Volley hit every whelp and Onyxia with each tick, where the logs' reach about nine in ten whelps, and her in a third of the ticks.
- On Nythus the top 10 Retribution paladins did 108–109 % of their sims until v0.9.38. Most of it was luck with Seal of Command and Windfury Totem hits, which is
  taken out now (103 % on the same players, from 108 %). The seal rules hold: on 637 plain swings Seal of Command came at 6.7 a minute, against the sim's 7.
- A second boss has one armor and one set of debuffs for all the time it's up, the average of the kill: a Sunder Armor that came halfway is half there all along.
- On the Council of Thorns Frost mages do 85 % of their sims, Affliction warlocks 83 % and Fire mages 84 %. Until v0.9.30 the sims had too few Treants there, which hid that
  they don't use their area spells as often as the sim does: 11 Cones of Cold a kill against 18, and 30 % fewer Hellfire ticks. Everyone's sim there is just as strict, so
  the comparison with the top 10 holds.
- Dragonbreath Chili did 450–770 damage a hit for paladins and Enhancement shamans on every kill looked at up to 20 December 2026, and 64–75 from the 23rd on: it most likely
  took spell power until a hotfix. The sim does today's 65. What a hit did beyond that is left out of the DPS the sims are compared with (`server/analysis/chili.ts`, read
  from the hits, not the date), and the Overview says so.
- Enhancement's sim keeps Flame Shock on the adds (34 casts a kill on the Council of Thorns), which the top 10 hardly do (12).
- The hunters' rotations at range lay no Explosive Trap, though most top hunters do on packs of adds (about 55 DPS on Onyxia, 140 on the Council of Thorns).
  Tried with a trap whenever four targets were up: it matched the trap's own damage, but the hunters' totals fit worse (at the time, Council 93 % instead of 100 % and Onyxia 87 % instead of 90 %).
- Some consumables (unknown Well Fed buffs, rare oils) aren't wired to the sim; they're shown
  but not simmed.
- Rankings only go 2,000 parses deep, so "a step ahead" can't find groups further down.
