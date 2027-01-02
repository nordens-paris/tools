# Parse Mirror

**See what the best players do differently, and what it's worth in DPS.**

Parse Mirror takes a boss kill from Warcraft Logs and compares it with the best parses in your
spec on the same boss. WoWSims works out how much of the difference is gear, raid buffs,
kill length, adds, play and luck, and what you should fix first.

Made by Nordens Paris for **WoW Forever** (forever.warcraftlogs.com), with WoWSims Forever as
the sim: Hyjal Summit, Barrow Deeps and Onyxia. You're compared with the top 10 on the boss, or, for a boss nobody
has killed yet, with other logs of it or the sim of your own setup ([docs/forever.md](docs/forever.md)). The pictures
below are from the guild's Hyjal Summit raids of 10 and 30 December 2026.

**Supported specs:** Fury and Arms Warrior, Assassination, Combat and Subtlety Rogue, Enhancement
Shaman, Retribution Paladin, Feral Druid (cat), Elemental Shaman, Arcane, Fire and Frost Mage, Affliction, Demonology and Destruction Warlock, Shadow Priest, Balance Druid and Beast Mastery, Marksmanship and Survival Hunter with full analysis and sim. Every DPS spec is now ported to Forever.
**Healers:** Holy and Discipline Priest, Holy Paladin, Restoration Shaman and Restoration Druid,
compared with healers from well-played raids ([section 9](#9-healers)).
**Tanks:** Protection Warrior, Protection Paladin and bear, compared with tanks from well-played
raids ([section 10](#10-tanks)).

![The landing page](docs/images/01-landing.png)

---

## User guide

### 1. Type your name, or paste a log link

**By name:** type a guild character's name on the landing page (part of it is enough) and pick it from the list. You get
their recent raids: **All bosses** opens their raid ([section 8](#8-the-whole-raid)), a boss opens that kill, with its parse. For a character outside the
guild, type which EU guild they're in and pick them from its list. For someone without a guild, or outside EU, paste a link to a log they're in.

**By link:** open your log on Warcraft Logs, click your character, and copy the address. Paste it on the landing page and
press **Analyze**. What you get depends on the link:

| The link has | You get |
|---|---|
| `fight=` and `source=` | One kill compared with the top 10 (most of this guide), or for a healer or tank with players from well-played raids ([section 9](#9-healers), [10](#10-tanks)) |
| only `source=` | Your raid: DPS and parse on each boss ([section 8](#8-the-whole-raid)) |
| only the report | Every player on every boss ([section 8](#8-the-whole-raid)) |

The first analysis of a kill takes 10–30 seconds to fetch. Sims then run in your own browser
and take 10–40 seconds depending on the computer (the first time the sim is downloaded, 7 MB). Under the field are the guild's five newest raids and,
on your first visit, example kills to try.

### 2. Overview: what should I fix first?

![Overview](docs/images/02-overview.png)

At the top are the fight and your key numbers against the top 10's median: DPS with your parse next to it, kill time, item level, time spent
casting (or GCD use for melee) and **execution**, that is how well you played your own setup
(see [section 5](#5-sim-what-is-the-difference-worth)).

The **Boss** menu next to it switches to another boss in the same raid for the same player (kills
first, then wipes), so you can go through the bosses without pasting a new link. The arrows beside it go to the one before or after.
The player's name is a menu too, with everyone else on that boss: DPS, tanks and healers. It keeps the boss, and the tab if the other player has it.

The other tabs start with one line instead: your DPS, execution and parse, the boss menu, and a menu for who you're compared with.
The healer and tank pages do the same with their own key numbers.

If you died on the kill, a red bar under the header says so, and the line on the other tabs has it in short: when you died, how long you were dead and
how much of the kill that was, and when a resurrection brought you back. Your DPS counts the whole kill, so the time
you were dead pulls it down; **Time dead** in the DPS gap shows by how much. Execution, idle time, casts per minute, cast
efficiency and uptimes only count the time you were alive. The healer and tank pages show the same bar.

When the sims are done, a panel splits the difference between your DPS and the top 10's average into gear and consumes, cooldowns and weaves,
raid buffs, kill length, play and luck, the adds they hit on a boss with adds, hits taken for warriors, and time dead when someone died. Each has its own row: a bar to the
right is DPS they did more than you because of it, a bar to the left is DPS you did more, and **Together** is what it
adds up to. **Full breakdown** opens the Sim tab, where each player has a bar.

**Fix first** is the three changes worth most DPS, biggest first: the top 10's consumables when the sim measures a real
gain, the damage they do on adds, the ability they cast more often or on more targets than you, a warlock's missing Infernal
([section 4](#4-cooldowns-and-consumables)). A card says where its number is from: **DPS in the sim** is what the change adds,
**DPS behind** is how far the top 10 are ahead on it, in the logs or in how you played it (Play, [section 5](#5-sim-what-is-the-difference-worth)). They overlap, so they don't add up. What's worth under
2 % of your DPS is left out, and findings without a number fill what's left. Each links to the tab with the details. Missing enchants, the top 10's
talents, using your big cooldowns when they did, what they weave into the rotation (a warrior's Overpower, Rend and Hamstring) and Windfury Totem have
cards too, when the sim says they are worth it, and a line under the cards names what comes next.

A note above the DPS gap tells you when most of it is damage on adds, which is partly your raid's plan, and when the boss
takes more damage or none (Nythus, Gharalis).

**What the top 10 do differently** compares every ability straight from the logs, without a sim: casts a minute, targets per hit for
what hits several, DPS on adds, and DPS, you against their median, biggest difference first. The last column says what
to look at: fewer casts, fewer targets, or less damage per cast. Their gear and buffs are in the DPS, not in the casts. An ability few of
them use is there too, when you spend casts on it.

![Findings](docs/images/03-findings.png)

**What to look at** is every finding ranked by importance, with those of one kind (missing enchants, skipped
consumables, cooldown timing) in one line; the number in front is how many it covers. **Why the numbers differ**
(click to open) explains differences that aren't about your play, such as a longer kill or damage on adds.

### 3. Rotation

![Gaps between casts](docs/images/04-gaps.png)

**Gaps between casts** shows the whole fight for you and the top 10 on the same time axis: green is time where
you were casting, and the gaps are colored by whether the group had them too. Grey is time at least half the group
was idle in the same place (a mechanic or movement); red is the rest. Where they stopped for 2 seconds and you for 5,
2 are grey and 3 red. Time dead is hatched. Hover over a gap for "Shared: 8 of 10 had a gap here" or "Only you". "The same place" is the same
boss health, because phases and most mechanics happen at the same health, not the same second; on a fight where
the group's gaps line up better by time (mechanics on a clock), the same time. **Avoidable idle** is all your red
time, and for casters what it cost in DPS. Your longest gaps are listed under the chart.

![Casts per minute](docs/images/05-casts.png)

The tables show **cast efficiency** (casts of core abilities against the most possible),
**casts per minute** and **uptimes**. The grey bar is the top 10's range, the line their median, and
the dot you (green is good, red is worth a look). Hover over a bar for each player's numbers. Casts per minute
starts with what you're furthest behind on, and abilities the top 10 rarely use are folded away at the bottom.

### 4. Cooldowns and consumables

![Cooldowns](docs/images/13-cooldowns.png)

**Cooldown timing** shows each player's cooldowns as bars on their own fight. Cooldowns
used together share a bar. If you used your cooldowns well before the top 10 (instead of stacking them, often with
a potion and the execute phase) or well after them, that's also a finding. It counts only when it's so both in seconds and
as a share of the kill, since a longer kill moves everything back. Shaded green is when the boss took more damage, hatched when it couldn't be
damaged, and for melee the line under a row is Windfury Totem, with gaps where it was down or out of range.

**A warlock's Infernal** is checked too. If the top 10 summoned one on the boss and you didn't, a finding says how many
did and what it would have added to your DPS. That's measured from their logs: the landing,
and the damage their Infernals did per second, over your kill, less the casting time and mana it costs you if they summoned it in the fight. Inferno has a 1-hour
cooldown, so it's only something to fix when you used none within an hour of the pull, before or after. Otherwise a note says
which boss yours went to. One summoned just before a pull counts too: its cast isn't in the log, but the Infernal is.

![Consumables](docs/images/14-consumables.png)

**Consumables** shows per category what you used, what the top 10 used, and how many of them
used anything. The differences are at the top. **Partly** means you share an item with them but not one that most of them had too,
like a second elixir; the row names it. "Show every player's consumables" shows every player side
by side.

### 5. Sim: what is the difference worth?

The Sim tab runs WoWSims on your setup, in your own browser. It starts automatically, shows how
many sims are done, and the dot on the tab disappears when it's ready.

![Was it luck?](docs/images/06-luck.png)

**Was it luck?** compares your crits, misses, resists and procs with what the sim expects
for exactly your gear and buffs, and converts it to DPS. The best parses are almost always
lucky: rankings show each player's *best* kill out of many. **Chance alone** is how much
crits, misses and procs alone typically move DPS on a kill like yours: 95 % of kills fall within it. Per ability, the dot
is what you rolled and the ring what the sim expects; the line between them is green when it helped you.

![What-ifs](docs/images/07-whatif.png)

**What would change your DPS?** sims your character with one thing swapped at a time: the top 10's
consumables, their raid buffs, rank 1's gear, and all of it together. "What changed" shows exactly what
was swapped, so you know what to get. A mana potion of yours isn't traded for a damage potion. Consumables and raid buffs are only added; nothing you had is ever
removed. Some specs get a what-if of their own: a hunter who weaved melee gets **Full melee weave** (a swing after every
Auto Shot) and **No weaving**, and a warlock whose Demonic Sacrifice was missing gets **With Demonic Sacrifice**. Each what-if has a ± (e.g. "+120 DPS · ±25"): the 95 % interval from
the sim's own randomness. A what-if within its ± is grey, because it might as well be 0. When boss debuffs like Sunder Armor were up for only part of
your kill, **Debuffs up all fight** shows what the gaps cost you. That is mostly your raid's setup, not your play.

![Where the difference comes from](docs/images/08-difference.png)

**Where the DPS difference comes from** splits each top player's difference to you into parts that
add up exactly:

- **Gear & consumes** (blue): what their gear, talents and consumables are worth over yours, on your kill with your raid's buffs.
- **Cooldowns & weaves** (pink, only when it's a real number): what using the big cooldowns when they did adds in the sim over when you did,
  and for warriors the abilities they weave in and you don't. Yours to change.
- **Raid buffs** (teal): what their raid's buffs, totems and boss debuffs like Sunder Armor add over your raid's, each for as
  long as it was up. That's your raid's to change, not yours.
- **Kill length** (yellow): how much the length of their kill, in place of yours, changes the sim's number and, for warriors, how much of it was the execute phase. Short kills give higher DPS, because cooldowns cover more of the fight.
- **Adds** (orange, only when someone hit adds): what the adds they hit give in the sim over the ones you hit. The sims only have the
  adds a player hit, so adds you left alone count here; how well you hit the others is in Play. Whether you should have
  been on them can be your raid's plan.
- **Hits taken** (purple, only for warriors): what the rage from the hits they took (Thorns on the adds, boss AoE, swings), and
  the Enrages some of those started, add in the sim, minus the same for you. The sims get both at the times in the log.
  Taking more damage is a choice of yours or your raid's, so it's kept out of Play.
- **Time dead** (red, only when someone died): what your setup would have done while you were dead, minus the same for
  them. It goes by when in the kill the players who lived did their damage, so a warrior who dies before the execute
  phase isn't held against the sim's Executes. With fewer than three of them to go by, as when you compare with your own
  sim, it's just the share of the time.
- **Play** (green): how much more of their setup's simmed DPS they got out of it than you, with luck
  and time dead removed. A green bar to the left means you played your setup better than they played theirs.
- **Luck** (hatched): their luck minus yours.

The sim's numbers are scaled by how much of their simmed DPS the median top player got out of it
without luck, so a sim that hits a bit high or low for everyone doesn't count as play. With fewer than three players to
compare with nothing is scaled, and execution is against your own sim.

Bars to the right of "You" are reasons they did more; to the left reasons they did
less. The thin vertical line is the real difference. Click one of the boxes to
highlight that part. The boxes also have a ±: how much of the number can be the sim's noise and the uncertainty
in the luck numbers. A box within its ± is grey.

![Play by ability](docs/images/34-play-ability.png)

**Play by ability** (expand under the differences) splits the Play box per ability. For each ability
two small plots: how many casts you got of it, and how hard each cast hit, both as a share of
the sim of your own setup (100 % = like the sim, luck subtracted). The dot is you, the ring the group's
average and the band their lowest to highest, so you can see what's normal. The last column
is what the difference is worth in DPS (+ = the group got more out of it), and the rows plus "Other"
add up to the Play box. If one ability costs at least 3 % of your DPS, it's also in
**Fix first**, e.g. "Bloodthirst: 120 DPS behind the top 10".

![Execution](docs/images/09-execution.png)

The **Execution** view shows how much of their own setup's simmed DPS each player got out of
it. 100 % is the median; 105 % means 5 % more out of the same setup. The ring is the real result,
the dot is with luck removed.

### 6. Gear and hit

![Hit](docs/images/10-hit.png)

**Hit chance** is hit from gear plus talents, against the hit cap
for a raid boss. Under the cap costs misses; far over is rating that could have been other stats.

![Gear](docs/images/11-gear.png)

**Gear** shows the slots where you differ from the most popular item among the top 10: first the ones that only need
an enchant, then the different items. What you share with them is folded into one row of icons; click it for the list.
Slots where no two of them wear the same are folded too, under **No common choice**.
Hover over an item for the Wowhead tooltip. Missing enchants are also findings.

### 7. Compare with "Same gear, a step ahead"

![Same gear, a step ahead](docs/images/15-peers.png)

The top 10 often have much better gear and a lot of luck. Choose **Same gear, a step ahead** to
see players with about your item level instead (±1, wider only if there are too few), whose kill parses slightly
better than yours today and beat your DPS. Every tab switches to that group, and the words switch to "peers".
It's easier to copy and less shaped by luck.

![Players](docs/images/12-players.png)

**Players** shows who you're compared with: DPS (with Power Infusion marked), hit, kill time,
item level, talents and a link to each log. Click a name to open their kill here.

### 8. The whole raid

![Your raid](docs/images/16-raid.png)

With a link with only `source=` you get **your raid**:

- **Key numbers:** median parse (and the change from your previous kills of each boss), DPS as a percentage of
  the top 10, your place in the raid among the DPS, and how many kills you were fully prepared for.
- **Gear check** on one line: missing enchants and hit under the cap.
- **Boss kills:** DPS against the top 10's median, your place among the raid's DPS and among its melee or ranged, parse with ▲/▼ against your previous kill
  of the boss (hover for the previous kill and your best parse), and consumables as icons,
  red if something was missing. Click a boss for the full comparison; **Log** opens it on Warcraft Logs.
- **Next to your raid:** your DPS next to the raid's others of the same class (or the raid's top three
  with the same kind of damage, if you're the only one), as a difference per boss.
- **Your raid setup:** your own uptime of the raid buffs that raise your damage (Battle Shout, Leader of the
  Pack or Moonkin Aura, blessings…; for hunters Trueshot Aura, not Battle Shout or Blessing of Might) and of the
  boss debuffs that raise exactly your damage. In WoW Forever buffs and totems reach the whole raid, so a gap is a
  missing class, a late rebuff or being out of an aura's range: the raid's setup, not your play.

![Progress](docs/images/17-progress.png)

**Progress over time** shows your parses on each boss in the raid tier, kill by kill, and the median of each raid night. Healers see
their healing parses. Click a dot, or the latest parse, to open that kill.

![Everyone in the raid](docs/images/18-guild.png)

**Everyone in this raid** (or a plain report link) is an officer report for the whole raid:

- **Everyone, every boss:** each player's median parse and the parse per kill. A red dot means missing flask, food or
  oil, or the wrong flask; a yellow dot that only an elixir for their spec was missing. The menu switches to DPS per kill (used by itself when Warcraft Logs has no parses), or to consumables as icons:
  everything at once, or only flask & elixirs, food, weapon oil/stone, scrolls or potions & runes.
  A red cell is something that was missing (for potions: a DPS player without), yellow only an elixir.
  Click a boss to see who did best there (who misses most, in the consumable views), **Player** for alphabetical order, and again to turn it round.
  **Export CSV** follows the order.
- The tiles at the top lead to what they count, and a name in the gear check opens that player's raid. Players who only lack a
  shoulder enchant are folded into one line and aren't counted.
- **Raid buffs** and debuffs that were on target on every kill are folded into one line; click it to see them.
- **Debuffs on the boss:** uptime per kill for the debuffs the raid can bring: those that raise everyone's damage
  (Sunder/Expose Armor, Faerie Fire or Curse of Recklessness, Curse of the Elements, the Judgements, Hunter's Mark),
  so gaps cost the whole raid, and Thunder Clap and Demoralizing Shout, which cut the damage the tanks take. Debuffs
  that share a slot in WoW Forever are one row with the time any of them was up: Faerie Fire and Curse of
  Recklessness can both be up but only one works, and Demoralizing Shout, Demoralizing Roar and Hex of Weakness lower
  the boss's attack power alike. Improved Shadow Bolt, Shadow Weaving, Improved Scorch and Winter's Chill raise only
  their own caster's damage in WoW Forever, so they aren't listed. Low on every debuff for one boss usually means the
  boss couldn't be attacked for part of the fight.
- **Raid buffs:** coverage per kill for each raid buff someone in the raid can bring: the share of the players it
  helps that had it, times the share of the kill (Battle Shout and Blessing of Might count over melee DPS and tanks,
  as they give only melee attack power, Arcane Intellect over mana users, Mark of the Wild over everyone). Leader of
  the Pack and Moonkin Aura give the whole raid the same crit, so they're one row: the time either was up. Battle
  Shout and the crit auras show in the log only when they change (a buff someone had at the pull and kept has no
  event), so a player with none of their events counts as covered when a warrior, feral or moonkin was in the kill;
  an expiry, a death or a late rebuff still shows as a gap. For Battle Shout the rest of the log can show that such a
  player didn't have it, and **range** under a number means a shout was cast but didn't reach everyone; hover it for which
  one. **On the warrior** is how much of the kill the warrior had their own shout. Trueshot Aura gives only ranged attack power, so it's on
  each hunter's own analysis, under the same rule. WoW Forever's log loses the long class buffs, so Arcane
  Intellect, Fortitude, Mark of the Wild and the blessings are marked **assumed**: up all fight when a mage, priest,
  druid or paladin was in the kill, one blessing per paladin (Kings, then Might or Wisdom by role). Totems
  are on the Recap tab.
- **Potions:** drunk during the kill, or just before the pull: Warcraft Logs has no events before the pull, but a
  potion's buff in the player's auras at the pull counts, marked "(pre-pull)".
- **Gear check:** missing enchants and hit under the cap (for the
  supported specs) from each player's latest kill, for DPS players the latest they played as DPS.

All of it can be exported as CSV, with semicolons and decimal commas for Danish Excel.

The **Recap** tab at the top is the short version, for officers after the raid:

- **Key numbers:** boss kills, kills without a death, the share of pulls where players were fully prepared, and players
  with an enchant missing.
- **Boss kills:** how long each fight took, a bar from pull to kill with a mark where players died (a number
  when several died close together), and everyone's first death with its time. A hunter's Feign Death isn't a death.
  Click a boss for everyone on that kill: parse, DPS, death, consumables and what was missing, and the raid buffs and debuffs that were low.
- **Biggest raid gaps:** up to three boss debuffs and two raid buffs that were low, with every kill. A kill only counts when
  someone there could bring it (one paladin isn't expected to keep up two judgements).
- **Totems:** how much of each kill each one stood, and how much of it the players it helps had it. Windfury is read from its extra attacks, Strength of
  Earth and Grace of Air from the stats on everyone's casts, Mana Spring and Healing Stream from their ticks. Mana Tide has a long cooldown, so it shows how often it was used (2×). The others only show as casts, so
  their number is the least they stood (≥).
- **Consumables at the pull:** who lacked a flask, food, weapon oil or an elixir for the spec they played on the kill. A flask and
  elixirs stack in WoW Forever, so one doesn't stand in for the other. Elixirs hardly anyone drinks aren't asked for. Strength
  (an elixir or Juju Power) and Agility (the Mongoose) are listed by themselves. A hunter with Distilled Wisdom or
  Supreme Power is listed with the wrong flask; it should be Natural Aggression.
- **Potions and runes:** on how many kills each player had one, and which ones they used. Thistle Tea, healthstones, mana gems,
  tubers and explosives are listed too, but don't count as a potion.
- **Enchants:** who lacked what. Click a name for their raid. Shoulder enchants are left out.

**Copy for Discord** copies the same content as text. Something more than four players lacked is a number there instead of a
list of names.

![Debuffs and gear check](docs/images/19-debuffs-gear.png)

### 9. Healers

![Healer overview](docs/images/21-healer.png)

Warcraft Logs' healing parse only measures how much you healed. That depends mostly on the raid around
you: with fewer healers or weak fellow healers there's more to heal. If you paste a kill where you
healed, you get a comparison instead that only judges what you decide yourself.

**Who you're compared with.** Five healers with the same spec and the same assignment (mostly tanks, mostly raid
or both), found in *well-played* raids: Warcraft Logs' execution ranking (cleanest kill:
little damage, few deaths) and speed ranking (fastest) for the boss. The raid must have the same number of
healers as yours and about the same damage per healer, and the healer must parse at least middling over their
kills in the tier (a great many healers parse low, so middling is already steady). The label at the top
says how close the match is: **Close match**, **Looser match** (±1 healer or ±40 % damage) or
**Closest assignment** (too few with exactly your assignment, so the nearest; it says how many do have it). When nobody
of your spec is found on the boss, which happens to Discipline Priests, you get healers from the raid's nearest bosses, marked
**Other bosses**, and only potions, cooldowns, cancelled casts and upkeep are judged. If that fails too, you're compared with the other healers of your
spec in the same kill, marked **Your own kill**: the same raid and fight, but often only one or two healers.

**What's rated, and what's only context.** Healing per mana (over the mana you spent on heals; also per spell), overheal you
chose yourself, potions, runes and cooldowns, time under 10 % mana, time spent casting, time lost to cancelled casts, time without
casting while someone you heal was under 70 %, reaction time, the share of drops below 50 % you answered, saves and preheals on tanks
(from five on a kill) are compared. Times are shares of the fight (and saves per minute), and the peers' potions and cooldowns are scaled to your kill's length, because their kills are shorter or
longer than yours. HPS, share of the raid's healing, total overheal, mana left, mana spent on dispels and totems, and how many players had your
Rejuvenation, Renew or Riptide at a time are only context, because
they depend on the raid. Missing potions only count against you if you were under 40 % mana at some point, and cooldowns only if you have the
talent. When the boss stops the whole raid (Sonya, Del'lynar, Gharalis), that time isn't idle. On Well of Sorrow casts are free, so nothing about mana
is judged there. At the top are also the raid's number of healers and damage per healer next to
yours.

**Healer score.** At the top of Overview, and meant to replace the healing parse: it reads like one and has Warcraft
Logs' colors, but it's about how you heal. An 84 means the kill was better than 84 % of the kills by healers of your spec
in other raids, after subtracting what the raid decides for you (damage per healer, number of healers,
kill time and share on tanks). It's built from four habits (healing per mana,
overheal by own choice, idle while someone is low, reaction time) and HPS for your situation, half each (with two healers HPS is
a quarter, since what one heals the other can't), each
as a percentile among 1,803 healer kills from other raids (every boss in Hyjal Summit, Barrow Deeps and Onyxia's Lair)
and corrected for the boss (The Restoration of Ala'ro is easy to look good on, Kathris the Haunted hard).
One kill is a rough picture, so the score
is also shown over **the last four weeks** up to the raid: your ranked
healing kills are found with one call, and **Score N more kills** fetches the ones you haven't seen before (about
10 calls per kill on your key). The browser stores them, so each kill is fetched once, and a kill fetched
for one healer counts for every healer in it. The score measures how you heal, not who saved
the raid; why is in [healer-score.md](docs/healer-score.md).

**The tabs:**

- **Overview:** Fix first, other findings, who you're compared with, and every number against peers, with what
  you're behind on first. If nobody could be found to compare you with, you see just your own numbers, and there's no Peers tab.
- **Mana:** the mana curve against the peers' median and range (stretched to the same length), when you used cooldowns
  and potions and with how much mana, and where the mana came from.
- **Spells:** casts per minute, share of your healing, healing per mana and overheal per spell, against peers, and each rank on
  its own if you cast more than one. Under it, overheal split into five causes. Only **your choice** is yours: the heal was already bigger
  than the missing health when you started casting (or when an instant landed). A heal over time is judged by all it had in it. Other healers who
  got there first, Chain Heal bounces, HoT ticks on full health and procs (Prayer of Mending, Earth Shield)
  are counted separately.
- **Response:** reaction (from a drop to a heal, shield or heal over time you started after it), drops answered, saves, idle and cancelled casts. A cancelled cast where the player was already
  topped up is marked as probably deliberate (it saves mana). Under it, each death with HP over the last seconds, the damage and what each healer cast. **Burst**
  (from 60 %+ in one hit) and **fast** (under 2 seconds below 50 %) nobody could reach; only **time to
  save** says something about the healing, and about all the healers together. A healer who was dead at the time is marked, and so are abilities on a timer.
- **Peers:** the five healers, their raid (placement, healers, damage per healer, deaths) and links
  to their logs.

![Mana](docs/images/22-healer-mana.png)

![Overheal](docs/images/23-healer-overheal.png)

![Deaths](docs/images/24-healer-deaths.png)

**The raid pages:** a healer's own raid shows healing per mana, overheal, mana left, potions and
idle per boss, and what you had at the pull: in the reference raids, healers without a flask score about 10 points
lower than those with one on the same kill, and the same goes for food and for a weapon oil. After you open two or more kills, **What comes back all evening** lists the advice they have in common. On **Everyone in this raid**, **Show healers** fetches every healer on every boss, with their healer scores first
(it takes a little while the first time).

![Healers in the raid](docs/images/25-healers.png)

**Good to know about healers:** Forever logs health as points with the max, so max health is read
from the log (older logs had percentages, and max health was worked out from big hits or stamina, ±7 %). A cast in progress has no target in the log, so a cancelled cast can't be
judged with certainty. WoWSims can't sim healers, so there are no what-ifs. The first healer analysis
of a kill fetches about 50–60 calls from Warcraft Logs; after that most is shared through the cache. That's why
the healer and tank pages on the hosted site need your own Warcraft Logs key (**API key** at the top
right); it stays in your browser. With the key your browser fetches and computes the healer and
tank pages itself directly from Warcraft Logs, which is much faster than the hosted site's small
server; the DPS pages are still computed on the server.

### 10. Tanks

![Tank overview](docs/images/26-tank.png)

Tank parses on Warcraft Logs only measure DPS, and that rewards tanks in DPS gear and the wrong stance.
If you paste a kill where you tanked, you're compared instead with tanks of the same class and role
(main tank or off-tank, from your share of the boss's hits) from well-played raids with as
many tanks and a kill time close to yours, who didn't die. Tank parses aren't used to pick them. Peers who tanked
another enemy than you (you had the adds, they had the boss) only count for gear and cooldowns.

**What's rated:**

- **Survival and gear:** effective health (health ÷ (1 − armor reduction) against a level 63 boss), armor,
  health (from the log, raid buffs and form included), Stoneshield potions (effective health is without their armor, and without the 25% from a healer's crit), avoided hits, and whether you're crit immune
  (defense and Anticipation against the boss's 5.6 %: 440 defense). A warrior is crit immune with Shield Block up,
  so for warriors crits while Shield Block was down count, not defense from gear. A bear's or paladin's crits are
  context, as nothing they press surely stops them. The Survival tab shows how much of your
  gear's stats goes to survival rather than threat.
- **The boss's hits:** how each hit landed: crit, crushing blow, hit, block, parry, dodge, miss.
  Crushing blows hit for 150 %. A warrior with Shield Block up can't get them, a paladin with Holy Shield up gets fewer
  (none only with enough miss, dodge, parry and block), and bears always get some (some bosses don't crush at all).
- **Active mitigation:** not just Holy Shield/Shield Block uptime, but the share of hits that landed
  while it was up, and how many crushing blows came while it was down. A warrior who never used Shield Block has it at 0 %.
  **Down but ready** is the share of hits it could have been up for: off cooldown and, for Shield Block, with 10 or more
  rage. For a warrior the page also counts the Sunder Armor cast on five fresh stacks meanwhile. Also stance/form
  (rated for main tanks, over the hits they took), and debuffs on the boss (Demoralizing Shout/Roar, Thunder Clap: from anyone in the raid;
  Lacerate: your own), not on its adds.
- **Threat:** threat per second on the enemy you tanked (adds are context) and in the first 5, 10 and 20 seconds, computed with WoWSims' threat values
  (stance, form, talents and Righteous Fury included; rage, mana and your own heals count, as in WoWSims Forever).
  All three tank specs use WoWSims Forever's values. The log often doesn't say whether a paladin had Righteous Fury up;
  then it counts as up, and the page says so.
- **What you cast:** casts per minute of each ability next to the peers', and how much of your global cooldowns you
  used. When your threat is low, the advice names the abilities behind it.
- **Opener:** threat in the first 10 seconds from the pull is what the DPS can open on. The page also shows
  when your first attack landed, and when the boss first hit you, next to
  the peers: if they started earlier (e.g. with the raid stacked on the boss, or Feral Charge,
  Charge or a Judgement from range), it says so. The rest is measured over 10 seconds from your
  first attack, action by action. Bad luck is attacks missed, dodged or parried beyond your
  own rate for the rest of the fight (your hit and expertise) and fewer crits than your own crit rate, each
  counted at the threat the ability usually gives; good luck counts the other way. If your opener is weak, the
  difference to the peers is split into a later start, bad luck (next to the peers' luck) and the rest, rotation and
  gear (global cooldowns used, abilities most peers opened with). For a warrior the page also shows how long after your
  first attack the enemy had five Sunder Armor and who cast them, with a finding when it took clearly longer than usual for a tank who
  casts as many of the five (about 15 seconds for all five, 6 with help): early
  Sunder Armor is worth more to the raid than your own threat. Low threat with five in time isn't held
  against you if the boss turned on nobody but a tank. Off-tanks aren't judged here
  (their opener depends on when the boss came to them).
- **Cooldowns:** defensive cooldowns and potions with your health at the time, and threat you dropped yourself
  (Divine Shield or Blessing of Protection on yourself).

Damage taken per second and how hard the boss hits are context: the boss, the healers and your role decide that.

A bear off-tanking adds often has the cat's "Druid-Feral" icon in the log; if it took a fifth of the raid's melee
and was in bear form longer than in Cat Form, it counts as a tank on the raid and tank pages.

**The tabs:** Overview, Survival, Threat, Sim and Peers. Survival has your effective health and gear, how the boss's swings landed, your
mitigation and your cooldowns; links to the tabs these used to be still open it at the right part. For the swings, warm colours are the
ones that hurt (crit, crushing, hit) and cool ones those you blocked or avoided.

![The boss's hits](docs/images/27-tank-swings.png)

![Threat](docs/images/28-tank-threat.png)

![Opener](docs/images/30-tank-opener.png)

**Tank sims (the Sim tab):** you and your peers are each simmed with their own
gear, talents and raid buffs, while tanking the boss with WoWSims' tank rotation. Retaliation, Recklessness, Death
Wish, Shield Wall, Last Stand, Templar's Bulwark, Barkskin and Frenzied Regeneration are used when you used them,
otherwise never; a paladin who kept
Seal of Righteousness instead of Seal of Fury is simmed with it. The boss hits as in your raid: the time between its hits on
the raid's main tank (the median, so parry haste doesn't count twice; two weapons are found automatically) and its
average hit before armor, worked back to WoWSims' numbers. It hits each tank as many times as it did in their kill, and
has its phases (Gharalis out of reach, Nythus taking double damage). A boss that hit your tanks too few times is read
from the peers' kills too. The tab shows:

- **Threat against what your gear can do:** your threat on the boss while you were alive ÷ the sim's, and that held up against the peers'
  median (100 % = like the peers). The sim is a perfect player, so most are under 100 %; the comparison
  with the peers removes what the sim gets wrong for everyone. The same for the opener, simmed with the debuffs that
  were on the boss in those ten seconds. A warrior's simmed opener casts Sunder Armor when you did and spends the rest of
  its time perfectly, so putting them up doesn't count against you. Ten seconds are short: a lucky opener can beat the sim.
- **Damage taken from the boss's melee:** per second while you tanked it, next to the sim, which keeps
  active mitigation up all the time, has the raid's debuffs as long as they were up, and is healed as you were in the log. If you clearly take more than the sim,
  it points to mitigation that was down, crushing blows or, for a warrior or bear, their own debuffs not kept up.
- **Your setup with a peer's gear:** threat and damage taken with the gear from the peer with the most effective
  health and the one with the most threat, so you can see what's being traded.

![Tank sim](docs/images/31-tank-sim.png)

**The raid pages:** a tank's own raid shows effective health, avoided hits, crushing blows, threat and
opening threat per boss. Once you've opened two or more of the kills, **What comes back all evening** shows what they have in
common, like Shield Block below your peers on 4 of 8. On **Everyone in this raid**, **Show tanks** fetches every tank on every boss.

![Tanks in the raid](docs/images/29-tanks.png)

**Good to know about tanks:** Warcraft Logs' API has no threat numbers, so threat is computed from your
damage and your abilities. Combatant info has armor from the pull (before a bear shifts form), so armor is taken
from the hits during the fight. Who the boss hits other than tanks includes mechanics (a boss that fixates or throws a player).
The first tank analysis of a kill fetches about 30–100 calls, and the Sim tab about 10 more per tank
(gear and buffs for the sim) the first time. Tank sims only sim the boss's melee, not its other abilities,
and items WoWSims doesn't know are left out and named under the tab.

### 11. Share and save

- Every view has its own address, so you can share a link on Discord, and the back button works.
  `&vs=peers` picks "Same gear, a step ahead", `&tab=Sim` opens a specific tab.
- If a page can't be made, it says why, and when Warcraft Logs opens again if it's had too many lookups. You can try again, go back or open
  one of the guild's latest raids.
- The landing page offers to continue where you left off, right under the search field, with the characters you opened last below it.
- **API key** at the top right shows the usage of the Warcraft Logs quota, and lets you use your own
  key if the server's is used up. Your key is only stored in your browser and only sent with your own
  requests; the server never stores or logs it.
- The site opens in the dark theme. The sun switches to the light one, until you close the tab.

### 12. What each class is checked for

Every DPS spec gets the same: casts per minute, cast efficiency on core abilities, cooldowns and
their timing, buffs and own debuffs on the boss, consumables, gear and hit, luck and sims. Below is what's
particular to each class, and what the sim assumes. Every DPS spec is ported to Forever:

| Class | Specs | Particular |
|---|---|---|
| Warrior | Fury, Arms | Rage from damage taken (standing in boss AoE is a strategy), which the sims replay from the log with the Enrages it started. Recklessness, Death Wish and Retaliation are simmed at your own times, or not at all if you didn't use them. Fury: APL by weapon (two one-handers or a two-hander). Arms: Mortal Strike, Slam, Overpower, Rend and Spearing Strike in Battle Stance. Sunder Armor, Hamstring and stance dance are only simmed if you did them more than in passing. Weapon skill is shown (race and gear count). The sim starts with the rage you had at the pull (from the log's rage graph; 0 if you had waited). If you took at least a third of the boss's melee damage, the page says you tanked, and doesn't judge your rotation. |
| Warlock | Affliction, Demonology, Destruction | The sim's build is picked from your talents: Affliction with Wrack (or SM/Ruin without), Demonology with Searing Pain (Fire Brand) or Shadow Bolt (Shadow Brand), or Destruction (Incinerate, Conflagrate, Shadowburn). Your demon, Demon Armor and your curse (Elements, Recklessness or Weakness) come from the log. The log almost never shows Demonic Sacrifice, so with the talent you're simmed with the build's sacrifice (Imp for Affliction and Shadow Brand, Succubus for Fire Brand), unless your DoTs ticked about 13 % smaller than on your other boss fights in the log with the same consumables: then it's a finding and a what-if; Banes are cast by the rotation, Bane of Doom only when the fight is long enough for it to tick. An Imp that did no damage (phase shift for Blood Pact) isn't counted as out. Suppression gives 1 % hit per rank. Your Infernal comes in the sim when you summoned it, and a missing one is a finding with its DPS measured from the top 10's logs. |
| Mage | Arcane, Fire, Frost | The sim's rotation is picked from your talents: Arcane (Arcane Wrath, Missile Barrage, Arcane Blast), Arcane with Fire fill (Pyroblast on Heating Up), Fire (Scorch to five stacks, Fire Blast, Fireball), Frostfire Bolt if you cast it from a Fire or Arcane build, or Frost (Frostbolt, Cone of Cold on Winter's Chill, Ice Lance, Ice Barrier for Frigid Power) when Frost is your deepest tree, Frostfire Bolt or not. Your armor comes from the log; Arcane Power and Combustion are used when you used them. Arcane Missiles is logged as one cast per missile and counted as one cast per channel. The hit cap is 17 % against a raid boss; Precision gives 2 % per rank. |
| Priest | Shadow | The sim's rotation: Shadow Word: Pain and Devouring Plague kept up, Mind Blast and Shadow Word: Death on cooldown, Starshards when it beats Mind Flay, Inner Focus with Mind Flay, Mind Flay clipped after the third tick. Adds get Shadow Word: Pain. The sim doesn't cast Vampiric Embrace (it heals the party). Your race's own spells (Elune's Light, Eureka!, Shadowguard) are used when you have them. Shadow Focus gives 1 % Shadow hit per rank. |
| Shaman | Enhancement, Elemental | Enhancement: the sim's rotation: Stormstrike, Flame Shock, Earth Shock, Lightning Bolt at five Maelstrom Weapon stacks and Fire Nova. The sim drops Windfury, Strength of Earth, Mana Spring and Magma Totem itself, so other shamans' totems of those kinds don't count on top, and it keeps Water Shield up. Your imbue is found from your damage (Windfury Weapon when the log doesn't show one). Rage of the Farseer is used when you used it. Elemental: the sim's rotation with Flame Shock kept up, Lightning Mastery (Forever's Elemental Mastery) at your own time, Chain Lightning outside Lightning Mastery, otherwise Lightning Bolt, and Searing Totem kept down; Mana Tide under half mana when you have the talent. Both specs drop Strength of Earth, Windfury and Mana Spring Totem themselves, so other shamans' totems of those kinds don't count on top. Tidal Focus gives 1 % hit per rank. |
| Druid | Feral, Balance | Feral: the sim's adaptive cat rotation: Shred (or Claw), Rake, Rip, Ferocious Bite with Predatory Discipline and Shifting Power, opening from Prowl. Faerie Fire is only kept up if you cast it, and Innervate only if you cast it on yourself. A cat's weapon skill follows level, so weapon skill from gear doesn't count in the hit check; Nature's Reach gives 2 % hit per rank. Bears have the same "Druid-Feral" icon in the log: if you were in bear form longer than in Cat Form, you get the tank page. Balance: the sim's rotation with Moonfire and Insect Swarm kept up, Starfire while Eclipse has charges and otherwise Wrath. Innervate goes where yours went in the log: on yourself, or on someone else, so you only get Dreamstate's share. The hit cap is 17 %; Nature's Reach gives 2 % per rank. |
| Paladin | Retribution | The sim's rotation is picked from your talents: Unsealed Wrath, twisting Seal of Command and Seal of Righteousness on Echo stacks; Holy Shock with that talent; Seal of Fury in the twist if you cast it. The judgement you kept on the boss for the raid, and your aura, come from the log. Which seal and which judgement you kept up isn't compared with others' (it follows build and raid assignment). |
| Rogue | Assassination, Combat, Subtlety | One APL from WoWSims Forever, which picks Mutilate, Hemorrhage or Sinister Strike from your talents. Poisons are found from your damage (Instant Poison VI, Deadly Poison IV) and sit next to stones and oils; the log doesn't say which hand, so with two, Instant goes on the main hand and Deadly on the off hand. Slice and Dice, Backstab, your own Expose Armor, an opener from stealth, Ambush and Vanish are only simmed if you used them more than in passing; Adrenaline Rush and Blade Flurry when you used them. Weapon Expertise counts in the boss's dodge. |
| Hunter | Beast Mastery, Marksmanship, Survival | The sim's turret at range (with Summon Hawk first if you called hawks), its weave if you walked in for melee swings between Auto Shots, or its melee rotation with Raptor Strike, Mongoose Bite and Strider Kick if you stayed in melee. A weaver weaves as often as in the log: the share of your Auto Shots followed by a melee swing (or Raptor Strike). Weavers get two what-ifs: **Full melee weave** (a swing after every Auto Shot) and **No weaving** (the turret). Aimed Shot, Arcane Shot, Multi-Shot, Sniper Shot and Summon Hawk are only simmed if you used them, the shots more than in passing; Rapid Fire and Bestial Wrath when you used them. The pet's family comes from its abilities, and how long it attacked goes into the sim. Arrows and quiver aren't in the log: Thorium Headed Arrow and Ancient Sinew Wrapped Lamina are assumed. The hit cap is 8 %; Surefooted gives 1 % per rank. |

![A hunter with a pet](docs/images/32-hunter.png)

The pet's abilities have their own line in the luck table ("Pet: Kill Command"); trinket creatures and Snake
Trap count in your damage, but aren't compared with the sim.

![Luck with a pet](docs/images/33-hunter-luck.png)

If the log only has the class next to the player ("Shaman", "Druid"), the talents decide the spec. Hit
over the cap (8 %) is called waste; with dual wield only over about 27 %, because the white swings miss
19 % more.

The sim doesn't hit every spec equally precisely; see [sim-accuracy.md](docs/sim-accuracy.md) and the known gaps in
[forever.md](docs/forever.md#known-gaps). On WoW Forever's raids the top 10 of most specs do about 80–100 % of their sim on a
single-target boss; hunters lose Auto Shots to moving that the turret sim doesn't, and WoWSims' mages regain less mana
while casting than the log shows. Execution is always read against the top 10's median, so an offset that hits
everyone alike doesn't count against you.

### Good to know

- Bosses with adds: every sim fights the adds its player hit, each from their first hit on it to their last, and
  switches to its AoE spells (Blizzard, Multi-Shot, Whirlwind...) while three or more targets are up. The sims of
  Rogues, Feral druids and Retribution paladins have no AoE and stay on the boss, and the page
  says so. Fire mages get Flamestrike, Blast Wave and Arcane Explosion, each if they cast it in the log, and Arcane mages Arcane Explosion. Shadow priests put Shadow Word: Pain on the adds. Warlocks Hellfire them if they cast Hellfire in the log;
  Affliction with Wrack keeps its DoTs on the boss, SM/Ruin puts them on the adds too. Pauses, when the boss can't be hit, are only simmed on Gharalis.
- Several bosses at once (Council of Thorns, Time-Lost Battalion, Khalith...): the sim's boss is the one you did most of your damage to at each moment, and the
  others you hit are extra targets. Each has the armor and debuffs it had in the log, so being sent to a boss without the raid's debuffs doesn't count against you.
- On Nythus and Gharalis the sims have the times the boss takes more damage, and on Onyxia the fear.
- Windfury Totem has no buff in the logs, so when you had it is read from its extra attacks: down when the whole raid's stop, out of range when only
  yours do. Strength of Earth and Grace of Air are read from the attack power and armor on everyone's casts, and Mana Spring from its mana ticks.
- Self-buffs (Demon Armor, Shadowform, Mage Armor) aren't in the logs and are therefore assumed, and so
  are the long class buffs and Demonic Sacrifice, which WoW Forever's log loses. What the sim got is under "How the
  sim was set up" at the bottom of the Sim tab.
- Warcraft Logs ranks adds' damage on some bosses, and so does Parse Mirror. The Rotation tab compares your damage on
  adds with the top 10's, and the spells that did it; when they did clearly more, a finding names their AoE spells
  against yours ("Blizzard on the adds").
- The interface is in English, because game and spell names are English in the logs.

---

## Run it yourself

**Just want to use it on your Windows pc?** Follow the [install guide](docs/install.md): download, double-click,
paste a key and a client from Warcraft Logs. No technical know-how needed.

Sims run in the visitor's browser (WoWSims as WebAssembly), so the server is small and can be hosted
for free. Details, and how to host the site for free on Render, are in [docs/operations.md](docs/operations.md).

1. Node.js 22.9+. `npm install`
2. Copy `.env.example` to `.env` and fill in a Warcraft Logs **v1** key, and a **v2** client (`WCL_CLIENT_ID`,
   `WCL_CLIENT_SECRET`, from forever.warcraftlogs.com/api/clients) for rankings and parses: WoW Forever only has
   them in v2. The Windows package asks for both.
3. If `web/public/sim/wowsim.wasm.gz` is missing (e.g. in the guild's repo), download it from
   [Releases](https://github.com/nordens-paris/tools/releases?q=parse-mirror&expanded=true) or
   build it ([docs/operations.md](docs/operations.md#the-sim)).
4. `npm run dev` and open http://localhost:5173

The server can only be reached from your own pc as long as `API_PORT` is in `.env`. `npm test` runs the tests.

**Network:** the server fetches logs from Warcraft Logs and, when the log doesn't show the race, the player's race from
Blizzard's official WoW Forever armory, and the browser
fetches icons from Warcraft Logs and Wowhead. Nothing clicks or automates anything in the game, and nothing is sent
anywhere else. Maintained by Darkfade.

## Documentation

| Document | Contents |
|---|---|
| [docs/install.md](docs/install.md) | Installing Parse Mirror on a Windows pc, step by step, keys included |
| [docs/operations.md](docs/operations.md) | Installation, setup and free hosting (Render step by step) |
| [CHANGELOG.md](CHANGELOG.md) | Everything that changed, version by version |
| [docs/architecture.md](docs/architecture.md) | How it fits together: Warcraft Logs client, analysis, sim, web |
| [docs/sim-accuracy.md](docs/sim-accuracy.md) | How well the sim fits, what's been fixed, known limits |
| [docs/new-spec.md](docs/new-spec.md) | How to add a new spec |
| [docs/forever.md](docs/forever.md) | WoW Forever: what's particular, what's ported, and the raid checklist |
| [docs/healer-score.md](docs/healer-score.md) | How the healer score was built and tested |
| [docs/developer-tools.md](docs/developer-tools.md) | Dev scripts, incl. the ones that take the screenshots here |

## Sources and license

Data from [Warcraft Logs](https://www.warcraftlogs.com). Race from Blizzard's
[WoW Forever armory](https://worldofwarcraft.blizzard.com/en-us/forever/us/armory/). Sims, item data and rotations from
[WoWSims Forever](https://github.com/wowsims/forever) (MIT). Tooltips from Wowhead. The screenshots
use public logs from the guild's own raids.
