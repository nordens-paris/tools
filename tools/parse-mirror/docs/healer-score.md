# Healer score: prototype and results

> **WoW Forever:** the score runs on a pool of Forever raid kills since v0.9.11 (see
> [The WoW Forever pool](#the-wow-forever-pool)). The method was worked out on TBC Anniversary kills; the sections
> after that one are about those, unless they say otherwise.

Can one combined score measure healers' performance better than healing parses, without resting on anyone's
judgment? Investigated in October 2026 with `scripts/healer-score.ts`, `scripts/healer-outcomes.ts`,
`scripts/healer-crossval.ts` and `scripts/healer-weeks.ts`.

## The WoW Forever pool

`shared/healerScoreRef.json`, built 29 December 2026 from 547 kills: 1,803 healer kills by 768 healers, after 10 kills
with an uneven split were left out. One log per guild, spread over the execution rankings from the first page to the
last, only from after the hotfix of 16 December 2026 that made bosses easier.

| Raid | Kills | Healer kills in the fit | Mean score |
|---|---|---|---|
| Hyjal Summit (13 bosses) | 329 | 1,243 | 50.2 |
| Barrow Deeps (9 bosses) | 187 | 384 | 49.3 |
| Onyxia's Lair | 31 | 176 | 48.9 |

| Spec | Healers | Healer kills |
|---|---|---|
| Holy Priest | 238 | 549 |
| Restoration Druid | 228 | 537 |
| Restoration Shaman | 152 | 339 |
| Holy Paladin | 99 | 247 |
| Discipline Priest | 57 | 131 |

**Shown as a percentile.** The average of the parts bunches up around 50, because nobody is best at everything: in this pool the
best kill of all gets 94, and the top 5 % start at about 78. Colored like a parse, almost nothing would be orange. So the page
shows where the average sits among the pool's kills of the spec (`percentile` in `HealerScore`, from `scores` in the pool),
rounded down, in Warcraft Logs' colors. For healers from guilds left out of the pool, 73 % of kills get 25 or more, 50 % get 50,
25 % get 75 and 5 % get 95, as they should. The four weeks are the average of the kills' percentiles, like an average parse. The
numbers in this document are the average of the parts, unless they say percentile.

**How the habits are measured since 27 December 2026.** The first Forever pool used TBC's definitions, which left heals over
time out. Three quarters of a druid's healing here is Rejuvenation, Wild Growth and Bloom, so two of the four habits said almost nothing about
them. The same kills were measured again (`healer-pool.ts --again`, from the cache), and the pool rebuilt:

- **Overheal by own choice** counts a heal over time by its whole run against what was missing when it was cast. Wild
  Growth picks its own targets, so it isn't counted. The middle druid went from 2 % to 18 % and the middle priest from 2 % to 13 %, next to 14 % for
  paladins. Two kills by the same healer are more alike in it than before (0.41, was 0.34).
- **Reaction** is the first heal, shield or heal over time that the healer started *after* the drop. A heal already on its way
  answers the drop but gives no time. It takes three such reactions to count: on one or two, a healer's kills are no
  more alike than anyone's. From kill to kill it's 0.14 (0.02 before).
- **Healing per mana** is over the mana spent on heals. Dispels, totems and damage are shown on their own.
- **Healing Stream Totem** counts as its shaman's healing, and a healer who was resurrected counts as alive again from their first cast.

The share of drops answered is on the page, but not in the score: from kill to kill it's only 0.10. The score as a whole is about as steady as it was
(0.34 from kill to kill, was 0.36): the change makes it fairer to druids and priests, not steadier. Kills a browser scored before are fetched again,
as the two can't be compared (`INPUTS_VERSION` in `shared/healerScore.ts`).

**Changed on 29 December 2026** (`INPUTS_VERSION` 3; the same kills measured again from the cache, and 208 more fetched):

- **HPS counts for less with few healers** (`hpsWeight`). With two healers, what one heals the other can't: their HPS parts correlate −0.44, and so their
  scores −0.28, on 340 healer kills. With HPS at a quarter instead of half that's −0.09, and a healer's own kills are about as alike (0.40, was 0.43). A
  two-healer score moves 8 points in the median, and one in ten 20 or more. With three healers it stays half, as with four and five: at half their scores
  correlate −0.09, −0.04 and −0.07, and less HPS makes a healer's own kills less alike (with three 0.31 at a third, 0.35 at half). The first pool had only 68
  healer kills with three healers, too few to tell, so 40 raids with three healers in Hyjal and 4 on Onyxia were added (`healer-pool.ts --healers=3`).
- **Idle leaves out the breaks a boss gives the raid** (`breakTicks` in `healer/metrics.ts`): 13 s per healer kill on Sonya and Del'lynar, 7 on
  Gharalis, 3 on Kathris and Onyxia, about 1 or less elsewhere. Idle on Del'lynar goes from 29 % to 25 %, elsewhere under 2 points.
- **Penance's mana counts** (the log says 0), which takes a Discipline Priest's healing per mana down by 9 % in the median.
- **No healing per mana on Well of Sorrow**, where casts are free: the score there is the other three habits and HPS.

**How big it has to be.** Tried on the TBC pool: scores from a pool of 240 random kills were 1.5 points off the full
pool's in the median and 4.7 or more for one in ten, and from 80 kills 4.0 and 11.2. (The small pools were drawn from the
full one, so the larger sizes look a little better than they are.)

**What was checked** (`healer-score-ref.ts` prints most of it):

- **It works for healers the pool hasn't seen.** Scored against a pool without their own guild, healers average 49.7, and
  a score moves 1.0 points (one in ten over 2.7).
- **It follows the healer, not the raid.** The score correlates −0.01 with damage taken per healer, 0.03 with the number of
  healers, −0.04 with kill time and 0.05 with the raid's page in the execution ranking. Raw HPS: 0.73 with damage per
  healer and −0.45 with the number of healers. Two healers of the same raid aren't alike (−0.04), the same healer on two
  kills is (0.41).
- **It's about as steady as in TBC.** From one raid night to another 0.39, with up to 3 kills a night, against 0.49 with 8
  kills in TBC. That's only 14 healers (the same kills gave 0.53 with the old definitions), too few to say much, so the page still uses TBC's figure for how far an average can be trusted.
- **Reaction time adds little** from kill to kill (0.15), but the score is as steady with it as without (0.40
  and 0.41), so it stays, as in TBC.

**Extreme values are pulled in before the fit.** One Holy Paladin healed 270 per point of mana where the rest do about 4, and
that one kill made the fit expect 16 from a paladin with a normal kill. Values more than three quartile ranges outside the
middle half now count as that far out (`reined` in `healer-score-ref.ts`). It only changes the fit; the healer's own score
still uses the real value.

**Discipline Priests are scored since 29 December 2026.** Only about one raid in five brings one, so the first pool had 18. `healer-pool.ts --spec` looks through more
raids from the same ranking pages and takes the ones with a Discipline Priest. Those from a guild left out of the pool average 50, and a score moves 1.6 points, against
0.8–1.2 for the other specs (2.5 with the first 18). Picking raids from the spec's own healing rankings instead doesn't work: those stop at 2,000, best parses first, and
89 kills picked from the first 600 average 63 on the finished score. A spec needs 30 healers in the pool (`MIN_HEALERS`); below that it only keeps its usual
share of the healing, for the healing split.

**The boss correction** is largest for The Restoration of Ala'ro (77 on average before it) and Kathris the Haunted (39).
With 12–31 kills a boss it's pulled towards 0 more than in TBC, so a few bosses still sit about 2 points off their healers'
own average.

**Uneven splits and holding back are off for now** (`splitChecks: false` in the pool, `SPLIT_CHECKS` in
`healer-score-ref.ts`): no warnings, no **Healing split** view, and no kill is left out of anyone's four-week score. They
judge single raids and name people, and there are too few kills since the hotfix to be sure of them. To turn them on,
collect more kills, check what they mark with someone who was there, set `SPLIT_CHECKS` to true and run the script. As they
stood: no boss has the 30 kills it takes for its own threshold, so the split uses all bosses'
95th percentile (2.7) or the boss's own if that's higher, and holding back the general limit of 0.6 of the usual share. On 33 kills
from full nights, 3 of 103 healers were marked as holding back, and 3 of 33 kills as uneven. Nobody has confirmed any of
those. Uneven kills are still left out when the pool is built.

**Fetching it** took about 2.5 requests a kill instead of 6–7: `healer-night.ts` gets every event of a night's kills from
one view, several kills at a time, instead of six mostly empty ones per kill. On 84 healer kills fetched both ways, 748 of 752
numbers were identical and the other 4 (one healer) within 1 %.

## Data

| Set | Kills | Healer kills | Healers |
|---|---|---|---|
| Hyjal (Rage Winterchill–Azgalor), 8 raids from the top and 8 from the bottom of Kaz'rogal's execution ranking | 64 | 279 | 75 |
| Black Temple (Gurtogg, Reliquary, Mother Shahraz, Council), the same split on Gurtogg | 63 | 296 | 78 |
| Black Temple over weeks: 8 EU/US guilds (4 from the top, 4 from the bottom), 4 raid nights each | 123 | 590 | 104 |

Each measure was turned into a percentile within the spec. With `--adjust`, what the raid situation predicts
(damage taken per healer, number of healers, kill time and share of healing on
tanks) is subtracted first, so you're compared with healers who had the same situation.

## What a good measure must do

1. **Be a trait of the player:** the same healer should score about the same from night to night.
2. **Be fair:** it must not follow the raid's damage taken or number of healers.
3. **Go with something that matters.**

## Results

**Healing parses (HPS) are stable, but measure the raid.** Raw HPS is 0.92 stable from week to week,
but correlates 0.72 with damage taken per healer and −0.58 with the number of healers. That's the raid you
heal in, not the healer.

**Outcomes aren't a trait of the healer.** `healer-outcomes.ts` takes each heal out of the HP timeline,
lets later overheal (from anyone) fill the hole and checks whether the target would then have dropped below 10 % (critical)
or how far below 50 % (safety). It's an objective measure of what the healing prevented.
But it isn't stable: 0.08 from week to week and 0.14–0.15 within a night, even on the heavy
BT bosses. Only 3 % of the healing is critical. In raids that clear, the situation (who
drops, who stands nearest) decides whose heals save someone, not who the healer is. An outcome-based
measure therefore can't be used as a score or as ground truth.

**Habits are a trait of the healer and fair after adjustment** (week to week, 8 kills vs 8):

| Measure | Week to week | Follows damage/healer |
|---|---|---|
| Time lost to cancelled casts | 0.87 | −0.04 |
| Overheal by own choice | 0.54 | −0.02 |
| Healing per mana | 0.51 | −0.01 |
| HPS for the situation (adjusted) | 0.46 | −0.03 |
| Idle while someone you heal is low | 0.34 | −0.09 |
| Mana at the end | 0.32 | −0.01 |
| Reaction time on drops below 50 % | 0.31 | 0.01 |
| First to heal after a drop | −0.37 | 0.03 |
| Saves per drop | 0.24 | −0.09 |
| Tank preheals | 0.00 | −0.02 |

Reaction time, "first to heal", saves and preheals go with the outcomes on the same kill,
but aren't stable: they measure the situation as much as the player.

**The best candidate:** the average of habits (healing per mana, overheal by own choice, idle
while someone is low, reaction time, mana at the end) and HPS for the situation. It's 0.49 stable
from week to week (0.41–0.47 within a night in the two other sets) and doesn't follow the raid (−0.04 and
0.03). Cancelled casts are left out: very stable, but cancelling to avoid overheal is a
technique, so less isn't simply better.

None of the measures separates healers from raids at the top and bottom of the execution ranking once
the situation is subtracted: the difference between those raids is the situation (fewer healers, less damage),
not better healers. Ranking placement therefore can't be used as ground truth.

Cross-validation (`healer-crossval.ts`, weights fit on Hyjal and tested on BT and the other way round)
predicted the outcome on new raids with 0.25–0.29, but since the outcome isn't stable, that mostly says
that the measures and the outcome are computed from the same heals.

## What it means

A healer score can be built, but it must say what it is: **how you heal compared with
healers of your spec in the same situation** (efficiency, attention and throughput), not who
saved the raid. One night is too little (0.45–0.49); over four weeks (~32 kills) Spearman-Brown gives
about 0.8, so the score should be shown as a rolling average with uncertainty. It needs a
reference pool per spec (here ~100 healers from BT), stored and updated, so the percentiles don't have to be
fetched for every page.

Limits: 75–104 healers per set (uncertainty of about ±0.1 on each correlation); Discipline
priests' absorbs aren't in the outcomes; the window (6 s) and the bounds (10 % and 50 %) are chosen, not
fit.

## In the app

The score is built as described above (`shared/healerScore.ts`), but without mana at the end:
the average of four habits (healing per mana, overheal by own choice, idle while someone is low,
reaction time; at least two measured) and the adjusted HPS, each as a percentile among healers of the same
spec. Mana at the end was taken out because it added nothing: the score is just as stable from week
to week with and without it (0.62 and 0.63 for 20 healers), it only goes 0.13 with the HPS part on
the same kill, and mana left over only matters if there was healing to do, which HPS for
the situation and idle measure directly. Punishing it rewards burning mana on heals nobody
needed. HPS counts the time the healer was alive (`aliveShare`), as idle time and activity do; the pool's own HPS is from
before that, whole kills with few deaths in them. Idle and reaction need someone to drop low, so a quiet kill for a
tank healer can lack both; that's why two habits are enough. The TBC pool was
the three sets together plus the other bosses from the same reports (`healer-pool-bosses.ts`): 2,521
healer kills, 271 healers, all 14 bosses in Hyjal and Black Temple, minus 25 kills with uneven
healing distribution (see below), so 2,403 healer kills. Discipline Priest has only 20 healers and 145
kills, so it's the least certain. The fit, the percentiles and the boss correction
are stored in `shared/healerScoreRef.json`, so the page doesn't fetch the pool.

Over four weeks the average of the healer's kills is shown. From 0.49 between two weeks' 8 kills,
Spearman-Brown gives about 0.66 at 16 kills and 0.8 at 32; the page calls under 8 kills "few kills",
8–23 "settling" and 24+ "steady".

The pool and the numbers in this section are from TBC Anniversary.

### Boss correction

The context (damage per healer, number of healers, kill time, share on tanks) doesn't remove what's
particular to a fight. Measured on the same healers (the score on the boss minus the healer's own average)
the bosses ranged from −9.7 (Reliquary) and −7.8 (Archimonde) to +11.9 (Council) and +5.9 (Gurtogg), including
the bosses that were in the first pool. The first pool had only eight of the 14 bosses, and an
earlier check on a guild raid couldn't see a difference between bosses in and out of the pool, but with about
14 kills per boss the uncertainty was ±5 points, so the shifts were there too.

Now the pool has all 14 bosses, and each part is moved per boss by how far the pool's percentiles are
from 50 (across specs, 67–242 healer kills per boss, pulled towards 0 as if by 20 more kills at
50). The parts show the fights: idle is hardest on Azgalor (−21) and Archimonde (−17), where you run from
Rain of Fire and Doomfire, and overheal by own choice hardest on Reliquary (−25) and easiest on
Council (+21). After the correction every boss is within ±1.3 of the healers' own average in
the pool. On the guild raid's 193 healer kills, which aren't in the pool, the spread between bosses dropped
from 4.8 to 2.7 points (largest shift from +12.0 to −6.8), which is about what the noise at 14
kills per boss gives.

The four-week score didn't get more stable (0.74 and 0.73 from week to week for 20 healers): they raid
the whole week's bosses, so the shifts even out. The correction matters for the single
kill, and for whoever was only there for some of the bosses. Hyjal's first four bosses have the fewest kills
in the pool (67–72, only from the Hyjal raids); the rest have 200+.

### Uneven healing distribution (sandbagging)

*Off in WoW Forever for now, like the next section (see [the pool](#the-wow-forever-pool)).*

Healing parses rank the single healer's HPS, so healers can take turns holding back so one
of them gets a high parse. That also skews the score's HPS part: the one carried gets more to heal than
a healer in that raid usually has, and the others less.

The measure: each healer's share of the healers' healing on the kill, times the number of healers and divided by what
the spec usually gets (Holy Priest 1.36, Holy Paladin 0.67, Restoration Shaman 0.98, Restoration
Druid 0.95, Discipline Priest 0.89, medians in the pool), and then the highest over the lowest. A kill
is uneven when that number is above the 95th percentile for the boss in the pool (2.2 on Gurtogg to 4.7 on Teron,
where Shadow of Death turns a healer into a ghost for part of the fight). Bosses with under 30 kills in the pool
(Hyjal's first four) use the 95th percentile for all bosses (3.35) or their own, if it's
higher (Kaz'rogal 5.3). At least three healers; Zul'Aman with two isn't judged.

Time spent casting and idle while someone is low don't work alone: a healer holding back can
keep casting (low ranks or heals on full health), and everyone casts less on bosses with a lot of
movement (Azgalor). The share catches both, and the per-boss comparison takes mechanics into account.

Checked on the guild's own nights: 16 September 3 of 11 kills above the pool's 95th percentile (Naj'entus,
Reliquary and Rage Winterchill with the earlier threshold), where the same healer was at 0.28 and 0.33 of
an even share with parse 1, while two others parsed 95–99; the three nights before 2 of 25; 27 October 0 of
14; the pool 5 % by definition. With the final thresholds it's 2 of 11 on 16 September.

Uneven kills are taken out of the pool before it's fit (25 of 533 kills), so other guilds' arranged
kills don't stretch the HPS scale. In the app an uneven kill doesn't count in the four-week score for
any of the healers in it; it's shown in the list of kills, and the kill itself gets a warning. About 1 in
20 ordinary kills is taken out by mistake; a guild that rotates is at 20–30 %. The measure
can't prove intent, only that the kill doesn't show ordinary play.

### Healers who hold back

The distribution only catches kills where the whole distribution is skewed, and only kills. An officer went through
the guild's two latest raids and found 16 cases (kills and wipes) where a healer held back: high idle,
low HPS, overheal on the wrong targets, or almost no healing (under 5 % of the raid's healing, so
the healer didn't count as a healer at all, and the healer page gave an error).

The measure (`heldBack` in `shared/healerScore.ts`) looks at the single healer on fights of at least a
minute where the healer's score (against the pool, corrected for the boss) is 35 or lower, and one of two:

- **Share:** the healer's share of the healing (relative to the spec's usual) is at most 0.6 of
  the healer's own usual share that night (the median over the night's other kills, at least 3), or
  the pool's lowest 3 % on the boss, if that's lower (Teron 0.49, Kaz'rogal 0.43, Reliquary 0.50;
  Gurtogg, Council and Illidan around 0.73). With a score of 15 or lower the bound is 0.7.
- **Idle:** 25 points more idle while someone was low than the fight's other healers and 20 points less time
  casting.
- **Lift:** another healer did at least 1.6 times their usual share, while the healer did at most
  0.8 of theirs and was 15 points more idle than their own usual idle (the median over the night's other
  kills). A healer who is always idle, or always low on the boss, isn't flagged by it.

If a player only has a class icon in the log, the talents decide whether they're a healer, not
single heals. Deaths at full health count, except for hunters (Feign Death).

Healers under 5 % of the raid's healing (`minorHealers` in `FightModel`) are included here, but don't
count as the raid's healers for context, peers, the distribution or the pool, and a kill where the healer
was under 5 % doesn't count in the healer's usual share. On Teron, Shadow of Death is fetched
(debuff 40251, one extra request): a healer who was a ghost (up to 60 s after the debuff) for
at least a fifth of the fight isn't judged.

On Anetheron, Carrion Swarm is fetched (debuff 31306, one extra request): it takes 75 % of the
healing the player does while it's on. HPS and healing per mana are divided by the share
the healer could get done (`healingKept`), before score, share, distribution and the held-back measure. The correction
uses 80 % and not 75 %, because it assumes the healer heals evenly over the fight, and that comes out
too low: a healer hit for half the fight counts as 60 %. With 75 %, Healer B on
Anetheron 9 Sep was still flagged by a hair. The pool isn't rebuilt with the correction (a rebuild fetches the debuff for old Anetheron kills), but
Anetheron only moves a little in it (3 points on HPS). Time after the healer's death doesn't count. The numbers in the table below are from before
the correction: Healer B on Anetheron 16 Sep was due to Carrion Swarm, and Healer D on Supremus 16 Sep is
no longer flagged, since healers under 5 % no longer inflate the shares (0.90 of their share).

| | Found |
|---|---|
| The officer's 16 cases | 13 (misses Healer C on the Naj'entus wipe, Azgalor and Supremus) |
| Other healer fights in the two raids | 4 of 107: three confirmed by the officer (Healer A on a 5 min Reliquary wipe, Healer B on Anetheron 16 Sep, Healer C on Akama with 0.19 of their usual share) and Healer D on Supremus 16 Sep (0.75 of their share and 34 points more idle than usual, while Healer A was at 1.7), which the officer accepted |
| The pool's raids (other guilds) | 2.9 % of healer kills (2.3 % without the bound at score 15 and lower and the lift rule) |

On the Supremus kill 16 Sep three healers were low, while Healer A was at 1.7 of their usual share.
Healer D was 34 points more idle than usual and is flagged. Healer E (0.60 of their share) was only 7
points over their usual idle, and was also low on Supremus the week before (0.74 of the spec's share, score
19). Healer C (0.75) was 23 % idle, but their usual idle that night was 19 %, because they were also
very idle on the night's BT kills (84 % on Reliquary). Against the week before (about 7 %) it was 16 points more,
but Show healers only knows the night's kills. On the Naj'entus wipe their share (0.90), idle (16 %) and
casting were like the others'; on Azgalor the share was 0.80 of their usual, without anyone being high.

Tried and dropped: the lift rule without the idle requirement also flagged Healer E and raised the pool's share to
3.9 %, and its extra flags in the pool didn't land in nights with other flags more often than
by chance. Usual share as the 75 % quantile instead of the median caught fewer (12) and gave more
false ones.

A fixed score bound of 30 instead of 35 found 11 of 16 with the same false alarms; without
the boss bounds the pool's share was 3.4 %. The measure is only used on the healers being looked at, not to
clean the pool. On the healer page "usual" is the healer's share on the kills the browser has saved
(same raid with at least 3, otherwise the four weeks); on **Show healers** the night's other kills. A kill
where a healer held back doesn't count in any of the healers' four-week score.

### Is the pool too good?

Healing parses compare with every healer on the boss, also the weak ones. The pool's raids are all among
the roughly 1,000 cleanest kills (the execution ranking stops at page 20), so it leans towards good
raids. Checked with the healers' own healing parses (percentile among everyone of the same spec on the boss,
average 50 for all healers):

| | Healing parse, average | Score, average |
|---|---|---|
| The pool (the first 1,150 kills), 50 healer kills spread across specs | 55 (median 58) | 50 |
| Raids from the top of the execution ranking | 68 | |
| Raids from page 20 | 44 | |
| A guild raid, 7 healers over 193 kills | 55 | 52 |

The pool is 5 parse points above average. In the pool, healers with parse 0–24 score 25 on average and
those with 75–100 score 60, about 0.5 score points per parse point, so the lean pulls a typical healer
about 2 points down: small against the ±20 one kill swings. The guild raid's healers parse like the pool and
score 52, so the scale isn't pushed down for an ordinary guild. The extended pool is the same raids on more bosses, so the check
still holds.
