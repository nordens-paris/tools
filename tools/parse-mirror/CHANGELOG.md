# Changes in Parse Mirror

Everything that changed in the tool, newest first. Every change that reaches `main` gets its own
version number here and in `package.json`, so the number at the bottom of the page shows what you're running. The third
number is a small update, the second a bigger one with new content.

The website follows `main` and always has the newest version. The Windows package only updates when a
version is released under
[Releases](https://github.com/nordens-paris/tools/releases?q=parse-mirror&expanded=true); those are
marked with **Windows package** here.

## v0.9.46 (2 January 2027) · Windows package

From a new review of every page, on a computer, a tablet and a phone.

**New**

- **Click a boss on Recap** to see everyone on that kill: parse, DPS, when they died, what they had at the pull, what they lacked, and potions, with the raid buffs and debuffs that were low. You can share a link to an open boss.
- **Parse per raid night.** Progress over time starts with a chart of each night's median parse. The lines below are taller, have the parse on every kill and share one row of dates.
- **Parses on the character page,** in color on each boss, and a button to Progress over time.
- **Open a compared player's kill here.** Click their name on the Players tab.

**Fixed**

- **A kill you healed or tanked as a DPS player has no DPS and no parse** on the raid pages and Recap. It used to count in the medians, often as 0 DPS. Progress leaves out the ones you tanked. The gear check looks at the
  latest kill you played as DPS, not at your healing gear.
- **One parse per kill.** The whole-raid page could show another parse than the player's own pages.
- **Raid buffs in the DPS gap** were wrong when you kept up a debuff yourself, such as Curse of the Elements.
- **Potions drunk before the pull** count as used for tanks.
- **Cooldown bars** show where each cooldown ends, also when several were used together.
- **Consumables that only give health** are a grey "Health only", not a red "Missing".
- **A private or mistyped log** says so in plain words.
- **Colors that agree:** red and green in Casts per minute follow one rule, 10% either way, a change of ±0 is grey, and your own crits in a tank's opener are green.

**Easier to use**

- **Five healer tabs instead of seven.** Overheal is under Spells, and Deaths under Response. Old links still open the right part.
- **The tiles on the raid page** take you to what they count, and a name in the gear check opens that player's raid. Players who only lack a shoulder enchant are folded away and not counted.
- **"All bosses"** is one player's raid, and "Whole raid" is everyone.
- **What-ifs that change nothing** are one line, and "What the top 10 do differently" has a bar per ability on wide screens.
- **Tablets and phones:** the fight header and the top bar fit at every width, names in the DPS gap aren't cut off, and the phone's Overview is shorter.

## v0.9.45 (1 January 2027) · Windows package

- **WoWSims 1.0.184.** Most specs sim the same as before. Fire Mages sim 0.4 to 0.9% lower, hunters up to 0.6% lower, and Arcane, Elemental and Balance up to 0.2% lower.
- **A warlock's Infernal is in the sim.** It's summoned when yours was, or just before the pull if it was already out. Its damage now counts as Cooldowns & weaves in the DPS gap, where it used to be left out.
- **"Summon your Infernal" shows more DPS** when the top 10 summoned theirs before the pull. The casting time was always subtracted, also when it cost them nothing in the fight.
- **Arcanite Dragonlings:** Flame Buffet from other raiders' Dragonlings is in the sims as a boss debuff.
- **Tidier front page.** Continue sits right under the search field, the guild's raids are a list, and the example kills only show on your first visit.
- **Open a kill from Progress over time.** Click a dot, or the latest parse, to compare that kill here. The lines use the whole width and show their first and last date.
- **The number on the Overview tab** is how many things there are to look at, with findings of one kind counted once.
- **Smaller things:** a log with more than one raid is titled with all of them (Hyjal Summit + Onyxia), the dots in Casts per minute have the same colour as the gap next to them,
  and talents are only marked when they're the standard build.
- **New pictures in the README,** and the docs are brought up to date.

## v0.9.44 (1 January 2027)

- **Fewer tank tabs.** Five instead of eight: Survivability, Swings, Mitigation and Cooldowns are now one tab, Survival, with everything they had. Old links still open the right part.
- **The DPS Overview fits a tablet.** "What the top 10 do differently" was wider than the screen on windows between a phone and a computer in size.

## v0.9.43 (1 January 2027)

- **Next and previous boss.** Arrows beside the boss menu go to the boss before or after.
- **Switch player without leaving the fight.** The player's name is now a menu with everyone else on that boss: DPS, tanks and healers. It keeps the boss, and the tab if the other player has it.
- **Sort the whole-raid table.** Click a boss to see who did best there, or who misses most in the consumable views. Click Player for alphabetical order, and again to turn it round. Export CSV follows the order.

## v0.9.42 (1 January 2027)

- **A page that fails is no longer a dead end.** It says in plain words what happened and, when Warcraft Logs has had enough of us, when it opens again. You can try again, go back to your last page or open one of the
  guild's latest raids. It asks for your own API key only when that would help.
- **Raid buffs and debuffs at full width.** On the whole-raid page they sit one above the other, so on a normal computer screen every boss shows at once.
- **Gear no longer calls one player's item "most popular".** When no two of the players you're compared with wear the same item in a slot, it's folded under "No common choice", with what each of them wears.

## v0.9.41 (1 January 2027)

- **No empty comparisons for tanks and healers.** When nobody could be found to compare you with, every number had an empty "Peers" column and a dot that looked like a top score. Now you see just your own numbers,
  and the Peers tab is left out.
- **"Nothing stands out" no longer sits above red rows.** When nothing is big enough to fix first, What to look at says how many numbers are a little behind, and the comparison moves up beside who you're compared with.
- **The boss's swings are easier to tell apart:** warm colours for what hurt (crit, crushing, hit) and cool ones for what you blocked or avoided, also for colour-blind players.

## v0.9.40 (1 January 2027)

- **Every tab starts with its own content.** The header, the key numbers and the comparison buttons are on Overview only. The other tabs, for DPS, healers and tanks, have one line with your most important
  numbers, where you can still switch boss and, for DPS, who you're compared with. On a phone that saves most of a screen of scrolling per tab. If you died, the line says when; the full note is on Overview.
  A tab always opens at its top.
- **Your parse is on the fight page**, in its colour next to your DPS. It's the same number as on your own raid page.
- **Consumables can be "Partly" right.** Sharing one elixir with the top 10 said "Same as theirs" even when most of them had a second one. Now the row names what's missing and counts as something to look at.
- **Search on phones and tablets:** a search icon in the top bar, where there was no search before.
- **Class names and parses are easier to read:** lighter Shaman and Warlock in the dark theme, and darker colours in the light one.

## v0.9.39 (1 January 2027)

From a review of every page, on a computer and on a phone.

- **Raid page:** the median comes right after the name, and bosses have short names, so all of them fit on a computer screen. A new DPS view shows DPS per kill, and is used by itself when Warcraft
  Logs gave no parses.
- **On a phone** the recap, tank Mitigation, tank Threat and the raid's healer and tank tables no longer make the page wider than the screen. In wide tables the name stays in place while you scroll, and the
  edge fades when there's more to see. Ability names no longer run into their bars.
- **Parses are rounded down**, like on Warcraft Logs, so the number and its colour always agree: 94.6 is a purple 94, not a purple 95. Some parses read one lower than before.
- **Bosses are called the same on every page**, by their name in the logs: Sylvestris and Stormwraith, Priestess of the Eclipse, The Restoration of Ala'ro and Torment of the Sayaad.
- **Labels in "What to look at"** open the tab they're about.
- **Healers:** "Tank preheals that landed usefully" is only compared when you and at least three peers have five or more on the kill. One heal could mark you as behind before. The overheal chart only explains
  the causes that are in it.
- **Tanks:** "Bad luck cost −259" is now "Luck in the opener +259", so a plus is good luck. The opener table's column without luck is called "With usual luck".
- **No peers, or no sim:** the page says why. With no peers it tells whether the boss has no rankings yet, no clean raid was like yours, or nobody of your spec was found in them. The tank sim shows
  the real error when your log couldn't be fetched, where it used to say your gear was missing.
- **Smaller things:** sim swaps are listed with the biggest gain first and the three together last, missing enchants name the slot, kill lengths are in minutes and seconds,
  and when fewer than ten top players could be compared, that is said once, next to the choice of who to compare with.

## v0.9.38 (1 January 2027) · Windows package

- **More of what was Play is now Luck.** Procs that come by chance are counted one by one against what the sim gives for the same hits or casts, for you and for the top players. Getting more of
  them than expected no longer looks like better play, and hitting less still isn't bad luck. What's counted:
  - Everyone in melee: Windfury Totem, and weapons and trinkets that hit by themselves, like Flame Lash and Lightning Strike. Hunters have those too.
  - Retribution: Seal of Command. Assassination and Combat: Instant Poison. Feral: Omen of Clarity.
  - Enhancement: Windfury Weapon and Maelstrom Weapon. Elemental: Lightning Bolt and Chain Lightning overloads.
  - Marksmanship and Beast Mastery: Quick Shots. Survival: Expose Prey. Fire and Arcane: Missile Barrage.
- **The Luck panel lists them**, with what each gives, how many you got and how many to expect. Clearcasting is listed for mages and shamans without DPS, since saved mana only helps if you would have run out.
- **"Chance alone" includes these procs**, so the normal range is wider for specs that live on them.
- **No advice to cast what a proc decides.** Arcane Missiles (Missile Barrage), Mongoose Bite (Expose Prey) and Enhancement's Lightning Bolt (Maelstrom Weapon) get the same treatment as Pyroblast: fewer procs is luck, unused ones
  are play. The uptime of buffs that are procs is no longer coloured as good or bad.

## v0.9.37 (31 December 2026)

- **Totemic Call moves a shaman's totems, it doesn't take them down.** A totem whose uptime comes from the shaman's casts, like Tremor or Nature Resistance, was counted as gone when
  the shaman used Totemic Call after it, so it could show as up for too short a time. Totemic Recall still takes them down.

## v0.9.36 (31 December 2026) · Windows package

- **Play by ability doesn't blame you for procs that didn't come.** Fewer Shadow Bolts for want of Shadow Trances, or Pyroblasts for want of Heating Up, is bad luck, so those casts are
  taken out before you're compared. More procs than expected count the same way, for you and for the top players. The spell cast in its place (Wrack, Scorch) gets the opposite. Procs you
  didn't use still count as play. The Play tile is the same; only its split per ability changes.
- **No uptime for Combustion and Shadow Trance.** Combustion stays up until its crits have come, so a long uptime was bad luck, and Shadow Trance's was how many procs came and how
  long they waited. When you used Combustion is still under Cooldowns, and the Luck panel on the Sim tab shows how many Shadow Trances you got and how many to expect.
- **Strength and Agility are two buffs in the raid recap** and on the raid page. Agility is Elixir of the Mongoose, for melee, tanks and hunters. Strength is an elixir or Juju Power, for
  melee and tanks. Elixir of the Grizzly gives Strength and takes the Mongoose's place, so it needs Elixir of Greater Agility next to it. Jujus are shown with the elixirs.
- **Leader of the Pack was missing** from a player's analysis when the feral had changed spec during the raid: Warcraft Logs then lists them only as "Druid". The spec now comes from their
  talents on the kill, as on the raid page. The same goes for Moonkin Aura, a hunter's Trueshot Aura, and the raids of the players you're compared with.
- **Raid buffs that don't stack are compared as one.** With Leader of the Pack up, Moonkin Aura is no longer listed as something the top 10 had and you didn't. The same goes for Faerie Fire
  and Curse of Recklessness, and for Demoralizing Shout, Demoralizing Roar and Vindication.
- **The front page** links the guild's five newest raids instead of three.

## v0.9.35 (31 December 2026) · Windows package

- **Kathris is a boss on Gharalis, not an add.** Warcraft Logs called her an NPC in older logs and a Boss in newer ones, so a kill could show others doing more damage
  "on adds" in a fight without any. Now both are bosses who take turns, in every log, and the sims switch to her while Gharalis is immune. The top players' share of their sims lies closer
  together for all four specs checked: Fire, Fury, Shadow and Affliction.
- **Spells that are only cast on a proc:** Pyroblast on Heating Up (Mage) and Shadow Bolt on Shadow Trance (Affliction). When you used the procs, the page no longer says to cast the spell
  more often. It says the procs came less, and points at what gives them, like Fire Blast. It does tell you when procs went unused. Warlocks who cast Shadow Bolt all the time get the
  same advice as before.
- **Luck counts those procs.** The Luck panel shows how many you got and how many the sim expects from as many ticks or hits. More or fewer Shadow Trances are now part of the DPS from luck.
  Heating Up comes from crits, so its DPS was there already, in the crits' knock-on.
- **Raid recap:** hunters are no longer asked for a Strength or Agility elixir, as Strength only helps those who weave melee attacks. A hunter with Flask of Distilled Wisdom or Supreme Power
  is listed under "Wrong flask", with Natural Aggression as the right one. Both also go for the dots in "Everyone, every boss" and for "Fully prepared".

## v0.9.34 (29 December 2026) · Windows package

From a review of all the code: everything it found is fixed, most of it with a test.

- **WoWSims Forever 1.0.164** (it was 1.0.156). Of 60 kills simmed with both versions, 56 gave the same DPS to one decimal. Amplify Curse's cooldown now starts when the
  curse is used up, which cost one Affliction kill 0.75%.
- **Sims don't get stuck.** A simulator that crashes or can't start is replaced and its work done again. Leaving a page stops its sims, and coming back while the
  simulator downloads starts them again. Analyses somebody left no longer pile up on the server until it refuses new ones.
- **Cooldowns are simmed when you used them** in two places they weren't: Blade Flurry and Adrenaline Rush pressed together with a racial, and Arms' Recklessness.
- **Arcane Mages who cast rank 1 Fireball are simmed with rank 1.** It's cheap and gives Missile Barrage and Heating Up as often as the top rank: 2 to 5% more
  DPS in the sim than waiting for mana.
- **GCD usage counts the right things.** Hunters' Auto Shot is left out, as it takes no global cooldown, so their number is lower than before. Death Wish, Berserker
  Rage, Recklessness, Retaliation and Pummel count, and Sweeping Strikes doesn't. A few abilities of other specs were missing too.
- **No advice to use a trinket you don't wear,** or another race's racial, also in "Save it for double damage". Analyzing Weaknesses counts for every caster.
- **Dying twice in a kill** counts both times, instead of the second one looking like idle time.
- **The raid page:** healers without damage no longer count as DPS in "Place in the raid". Someone who ends the evening in another role keeps their DPS row, and with one paladin
  only the blessing they could give is asked for. It also loads faster.
- **Healers and tanks aren't compared with themselves** from another log, and a druid's rage in bear form isn't read as mana. When Warcraft Logs is down or
  limits requests, the page says so instead of finding nobody to compare with.
- **New kills show up** on healer and tank pages while the tab is open, and parses missing during a raid are looked up again after 15 minutes instead of 6 hours.
- **Explanations open by keyboard and with a tap,** on pills, table cells and chart bars. Each table is one Tab stop, and the arrow keys go from cell to cell.
- **The website's hourly limit is your own.** Visitors could share one with others behind the same Cloudflare server. It now goes by what a request really fetches from
  Warcraft Logs, so what's already saved costs little.
- **Windows:** an update always installs the packages it needs and builds its page again.

## v0.9.33 (29 December 2026) · Windows package

From a review of the healer pages: 43 kills, compared with healers from other raids, on 22 of the 23 raid bosses.

- **Mana advice that fits the kill.** A missing potion only counts if you ran low on mana. Mana left over because Innervate came late says so, instead of telling
  you that you saved too much. A first potion that came too late for a second is pointed out. Cooldowns you have no talent for are no longer missed.
- **Casting less than the peers** is now advice, with the spells it's about, when it cost healing or left someone low. The Spells tab shows casts per minute
  next to the peers, and each rank on its own if you cast more than one.
- **Bosses that stop the whole raid don't count as idle time.** Sonya and Del'lynar take about 13 seconds a kill, Gharalis 7.
- **Deaths there was time to prevent are one line for all the healers**, not only tank deaths and not one healer's fault. Healers who were dead at the time are marked.
- **Fewer and fairer findings.** Spells with low healing per mana are one finding, with the overheal behind it. "Peers lean on X" only shows when you're
  behind. Well of Sorrow, where casts are free, isn't judged on mana.
- **Discipline Priests:** Penance's mana counts (the log says 0) and its bolts are one cast. With nobody to compare with on the boss, you get peers from the raid's
  nearest bosses, judged only on what holds on any boss.
- **Discipline Priests get a healer score**, from 131 kills by 57 of them. The reference is now 1,803 healer kills from 547 kills; it was 1,126 from 339.
- **The healer score with two healers.** HPS counts for a quarter instead of half, because what one heals the other can't. Everyone's score moves a
  little, as the reference kills were measured again and there are more of them, so your browser fetches the kills it had saved once more.
- **The score's bars say when they aren't from this kill.** With too few drops to time, the reaction bar showed your last four weeks without saying so.
- **Score N more kills** only shows once your kills are found. A click before that was lost.
- **An Innervate given to someone else** now says who got it, and is no longer called too late for your own mana.
- **What healers had at the pull** is on their raid page: flask, food, weapon oil and elixirs, with what was missing. Restoration Shamans are now asked for a
  weapon oil too, also in the guild's recap: three out of four use one.
- **What comes back all evening**, on a healer's raid page: after you open two or more kills, it shows what they have in common.
- **Overheal by cause:** procs have their own color; they looked like Chain Heal bounces.
- **Your own key, blocked:** when Warcraft Logs blocks your internet address, the page says so at once instead of hanging on "Fetching logs". A raid page still shows
  the DPS rows when the healers and tanks can't be fetched with your key.

## v0.9.32 (29 December 2026) · Windows package

From a review of the tank pages: 44 kills, each against 5 peers, on all 23 raid bosses.

- **Paladins aren't read as tanking without Righteous Fury anymore.** Warcraft Logs often leaves it out, and 37 of 60 paladin tanks counted as not having
  it, with a third of their threat. It now counts as up unless the pull shows otherwise, and the page says when the log doesn't state it.
- **Five Sunder Armor are compared with tanks who cast as many of them themselves.** A warrior alone takes about 15 seconds, one with help about 6.
  Stacking alone at the usual pace is no longer called slow, and when other warriors could have helped, the advice says it's for the raid.
- **Tanks on adds are compared with tanks on the same add.** Peers who had the boss only count for gear and cooldowns, and are named with what they tanked.
- **Shield Block and Holy Shield: whether it was ready.** The page now counts the hits you took while it was down but off cooldown, for Shield Block
  with the rage for it, next to the peers, and the Sunder Armor cast on five fresh stacks meanwhile.
- **What you cast and what the peers cast**, per minute, on the Threat tab. When your threat is low, the advice names the abilities, and Execute never cast gets
  a line of its own.
- **Tank sims fit the kill better.** The boss swings at each tank as often as it did in the log, and Gharalis, Nythus and Sonya have their phases. Half the
  tanks now make at least 79% of their sim's threat; it was 62%.
- **Tank sims on Kathris and Ancient of Decay.** The boss swung too few times in one kill, so the peers' kills count too.
- **What comes back all evening**, on a tank's raid page: after you open two or more kills, it shows what they have in common.
- **Fewer and fairer findings.** Crits and crushing blows with Shield Block down are one finding, not two. Bear and cat form are judged only for main tanks, while
  the boss is on them and against the peers. Crits nobody can prevent and bad luck in the opener moved to the context rows.
- **An idle opener shows even when the threat is fine**, when you used two or more fewer global cooldowns than the peers.
- **On the raid page's tank table only a real pattern is red**: two or more crushing blows with the mitigation up for under half of the hits.
- **Corrected texts:** paladins can take crushing blows with Holy Shield up, and a Judgement cast just before your first hit is no longer missing.

## v0.9.31 (28 December 2026) · Windows package

From the last round of the DPS review: 29 more kills, so every class and every raid boss is covered.

- **Bosses that stop the whole raid no longer count against you.** Sonya does it at 75, 50 and 25% health, Del'lynar at 0:45, 1:45 and the end of the
  kill. Your sims, pets included, now stop for as long as most of the top 10 did, and a note on the Overview says how long that was. Hits on Sonya while
  her Avatar is out count for nothing in the sims, as in the game.
- **Dying is one thing to fix, not ten.** Someone who died halfway was told to cast everything more often. Now "What the top 10 do differently" and
  Fix first go by the time you were alive, and a card of its own says what the time dead cost.
- **Melee Survival hunters are compared with melee Survival hunters.** Some of the top 10 shoot, some fight in melee. With at least three playing your way,
  the abilities, the advice and the what-ifs go by those; with fewer, the page says that most play the other way.
- **Potions against the boss's type count when drunk before the pull.** Potion of Elemental Purging, Demon Slaying and Beast Slaying last 5 minutes, so the top
  10 drink one before the pull and another potion in the fight. The tool missed some of the first kind, and the sims drank it too late or not at all. Some logs
  don't have it at all; those players still do more than their sims.
- **A player whose log has no weapon is left out of the sim comparison**, like one with a weapon WoWSims doesn't know. Their sim fought bare-handed.
- **Destruction's sims on Well of Sorrow no longer run out of mana.** The boss makes casts free, but the sims paid for them and Life Tapped up to 30 times.
  The top 10 went from 122 to 101% of their sims.
- **Affliction's sims keep DoTs on adds** when you did, as the top 10 do on Old Gloomlurker's Foglurkers.
- **The advice about adds names the add you never hit**, before the spell the others used on it.
- **No more advice about procs.** Quick Shots, Flurry and Elemental Devastation come by themselves. Low Frigid Power now says to keep Ice Barrier up.
- **"Time not casting" says what it costs**, and shares a card with "Cast X more often" when that is the same loss.
- **Damage on charmed raid members has its own row** on the Sayaad. Warcraft Logs counts it, up to 9% of a player's DPS there, and it was in no row.
- **A clear message when Warcraft Logs has too many requests.** It said the credentials were wrong, or that a boss had no rankings yet.
- **A second Warcraft Logs key for the server** (`WCL_API_KEY_2`, optional). It is only used while the first is rate limited, and leaves its account enough
  requests for the rankings. A visitor's own key never uses it.
- **Adds have their own armor**, and Elder Minderel's Huntresses are known as mounted in logs of every language.

## v0.9.30 (28 December 2026) · Windows package

From a review of 41 of the guild's kills against their top 10s, all nine classes.

- **New on the Overview: What the top 10 do differently.** Every ability straight from the logs, no sim: casts a minute, targets per hit, DPS on adds
  and DPS, you against their median, biggest difference first, with what to look at in the last column.
- **Fix first goes by DPS.** The consumes always came first, also when they were worth 7 DPS. Now the change worth most is on top, and what's worth
  under 2% of your DPS is left out.
- **Fix first compares you with the top 10, not with your sim.** It could ask for 4.5 Pyroblasts a minute because the sim casts that many, when
  the top 10 cast 1.9. The ability card now names one they cast more often or on more targets, with both numbers, and never a proc.
- **The advice about adds has its DPS**, and no longer takes two of the three cards for the same damage.
- **The DPS gap has more bars.** "Kill time" is now "Kill length" and "Adds": on Council of Thorns nearly all of it was adds. "Gear & buffs" is now
  "Gear & consumes", which is yours to change, and "Raid buffs", which is your raid's.
- **"Cooldowns & weaves" is its own part of the gap.** When the top 10 used Death Wish or Recklessness, and that they weave in Overpower, Rend and
  Hamstring, counted as better gear: 115 of 271 DPS on one Fury kill. Two new what-ifs, each with a card, say what doing the same is worth to you.
- **DoTs and channels on adds were counted twice** in Play by ability and its card (Shadow Word: Pain, Mind Flay, Corruption, Rupture and others).
- **Lower ranks and totems on adds have their own ability's name.** Arcane Explosion (Rank 6) counted as another spell than Arcane Explosion, and a
  shaman's Magma Totem as a pet, so the top 10 looked weaker with them.
- **Your own debuffs on Nythus are read.** Most rogues had 0% Rupture there, because that boss lacks a mark in the logs that Parse Mirror asked for.
- **One stray cast no longer changes the rotation in the sim.** A hunter with a single Aimed Shot was simmed as casting it all fight. Hunters, rogues,
  mages, warlocks, warriors and retribution paladins.
- **A missing enchant is only pointed out when most of the top 10 have one there.** One of them was enough before.
- **Boss phases are in the sims and on the page.** Nythus takes 15% more damage for 30 seconds and then double for 10, Gharalis can't be damaged while
  Kathris is out and takes 20% more afterwards. Read from the boss's own buffs in each log, shown on the Cooldowns timeline, and with a card when the
  top 10 had a cooldown up for the double damage and you didn't. The sims fit both fights much better.
- **Nythus makes the whole raid 20% faster, and the sims do too.** For the same 30 seconds as the 15% more damage, everyone attacks and casts 20%
  faster. No buff in the log shows it, but every swing, shot and cast time does.
- **Six bosses have less armor than the sims gave them**: Nythus, The Wild King, Anara Chillwind, Well of Sorrow, Del'lynar Songwood and Sonya Darkhallow have 3022, not
  3731, measured on 67 pulls. With the raid's debuffs up that is 12% more physical damage. The top 10 on Nythus now do 97 to 101% of their sims as Fury, Feral,
  Marksmanship and Subtlety, where it was 108 to 112%, and Retribution 109% instead of 116%. Adds have their own armor too.
- **Khalith's second boss is in the sims.** Broodweaver Arrax was left out as a boss, so cleaves hit nothing there and the sims read low.
- **With several bosses, each has its own armor and debuffs in the sims.** A Sunder Armor on one counted for all of them, and the second boss got no debuffs, not even
  Curse of the Elements. Now your sim has what was on the boss you were on, and the others what they had. This matters most when you were
  sent to a boss without the raid: a hunter on Council went from 53% to 80% of their sim. Council of Thorns, Time-Lost Battalion, Khalith, Bandalar, Sylvestris and Stormwraith, and the
  Sayaad, for one more Warcraft Logs call a player.
- **Windfury Totem, for as long as it was really up.** The log has no buff for it, so it's read from its extra attacks: down when the whole raid's stop,
  out of range when only yours do. It has a line under each player on the Cooldowns timeline, a finding, a what-if and a card with its DPS.
  Before, it counted as up all fight or not at all.
- **Strength of Earth, Grace of Air and Mana Spring are measured too.** The two stat totems from the attack power and armor on everyone's casts, which
  change by exactly what the totem gives, Mana Spring from its mana ticks. Before, they were assumed for everyone when the raid had a shaman, and with
  one rank too high. A totem that stood clearly less of your kill than of the top 10's gets a finding with the times you had it.
- **New on the raid's Recap: Totems.** How much of each kill every totem stood, how much of it the players it helps had it, and which ones can only be
  told from the shamans' casts. A low Windfury, Strength of Earth or Grace of Air is also in the Discord text, with a note when Stoneskin stood instead.
  The text names missing enchants by count when it would be too long for one Discord message.
- **Many adds fit the log.** The sims stopped at a set number of adds, which left out most of Onyxia's whelps. Adds that come after one another now
  share a target, so nearly all of them are in.
- **Adds leave the sims when you're done with them**, a second after your last hit. They stayed until the raid had killed them, so the sim's AoE went on
  hitting whelps the player had turned away from.
- **Onyxia's fear is in the sims.** For as long as the log has you feared, your sim can't cast or shoot either: 2 to 3% of a top 10 kill.
- **Warlocks and mages on many adds.** Warlocks Life Tap for Hellfire. Fire mages who cast Flamestrike all the time no longer wait for Blast Wave. Arcane
  mages don't fill with Scorch unless they did in the log, and save mana for the next wave. On Onyxia Arcane is
  11% off its sims instead of 50%.
- **Council of Thorns has all its Treants in the sims.** They die and stand up again, and two can have the same number in the log, so up to half were missing.
  Retribution and Enhancement gain the most: the top 10 did 156% and 125% of their sims there, now 96% and 95%.
- **Consecration hits harder in the sim.** Its bonus went to 4 enemies; in the logs it is on nearly all of up to about 16.
- **Dragonbreath Chili is in the sims**, and rum no longer takes the food's place there. Until a hotfix around 21 December the chili did up to ten times as much for
  paladins and Enhancement shamans. That part of old kills is left out of the sim comparison and the advice, with a line under the DPS gap.
- **Mana Tide shows how often it was used** in the Recap's Totems, not how much of the kill.
- **Bombs and scrolls have the log's name** in Play by ability ("Greater Cryoblast" was a line of its own).
- **Cut-short channels are pointed out.** Mind Flay with 1.6 ticks a cast against 2.5 gets its own card, and the table shows ticks per cast.
- **Missing enchants and the top 10's talents have their DPS**, from two new what-ifs, and a place in Fix first. Talents that do nothing for your damage
  are no longer advice.
- **A line under Fix first names what comes after the three.** A debuff or buff you never had up, where most of the top 10 did, and a cooldown first used
  minutes late weigh more.
- **A note at the top when most of the gap is damage on adds**, as on Council of Thorns, since part of that is the raid's plan.
- **"7 of the top 10"** when Warcraft Logs didn't give them all, with the skipped ones in one line.
- **The new numbers cost less waiting than they would have.** A kill runs 45-95% more sims than in v0.9.29, but on the website takes from a third less time to 13% more.
  The sim sends back only what the page uses, adds with nothing to do no longer slow it down, what-ifs that change nothing aren't simmed, and the sims
  that only split the gap into its bars are short.

## v0.9.29 (28 December 2026) · Windows package

- **A clearer DPS gap on the Overview.** Everything was drawn on top of each other in one bar, with what you did better as small squares running back
  over the rest. Now gear and buffs, kill time, play and luck each have a row: right of the middle line they did more, left of it you did, with the
  reason next to it and the total at the bottom.

## v0.9.28 (28 December 2026)

- **Only raid bosses are listed and counted.** A log that went on into a dungeon after the raid had each dungeon boss in the boss list, the raid
  pages and the totals. Only dungeons logged as one long run were left out before.
- **A tank's effective health no longer jumps with your healers' crits.** Ancestral Fortitude and Inspiration give 25% more armor for 15 seconds, and
  counted when they were up for most of the hits you took: the same gear read as 25.6k on one boss and 28.5k on the next. They're left out now, for
  you and the peers. It still moves a little with your raid buffs and consumables (Grace of Air Totem, Rumsey Rum).
- **An Infernal summoned just before a pull counts.** Its cast isn't in the log, so every boss of the next hour said the warlock had missed theirs.
  Now it's found by the Infernal itself. "No Infernal" is only something to fix when you used none within an hour of the pull, before or after;
  otherwise a note says which boss yours went to.
- **Gear, talents and consumables on Old Gloomlurker are read.** Warcraft Logs has them 2 seconds into that fight, and Parse Mirror only looked at the
  first second, so everyone there had item level 0 and "skipped" consumes.
- **WoWSims Forever 1.0.156** (from 1.0.145):
  - New Fury and Arms rotations. Fury has more Heroic Strikes and Rends, fewer stance swaps, and Execute ahead of Overpower; Arms holds
    Hamstring until Mortal Strike is on cooldown. Warriors' sims come out up to about 1% higher, so their execution reads that much lower.
  - Hunters' pets and warlocks' demons get their owner's haste rating. On Well of Sorrow they now speed up with Power Overwhelming too, as they do
    in the logs: a hunter's sim there rose 4%.
  - Totem of the Maelstrom's chance on Lightning Bolt goes by the bolt's cast time, which lowers Enhancement a little with it on.

## v0.9.27 (28 December 2026)

The tank sims fight the boss with the debuffs your raid had on it, and warrior tanks put up their own. A warrior's opener is judged by how fast
Sunder Armor went up and whether the boss stayed on them, not by threat alone.

- **Tank sims have the boss's debuffs as long as they were up in your raid**, as the DPS sims do. One up for 40% of the kill used to count as up all of
  it, and one up for less as not up at all. On 16 of the guild's tank kills the simmed threat moves by 1.4% typically, 8% at most.
- **The simmed opener has the debuffs of your own first ten seconds**, from your first attack. Thunder Clap, Demoralizing Shout and Faerie Fire used to be
  on the boss from the start, which put the simmed opener threat up to 17% too high (5% typically), so openers looked weaker than they were.
- **The simmed warrior puts up their own debuffs.** Sunder Armor, Thunder Clap and Demoralizing Shout used to come from the raid, so the sim never spent
  time on what you did yourself. Now Thunder Clap and Demoralizing Shout only come from the raid when others cast most of them, and another warrior's
  Sunder Armor lands when it did in the log, with the simmed tank stacking the rest. On 11 of the guild's kills that takes 1.5% off the simmed
  threat, and 6% off the opener (up to 11%, for tanks who sunder alone). Your threat against the sim goes up by as much, and so does your peers'.
- **The Threat tab shows how fast you got to five Sunder Armor**, who cast them, and how that compares with your peers. Over 10 seconds is a finding, with
  who should cast them in your raid: two each from two DPS warriors and one from you, two and three with one, all five from you with none.
- **Low opening threat isn't a finding for a warrior who had five Sunder Armor up in time and kept the boss.** It still is when the boss swung at
  someone who isn't a tank, or when Sunder Armor was slow too. Bears and paladins are judged as before.
- **The simmed opener casts Sunder Armor when you did** and spends the rest of its time perfectly. It used to cast one, where the guild's tanks
  usually cast three, so sundering early looked like lost threat. On the same 11 kills the simmed opener drops by another 5% typically, 16% at most.
- A warrior's tank page costs one more Warcraft Logs request, and pages and tank sims you had already loaded fetch one per tank again.

## v0.9.26 (28 December 2026)

The healer and tank pages went through the same review as the DPS pages, and the healer score is rebuilt on what it found.

**Healers**

- **Heals over time count in the healer score.** Overheal by choice and reaction only looked at direct heals, and three quarters of a druid's healing is
  over time, so half their habits said almost nothing. A heal over time is now judged by its whole run against what was
  missing when you cast it, and answering a drop with Rejuvenation, Renew or a shield counts. The score's pool, the same 339 kills, is measured again
  the same way. **Your scores change, and kills your browser had scored are fetched again** (about 10 calls each on your key).
- **Reaction only counts heals you started after the drop.** About one in four was already on its way. It takes three on a kill to show a time, for you and for
  each peer. New next to it: **Drops you answered**,
  how often a heal of yours landed within 6 seconds. It and **First to heal** are compared with all the peers' drops together, as a short kill has only a
  few for each of them.
- **Healing per mana is about heals.** Mana on dispels, totems and damage is a line of its own under Context.
- **Healing Stream Totem counts for its shaman**, as on Warcraft Logs. It was up to 13% of a shaman's healing.
- **After a resurrection you're alive again**, from your first cast. Idle time, reaction and the health of those you heal used to stop at the
  first death. Drops while you were dead no longer count as ones you weren't first to.
- **No "Ended the kill with 80% mana" for a healer who died.**
- **Damage per healer is the same measure for you and the peers.** Theirs came from the rankings, which leave absorbed damage out, so your raid looked
  as if it took more. Peers are matched on it too.
- **New under Context:** how many players had your Rejuvenation, Renew, Prayer of Mending or Riptide at a time.
- **The five causes of overheal add up when pets were healed,** and a heal is judged by its own cast, not by a later one.

**Tanks**

- **Effective health is without Stoneshield**, which has its own row and shows what it adds. The same warrior used to read 25,000 on one kill
  and 30,000 on another, depending on which hits the potion covered. Stoneshield also counts among the potions used.
- **A bear who pulls in caster form gets the right effective health.** One was shown 16,900 instead of 39,000.
- **Debuffs on the boss are the boss's alone**, not its adds'.
- **Threat per second is on the enemy you tanked**, with adds as context. On one kill in four, a quarter or more of it was on something else.
- **Shield Block is judged against the peers' coverage.** Two crushing blows on a kill of any length used to be a red finding, also for good tanks. Of 22
  such findings on the guild's kills, 5 are still red. A single crit while Shield Block was down no longer comes before how much it covered.
- **Avoided swings and crushing blows are only colored when the gap is bigger than luck** on that many swings, against all the peers' swings together. A tank nobody swung at gets a dash.
- **Damage taken per second includes absorbed damage**, as Warcraft Logs' does.
- **A paladin crit by the boss** isn't told to get 440 defense anymore: it's out of reach in current gear.
- **Without peers to compare with, the tables show a dash** instead of "peers 0%".

## v0.9.25 (27 December 2026)

The rest of a review of the numbers: small fixes, and three new ones to look at.

- **"Next to your raid" compares you with those who played DPS.** It went by the class in the log's player list, so a healer or tank
  who changed spec during the raid was listed as one of the DPS. Now it's whoever was DPS on at least half of their kills, and a kill they
  healed or tanked is left empty. In the guild's shipped raids that changes 11 of 128 players' pages.
- **"Was it luck?" goes by your own chance range.** It called anything under 3% normal. Now it's normal within what crit and miss rolls
  alone give on 95% of kills like yours, which is wider on a short kill and narrower for a steady spec.
- **A warrior tank who never used Shield Block is told so.** The page used to show no coverage and no finding.
- **Debuffs count on the boss, not on its adds.** A debuff's time came from every enemy in the fight, and it ran on while the boss was out of
  reach. On fights with adds a player's sims now go by the bosses alone, and on every fight by the time you were hitting them. Bandalar is the
  same but for Faerie Fire; on Restoration of Ala'ro, Sunder Armor was up 100% on one enemy or another, but 51% on the boss. In one Marksmanship kill on
  Gharalis, Execution went from 82 to 85%. On those fights with adds, each player costs one more Warcraft Logs call the next time they are read. The raid pages are as before.
- **Arcane Mage sims use Arcane Explosion** while three or more targets are up, if you cast it. The top ten on Bandalar did half their damage
  with it and their sims none, so they did 160% of what their sims said. It is 111% now, and the sims cast it about as often as they did.
- **New what-if: Debuffs up all fight.** What the debuffs that were up for only part of your kill cost you, from Sunder Armor to Curse of the
  Elements: raid setup, not your play. It was 17-26 DPS on three kills with a gap in them, and isn't shown when nothing was missing.
- **The Sim tab says when the sims fit a kill poorly:** when the players you're compared with did under 85% or over 115% of what their sims
  say. The split between gear and play is less certain then.
- **Your place among the melee, or the ranged,** stands under your place among all DPS on the raid page.
- **Dying no longer counts twice in the healer score.** Its HPS half went by the whole kill, though idle time and reaction already left out the time
  dead. It now goes by the time you were alive, as does a tank's threat next to their sim. The HPS shown is still Warcraft Logs'.
- **Potions and cooldowns of healers and tanks are compared at your kill's length.** A longer kill has room for more of them, so the peers' counts
  are scaled to yours.
- **Clearer labels:** Kill time says that it also holds the adds and the execute phase, the gap bar on Overview says why its average
  differs from the median above it, and the idle time says that short pauses only count in the total.

## v0.9.24 (27 December 2026)

Warriors' sims get the rage from the hits they took.

- **Rage from hits taken is in the sims.** Nothing attacks the player in a DPS sim, so the top Fury Warriors on Bandalar did 16% more
  than their sims, mostly on rage from Thorns on the adds. A warrior's sim now gets the rage from each hit in the log, and each
  Enrage that started, at the same times (a patch in our WoWSims build). The same group now does 5% more than their sims. What-ifs use your
  own hits. Tank sims are as before: their boss swings.
- **Hits taken is its own part of the DPS gap**, only there for warriors. It shows what the top players' extra (or missing) rage and
  Enrages were worth, which used to count as Play and, through the sims' scale, a little as Gear & buffs and Kill time. Your Execution
  changes too: you and each of the group are now compared with a sim that got the same hits as the player.
- **Rage from damage taken counts by WoWSims' rules:** a melee swing by its damage before armor, and Thorns, spells and other attacks
  by twice what they did, each times 0.6. That is 20% more than before for everything but melee swings, and what the rage bars in the logs show.

## v0.9.23 (27 December 2026)

Idle time that says what you could have done something about, time dead kept apart from how you played, boss
debuffs that count for as long as they were up, and AoE in Fire Mages' sims.

- **A short mechanic no longer excuses a long gap.** Where at least half the group stood still for 2 seconds and you for 5, 3 seconds
  now count as avoidable. The whole gap used to be excused. The timeline shows the shared part in grey and the rest in red.
- **Time dead isn't idle time.** Active time, casts per minute, cast efficiency, uptimes and rage from damage taken only count the time
  you were alive, for you and for the players you're compared with. The timeline shows time dead as hatched.
- **Affliction Warlocks: Wrack is a channel.** The tool counted most of each 6-second Wrack as idle time, so everyone looked idle for
  about half the fight.
- **No advice about what you weren't alive for:** Execute or Hammer of Wrath when you died before the execute phase, and cooldowns most
  of the group first used after the point where you died.
- **Time dead is its own part of the DPS gap.** Execution, Play and Play by ability now only count the time you were alive, and so do
  proc uptimes and luck. The new part shows what your setup would have done in the rest, going by when in the kill the players who
  lived did their damage. It's only there when someone died.
- **Boss debuffs count for the time they were up.** A debuff up 40% of the kill used to count as up all of it, and one below that as
  not up. Now a DPS sim splits its iterations: with Sunder Armor down for a third of the kill, a third of them fight a boss without
  it. Up 90% or more still counts as all of it, and under 10% as nothing. It mostly matters for physical specs on kills where Sunder
  Armor, Faerie Fire or Curse of Recklessness fell off, whose sims were up to 12% too high. The raid buffs what-if raises a debuff to
  the group's usual uptime. Tank sims keep the 40% rule.
- **Fire Mages' sims use AoE on adds.** WoWSims' Fire rotation stays on the boss, so on Bandalar the top 10 did 38% more than their
  sims, and that scale went into Gear & buffs too. Now a Fire sim casts Flamestrike, Blast Wave and Arcane Explosion while three or
  more targets are up, each only if the player cast it. The top 10 do 9% more than their sims.

## v0.9.22 (27 December 2026)

Four numbers that were wrong.

- **A hunter's Feign Death no longer shows as a death** on the raid page of one player.
- **Your place in the raid counts only those who played DPS on that kill.** Healers and tanks who changed spec during the raid
  were counted too, so "of 17" could be "of 14", and your place too low.
- **"Debuff gaps" on the whole-raid page follows the same rule as the recap:** a debuff the raid couldn't have kept up, like a second
  judgement with one paladin, isn't a gap.
- **Execution with one or two players to compare with** is now against your own sim, as the DPS gap already was. It could say
  something else than the gap, and showed 0% when WoWSims didn't have enough of the others' gear.

## v0.9.21 (25 December 2026) · Windows package

The newest WoWSims, the guild's latest raids on the front page, and more consumables on the recap.

- **The guild's three newest raids are linked on the front page,** with the date and number of kills. A raid that several people
  logged is listed once. They replace the whole-log example from 10 December.
- **Potions that weren't counted:** the discolored healing potions, Free Action, Living Action and Limited Invulnerability now count as
  defensive potions on the raid pages. A tank's own analysis shows the two strongest discolored potions too.
- **New column on the recap: Other,** with each player's Thistle Tea, healthstones, mana gems, tubers and explosives. They don't count
  as a potion.
- The raid pages ask Warcraft Logs for more, so a raid you've opened before is fetched once more.
- The guild's logs up to 23 December come with the tool.

### WoWSims Forever 1.0.145 (from 1.0.134)

- **Arms:** Spearing Strike does double damage to mounted enemies. The sim now knows that the three Huntresses in Elder Minderel's
  fight are mounted.
- **Hunter and warlock pets** get their owner's power against a creature type, from gear and consumables.
- **Casts restart the swing timer only when the game's data says so:** healing potions, Oil of Immolation and Barkskin do, bombs
  and sapper charges don't. Fury isn't affected.
- **Procs:** Right Tusk of Umbrinoth (against demons) and Quel'Shalla are simmed, and Teebu's Blazing Longsword procs slightly
  more often.
- **Fixed:** a Fire mage with a Goblin Sapper Charge could crash the sim.
- Sims saved in your browser run once more after this update.

## v0.9.20 (24 December 2026) · Windows package

Flask and elixirs checked separately, an overview of potions, and a clearer recap.

- **Elixirs no longer stand in for a flask.** They stack in WoW Forever, so everyone should have a flask at the pull and the elixirs
  for the spec they played on that kill: a crit elixir (Mongoose, Owl or similar) for everyone, Strength or Agility, Winterfall
  Firewater, Greater Arcane, Shadow, Nature or Frost Power for the specs they help, and a health elixir for tanks. "Fully prepared"
  counts them too, so it reads lower than before.
- **The recap lists each elixir and who lacked it.** Its Discord text has them in one line. On Overview and a player's own raid a
  yellow mark means only an elixir was missing.
- **New on the recap: Potions and runes.** For every player, on how many kills they had one, and which potions and runes they drank, how
  many of each. The Discord text has the DPS players' numbers.
- **Easier to read recap:** every death is written out with its time next to the fight, and marks that would overlap are one mark with
  a number. Missing consumables and enchants show how many players and all their names, without a bar that grew as more was missing. A missing
  enchant shows the item; hover it for its tooltip.
- **Fixed:** some new items had a question mark for an icon in the gear check, and Dark and Demonic Runes had the same one.
- **Fixed:** a healer or tank who changed spec during the raid counted as a DPS player. They now do only if they were one on at least
  half of their kills.

## v0.9.19 (24 December 2026) · Windows package

Battle Shout: out of range, or not shouted?

- **The raid pages tell a shout that missed players from one that never came.** A Battle Shout number marked "range" lost 10 points or
  more to players who were too far from the warrior; hover it for the shout and how many it reached ("the shout at 0:20 reached
  1 of 7 melee and tanks"). The recap and its Discord text say on which low kills it was mostly range.
- **"On the warrior"** under Battle Shout is how much of each kill the warrior had their own shout: how well it was kept up, next to how
  much of the raid it reached. The Discord text has it over all kills.
- **Fixed: Battle Shout read too high on some kills.** A player without any of its events counted as having it all fight. They no
  longer do when the rest of the log shows they didn't: they died without losing it, or others got it or ran out of it while
  they were last seen without it.
- **Fixed: melee players and tanks who changed spec during the raid count for the raid buffs.** The log has no spec for them, so they
  were left out. They now count by the spec they played on each kill.

## v0.9.18 (24 December 2026) · Windows package

A raid recap for officers, ready to post on Discord.

- **New Recap tab on the whole-raid page:** the few things worth saying after a raid, on one page. At the top: kills, kills without
  a death, how prepared the raid was and missing enchants.
- **Boss kills as a timeline:** how long each fight took, a mark for every death, and who died first. A hunter's Feign Death
  doesn't count.
- **Biggest raid gaps:** the debuffs and raid buffs that were lowest, kill by kill. A kill counts only when someone there could bring
  it, one paladin isn't expected to keep up two judgements, and a boss that can't be attacked all the time is measured against
  its best debuff.
- **Who lacked what:** flask, food, weapon oil and enchants, with names in class colors that open the player's raid. Shoulder
  enchants are left out for now; the gear check still has them.
- **Copy for Discord** gives the same content as text: "Head: 7 of 20 players", "No food: Testmage (2 of 9 kills)". Something more
  than four players lacked is a number there, not a list of names.
- **Fixed:** the raid tables cut "Priestess of the Eclipse" to "Priestess of", and "Torment of the Sayaad" to "Torment of".

## v0.9.17 (24 December 2026)

The newest WoWSims, with the game's hotfixes of 22 December.

### WoWSims Forever 1.0.134 (from 1.0.122)

- **Mages:** Fire and Arcane spells do 9–19% more base damage. Fire's sim holds Fire Blast until it's ready instead of trying it
  too early. Sims use today's numbers, so a mage's kill from before 22 December now reads lower against its sim.
- **Item procs no longer grow with spell power.** Fury and Enhancement sims are 0–2% lower for it.
- **Arcanum of Rapidity** gives cast speed too.
- **Shadow priests** put Shadow Word: Pain on up to five targets, and save their mana potion until mana runs low.
- **Reckless Swings** costs warriors a full 1.5-second global cooldown.
- **Blade Flurry's** extra hit has the same spell as in the game's data, and gear made for another class no longer stops a sim.

### Fixed

- **GCD usage for Fury and Arms** counts Reckless Swings. It was left out, so each one looked like a pause.
- **The note about adds** says so when the sim puts DoTs on them. SM/Ruin warlocks were told their sim stayed on the boss.
- Sims saved in your browser run once more after this update.

## v0.9.16 (23 December 2026) · Windows package

- **Fixed "The sim failed: That request is too large" on fights with many adds:** the browser sent the server a row per ability for
  every add, which passed the server's 1 MB limit at about 17 adds for a Retribution paladin. It now sends each ability's total,
  about 0.07 MB however many adds there are. The results are the same.
- Sims saved in your browser run once more after this update.

## v0.9.15 (23 December 2026) · Windows package

- **Sims finish about a third sooner:** the players you're compared with are simmed with half the iterations. Your own sims and the
  what-ifs keep all of theirs. In tests, Fury took 16 seconds instead of 24, Enhancement 27 instead of 41, and Marksmanship with
  only 3 sims at a time (a small laptop) 33 instead of 53. Kills over 5 minutes gain less, and on the website those over 10 minutes nothing.
- **The ± on Gear & buffs, Kill time and Play grows by about 1 DPS at most** from this, and is worked out for the uneven number of iterations.
- Compared players' sims saved in your browser run once more after this update.

## v0.9.14 (22 December 2026)

- **Sims start sooner on a first visit:** the page downloads the sim while Warcraft Logs is being read, instead of after the
  analysis is finished. That saves about 1.3 seconds on a fast connection, and more on a slow one. Nothing extra is downloaded for healers and tanks on their own key.

## v0.9.13 (22 December 2026)

The whole-raid page and the DPS analysis ask Warcraft Logs for less.

### Whole raid

- **About a quarter of the requests:** 25 instead of 106 for a raid with 11 kills and 20 players, and 14 instead of 53 for 5 kills.
  Gear, potions, deaths and raid buffs come from one request for the whole log, and everyone's parses from another. A player's
  own raid page uses the same request, so it's cheaper too.
- **Parses on the whole-raid page are now whole numbers** and Warcraft Logs' own estimate for that log. 9 in 10 are within a point
  of the parse on the player's own page, and nearly all within 3. It can be more when Warcraft Logs ranked someone else's log of the
  same kill, or read a druid as another spec there.
- Everything else on the page is unchanged: checked on the guild's 7 latest raids.

### DPS analysis

- **Fewer requests for a first analysis with the top 10:** about 90 instead of 112 for a Fury warrior, 90 instead of 116 for an
  Affliction warlock, and 11 fewer for other specs with their own debuffs. Debuff uptimes, Death Wish and damage taken now come with
  the player's casts, and the Demonic Sacrifice check reads less of the log.
- The numbers are the same: checked on 39 players of 11 specs. One warlock's DoT check moved by 0.2 points, without changing its result.

## v0.9.12 (22 December 2026) · Windows package

Find your raids by name, and the guild's raids come with the tool.

- **Type a character's name on the front page,** or in the box at the top of any page, and pick the character.
  You get their recent raids with every boss they killed: open the whole raid, or go straight to one kill. A kill that several
  people logged is shown once, from the guild's own log if it has one.
- **Not in the guild?** Type which EU guild they're in and pick the character from its list. For players without a guild, and
  outside EU, paste a link to a log they're in.
- **The characters you looked at last** are buttons on the front page.
- **The guild's latest raids are included,** so their whole-raid pages open at once and spend nothing of the Warcraft Logs
  key: 0 calls instead of 55 for the Hyjal raid of 16 December, and 10 instead of 65 for one player's raid page. Raids after a release are
  fetched as before, and so are parses and the players you're compared with, which change.

## v0.9.11 (22 December 2026) · Windows package

The healer score is back for WoW Forever, warlocks get an Infernal check, and most pages are easier to read.

### Healer score

- **On for every boss in Hyjal Summit, Barrow Deeps and Onyxia's Lair.** It compares your kill with 1,125 healer kills by
  471 healers in other raids, all from after the hotfix of 16 December, and takes out what your raid decides (damage
  taken per healer, number of healers, kill length, time on tanks).
- **It reads like a parse, in Warcraft Logs' colors:** 84 means better than 84% of the kills by healers of your spec. Half of it is
  how you heal (healing per mana, overheal by choice, idle time, reaction time) and half is HPS for your situation.
- **At the top of the healer page:** this kill, your last four weeks with a trend line, and a bar for each part.
- **On the raid pages:** a score per boss on a healer's own raid, and a colored grid with averages under **Show healers**.
- **Discipline Priests have no score yet:** there were only 17 to compare with.
- **The "held back" and "uneven split" hints are off,** with the **Healing split** view, until there are more kills
  since the hotfix to check them on.

### Infernal check for warlocks

- If top warlocks summoned an Infernal on a boss and you didn't, **Fix first** shows about how much DPS it would have added.
  The sim can't summon one, so the number comes from the top players' logs, minus the casting time and mana. If you used
  Inferno within the hour before the pull, the page says it was on cooldown.
- Infernal damage no longer counts in the top warlocks' execution, which made them look better than they played.

### Easier to read

- **Overview** starts with one bar that splits your DPS gap into gear and buffs, kill time, play and luck. **Fix first**
  is three cards, and findings about the same thing are grouped.
- **Clearer numbers:** the tiles, what each change is worth, luck, the gap chart and the mana chart are redrawn, and
  the rotation table has the biggest gaps first.
- **Gear** only shows the slots where you differ, sorted by what to do about them.
- **Raid pages:** full boss names in the parse grid, only the buffs with gaps, and a click on a boss opens it.
- **Healer and tank overviews** no longer repeat the same numbers.
- **On a phone:** consumables, the header, **Compare with** and the cooldown timeline fit the screen.
- **The front page** has the search box first, and explanations are shorter everywhere.
- **The site always opens dark.** The sun button switches to light until you close the tab. Small text in light mode is darker.

### Fixed

- **"Top 10 consumes" no longer trades your mana potion for a damage potion.** They share a cooldown, and the trade
  could make the sim lose DPS.
- **"Used late" and "used early"** now need to be so both in seconds and as a share of the kill, so a long kill no longer
  makes a cooldown look late.
- **Ability findings** no longer say things like "about 177 DPS of those 71".
- **Running from source:** the page and the server say so when their port is taken, instead of never answering.

## v0.9.10 (22 December 2026) · Windows package

The newest WoWSims, and fixes from another review of the whole code.

### WoWSims Forever 1.0.122 (from 1.0.101)

- **Items:** hotfixes as of 22 December, four new items, and proc rates counted again from the logs for many weapons and
  trinkets. 21 items now have the stats they take away (Sonya's Darkened Glaive, Grips of Fading Life).
- **Bosses have a creature family.** About 40 items hit some families much harder: Prism of Duality does three times
  its damage to Elves (Tracker Stillwind, Elder Minderel), Secare'alas' proc to Winged bosses (Umbrinoth, Ravus and Darlissa),
  Rotcleaver to Plants (Nythus). The sims left that out, so those items came out too weak on those bosses.
- **Creature types for five more bosses:** Council of Thorns, Ravus and Darlissa, Del'lynar Songwood, Umbrinoth and Sonya
  Darkhallow.
- **Arms** uses Slam in the execute phase too, and Cleave from 30 rage instead of 40.
- **Scroll of Cat Familiar** is recognized and simmed when the log shows its buff. The log's list of buffs at the pull
  leaves it out, so one read before the pull can be missed.
- **SM/Ruin warlocks** keep their own rotation. WoWSims dropped it, and its replacement did less than half the damage with
  those talents.

### Fixed

- **A rune is no longer lost behind a healthstone:** if you used both, the sim's rotation got the healthstone.
- **Sims start again when you come back to a fight.** Leaving a fight while its sims ran stopped them, and coming back
  showed "Simming…" forever.
- **Your parses show again for players outside the EU.** WoW Forever's servers ("Normal", "PvP") have the same name in
  every region, and once one player was found in a region, everyone else was only looked up there. The region is now
  remembered per report.
- **A page left open during an update no longer goes blank.** It reloads itself once to get the new version, and a page
  that fails to load says so, with a button to reload.
- **"Continue" on the front page** opens the tab and comparison you were on, not just the fight.
- **Gear:** a top ring or trinket you wear in the other slot now counts as "same as yours".
- **Tank potions have their own names** (Major Healing Potion instead of TBC's Super Healing Potion), and every rank of
  healthstone is listed.
- **GCD usage** no longer counts a global cooldown past the end of the fight.
- **Single-target blessings** count as the greater ones when the findings list raid buffs you lacked.
- **World buffs in the consumes scenario** use the best uptime when a buff shows under two IDs, as your own setup does.
- **More sims than allowed could run at once** on a server that sims itself, when one finished just as another started.
- **Peers from your own kill:** the raid's deaths no longer include a hunter's Feign Death.

### Changed

- Without a group to compare with, the findings also list missing enchants.
- The Windows starter rebuilds the page when only server or data files it uses have changed.

### Faster

- Browsers keep the page's own files between visits, and the logo is 40% smaller.
- Looking up parses asks Warcraft Logs less: a report from one region isn't searched in another.
- Less repeated work in the idle gap comparison and in healer and tank fights.

## v0.9.9 (19 December 2026) · Windows package

### Fixed

- **Battle Shout, Leader of the Pack and Moonkin Aura no longer show low uptimes that weren't real.** WoW Forever's
  log only shows these buffs when they change: a player who had one at the pull and kept it all fight has no event,
  so Warcraft Logs left them out (in one kill, 8 of 20 players looked like they had no Leader of the Pack). Such
  a player now counts as having it all fight when someone in the kill brings it: a warrior, a feral or guardian
  druid, a moonkin, or a Marksmanship hunter. Real gaps still count: an expired Battle Shout, a late rebuff, or the
  caster dying or shifting out of form. This applies to the raid pages, the analysis and the sims, so more sims now
  get these buffs, as they had them in the raid.
- **Trueshot Aura is gone from the raid buffs.** It gives only ranged attack power in WoW Forever, so it's now an
  uptime on each hunter's own analysis, under the same rule, and only hunters are told when they lacked it.
- **Battle Shout and Blessing of Might no longer count hunters** on the raid page: they give only melee attack power,
  so a hunter without them lost nothing. Hunters aren't told when they lacked Blessing of Might either.

## v0.9.8 (19 December 2026) · Windows package

A round of fixes from a review of the whole code.

### Fixed

- **Healer and tank pages on your own key work again.** Since v0.9.0 the browser code for them pulled in a file
  that only works on the server, so they failed to load. A test now checks that nothing in the browser's code
  imports Node modules.
- **One failing sim no longer fails the whole Sim tab.** A compared player or a what-if that WoWSims rejects is left
  out with a note; for tanks, a peer or a gear swap with a warning. Only your own sim failing still fails the run.
- **Browser sims:** a sim stuck for 10 minutes fails and its worker is replaced, instead of the worker being given
  the next sim. A result that doesn't reach the server is sent again before the run gives up. Opening the same fight
  twice runs its sims once, and leaving a fight stops its sims, so they don't keep your cores busy.
- **Warcraft Logs requests time out** after 60 s (rankings after 30 s) and are tried again, on the server and in
  the browser, instead of a hung request holding up a page for good. Waiting out a rate limit no longer blocks
  other requests, and one visitor's slow or rate-limited key no longer holds up everyone else's.
- Visitor mistakes (a trash fight, a player who isn't in the report, a character below level 60) answer as such
  instead of as a server failure.
- Logs in other languages: renaming abilities to the game's names no longer changes the cached copies other requests
  share.
- An event view longer than 50 pages is logged as cut off instead of silently ending early.

### Security

- The site sends a Content-Security-Policy and other security headers.
- A local install only answers requests addressed to `localhost`, so a web page can't reach it under a name of its
  own.
- Tank analyses that browsers send for sims are checked more strictly, can't replace one already there, and have a
  memory cap; analyses whose sims are running are never dropped to make room.
- Per-visitor limits can no longer be overshot by one large request.
- **Update Parse Mirror** checks the download's checksum before it replaces anything.

### Faster

- **Sims you've run before come from your browser's cache.** Every sim uses the same random seed, so the same
  request gives the same result: a second analysis of the same boss and spec reused 20 of its 36 sims, 56 s → 24 s.
- **The hosted site runs 500 sim iterations instead of 1,000**, about half the time. On a Bandalar kill no shown
  percentage moved by more than 0.33 points and no what-if by more than 2 DPS, inside the ± the page shows. Local
  installs keep 1,000 (2,500 with the command line sim).
- **The page's first download is less than half** (231 → 104 kB gzipped): the healer, tank, raid, guild and progress
  pages load when first opened.
- **The sim download is 4.9 MB instead of 6.8** on the hosted site (brotli).
- Armory lookups start as soon as a player's casts are in, instead of after all their other requests, so they no
  longer add up to 4 s at the end of an analysis.
- Recent Warcraft Logs answers are kept parsed in memory, which takes about two thirds off a cached analysis's CPU.

### Changed

- The server's routes moved from `server/index.ts` to `server/app.ts`, which tests run with a fake Warcraft Logs
  client, and the fight collector is split into smaller tested parts. New tests cover the routes, the request core,
  partial sim failures (DPS and tank), stuck sim workers and the collector, and whole fights replayed from recorded
  Warcraft Logs answers (`scripts/record-fights.ts`).
- The disk cache is trimmed every hour, with the armory lookups.

## v0.9.7 (19 December 2026)

### Changed

- **WoWSims Forever 1.0.101** as the sim (from 1.0.74): item database and hotfixes as of 19 December, raid loot from
  Valdrus Blackthorne, the Council of Thorns, Darlissa and Umbrinoth, measured proc rates for a dozen weapons and
  Darkmoon Card: Heroism, Elemental Sharpening Stone's crit on both hands, druid form specials without weapon procs,
  a paladin's new judgement replacing their previous one, Fury warriors' Whirlwind before Execute and Enrage's
  3 second rule.
- **Rogues use Slice and Dice when they did.** The sim's rogue rotation now only casts Slice and Dice when told to
  (before, it did with Improved Slice and Dice talented), so it's switched on for rogues who cast it in the log, like
  Backstab, Expose Armor and the openers.
- The rogue and Protection warrior talent builds used when a log has no talent tree follow the sim's new presets
  (rogues: Combat BS, Combat Venom and Hemo Seal Fate are new).

## v0.9.6 (16 December 2026)

### Changed

- **Sims on the website are about twice as fast.** On the website the sims run in your browser, where each sim runs
  on one core, and an analysis is about 36 sims. They now run 1,000 iterations each instead of 2,500: on an 8-core
  pc the sims of a Bandalar kill take 35 seconds instead of 78. Over six specs every number moved by at most 4 DPS,
  inside the ± the page shows, and the findings stayed the same. The Windows package, which sims with WoWSims'
  own program on all your cores, keeps 2,500.

## v0.9.5 (16 December 2026) · Windows package

### New

- **Warlocks Hellfire the adds.** A warlock who cast Hellfire in the log now Hellfires the adds in the sim too: it steps
  in and channels Hellfire while three targets are close, ahead of its DoTs, as the Affliction warlocks on Bandalar did.
  Affliction keeps its DoTs and curse on the boss instead of the sim's habit of DoTing every add, so its sims fight
  the adds again (v0.9.4 kept them on the boss alone). An Affliction warlock on Bandalar went from 96 % of a boss-only
  sim to 84 % of one with Hellfire, about the same share of damage on the boss as in the log. A warlock who never cast
  Hellfire doesn't get it in any rotation.

### Fixed

- **Play by ability counts the adds on both sides.** Since v0.9.4 the sim's side of each row had its damage on the adds
  and the log's side only the boss, so a spell that hits the adds looked far behind its sim: Hellfire was a warlock's
  top "Fix first" at 87 fewer hits a minute than the sim. Now the log's damage and hits on the adds count too, and the
  rows add up again. A Frost mage who Arcane Exploded the Treants instead of Blizzarding them now sees both sides of
  that swap: Blizzard 581 DPS behind the top 10, Arcane Explosion 469 ahead.

## v0.9.4 (16 December 2026) · Windows package

### New

- **The sims fight the adds.** Warcraft Logs ranks damage on adds, and the sim used to have the boss alone, so AoE
  players read far over it on bosses like Bandalar. Now every sim (yours, each top player's, the what-ifs) fights the
  adds its player hit, each from their first hit on it to its death, and switches to its AoE spells (Blizzard,
  Multi-Shot, Whirlwind...) while three or more targets are up. A Frost mage who Arcane Exploded Bandalar's Treants
  went from 116 % of his sim to 95 %. Rotations without AoE in WoWSims (Arcane and Fire mages, rogues, Shadow, Feral,
  Retribution) stay on the boss, Affliction's sim keeps the boss alone (its rotation DoTs every add and loses damage),
  and the note under the findings says which you got. A small patch of ours to WoWSims makes the adds come and go.
- **Damage on adds is compared.** The Rotation tab shows your share of damage and your DPS on adds against the top
  10's, Casts per minute lists the spells that did the damage on adds (Blizzard, Hellfire...), and when they did
  clearly more on the adds a finding names their spells against yours: "Blizzard on the adds: Top players did a
  median of 602 DPS on adds; you did 475. Their damage on the Treants came mostly from Blizzard (10 casts on average)
  and Cone of Cold (9); yours from Arcane Explosion (44 casts)."

### Fixed

- **Blizzard and Volley count as casting time.** They're channels with one cast in the log, so their whole channel
  was counted as idle: on Bandalar the top Frost mages looked idle for 80–170 s of a 3–5 minute kill, and anyone
  casting Arcane Explosion instead looked far more active. Now they're at 8–30 s, like the rest.

### Changed

- **WoWSims Forever 1.0.74** as the sim: Arms warriors Slam fast ahead of Mortal Strike, Execute under it and swap to
  Whirlwind at four or more targets (which the adds now reach), Oil of Immolation is a consumable, and items' spell damage against
  Beasts and attack power against Giants count. The new camp structure buffs aren't in any raid log, so the sims
  leave them out.

## v0.9.3 (16 December 2026) · Windows package

### New

- **Weaving hunters are simmed weaving**, as often as they did: the share of their Auto Shots followed by a melee
  swing, which the new WoWSims sets per hunter. Before, a weaver was simmed standing at range. On 28 top Survival
  weavers the sim now puts them at 96 % of their sim (median) instead of 114 %. Weavers get two what-ifs: **Full melee
  weave** (a swing after every Auto Shot) and **No weaving**.
- **Thunder Clap and Demoralizing Shout** are on the raid and guild pages' boss debuffs: they cut the damage the tanks
  take.
- **Your own death is marked at the top of every analysis** (DPS, healer and tank, on every tab): when you died, how
  long you were dead and how much of the kill that was, and when a resurrection brought you back. Before, a DPS
  analysis only said so in a small note under the findings, and the healer and tank analyses not at all. A hunter's
  Feign Death doesn't count, and a Holy priest dies when Spirit of Redemption ends, not when it starts.

### Fixed

- **Debuffs that share a slot are one row.** In WoW Forever they don't overwrite each other and can all be up, but
  only one works. "Faerie Fire or Curse of Recklessness" and "Demoralizing Shout or Roar" each show the time any of
  them was up, on the raid, guild and tank pages; the Demoralizing slot also counts a paladin's Vindication, a priest's
  Hex of Weakness and a bat's Demoralizing Screech, as the sim does. The sim counts a slot as up when its debuffs
  covered 40 % of the kill between them, not only when one did alone, and now also gets another paladin's
  Vindication, Hex of Weakness and Demoralizing Screech.
- **Leader of the Pack and Moonkin Aura are one raid buff**: either gives the whole raid the same crit. The raid page
  counts it over everyone, and a player with either one isn't told they missed the other.
- **Improved Shadow Bolt, Shadow Weaving, Improved Scorch and Winter's Chill** are off the raid page's boss debuffs:
  in WoW Forever they raise only their own caster's damage.

### Changed

- **WoWSims Forever 1.0.72** (from 1.0.52): item database and hotfixes as of 16 December, the warrior changes of
  16 December (Enrage, Spearing Strike's rage, Iron Will at 3 ranks, new Fury and Arms rotations), weapon proc rates,
  demons taking the warlock's attack and cast speed, Spell Piercing, Spirit health regen and more. The Fury, Arms and
  Elemental talent builds used when a log has no talent tree follow the sim's new presets.
- **A DPS analysis asks Warcraft Logs about 10 % less** (85-105 requests instead of 95-117 for a kill no one has
  analysed yet): each player's long buffs and their combatant info at each pull, both over the whole log, come in one
  request instead of two (a warlock's Demonic Sacrifice check asked for the combatant info a third time). The
  analyses are the same as before, checked on four players' analyses and two raid pages.
- The Demonic Sacrifice check compares each kill's food by the spell's name: Warcraft Logs now sends some auras'
  names in combatant info as empty.

## v0.9.2 (14 December 2026) · Windows package

### New

- **Install guide** for the Windows package, for people without technical know-how: download, start, and how to get
  the Warcraft Logs key and client, step by step, with what to do when something goes wrong
  ([docs/install.md](docs/install.md)).

### Fixed

- **Tank debuffs count from anyone.** Thunder Clap, Demoralizing Shout/Roar, Sunder Armor, Faerie Fire and the
  Judgements on the boss now show their uptime from the whole raid, not only the tank's own: another warrior's
  Thunder Clap slows the boss just as well. Lacerate still counts only your own, as each druid's stacks separately.
- **New flasks the log never names** now show, also one kept all night. A pull's Stamina, Intellect and Spirit are
  checked against what the player would have without one, from the sim's numbers: class, race, gear, own buffs and
  talents, with the raid's buffs, the race and random item suffixes tried both ways. A pull gets an answer only when
  every way agrees; tested on 2,451 pulls with a flask the log named, it never called a new flask wrongly. Pulls
  without a known flask are also compared with each other, so 30 more Stamina after a kill than before it is a new
  flask.
- **Stamina food no longer passes for a new flask** between two pulls: pulls are compared only when the player's
  own Stamina, Intellect and Spirit buffs match.
- **Faster sims on long kills.** Past 5 minutes the sims use fewer iterations, in proportion to the kill's length:
  each iteration of a long kill averages over more time, so the noise stays the same. An 800 s Onyxia kill's sims
  took a third of the time.

### Changed

- **WoWSims Forever 1.0.52.** Its bosses now swing with a larger attack power share, so the tank sims' boss fit
  uses the new number.

## v0.9.1 (12 December 2026)

### Fixed

- **WoW Forever's new flasks** (Natural Accuracy, Aggression, Precision and Swiftness) now show on the raid and
  guild pages and in the analysis. The log's combatant info doesn't list them, so they showed as "elixirs, no
  flask". Parse Mirror now finds them from a flask event elsewhere in the log, or from the player's Stamina
  against their other pulls: 30 more than with an old flask is a new one. The log doesn't say which new flask that
  was, so it's the one the player used elsewhere in the log, else a guess by spec, marked "(guessed)": Aggression
  for melee, hunters and tanks, Accuracy for casters, Swiftness for healers.
- **Flask of Natural Swiftness** no longer shows as Flask of Natural Accuracy: the game gives its buff that name.
- **The sim gives the new flasks their 2 %.** It only does so in Hyjal Summit and the Barrow Deeps, and Parse Mirror
  didn't tell the sim which raid the fight was in, so a Flask of Natural Aggression only added its Stamina.

## v0.9.0 (12 December 2026) · Windows package

Parse Mirror now runs on **WoW Forever**. TBC Anniversary is removed entirely. Fury and Arms Warrior, all
three Rogue specs, Enhancement and Elemental Shaman, Retribution Paladin, Feral Druid (cat), all three Mage, Warlock and Hunter specs, Shadow Priest and Balance Druid have the full analysis and sim, and all three tank specs (Protection Warrior and Paladin, bear) have the tank analysis with Forever's threat and the tank sim; the rest of the pages work from the log. See [docs/forever.md](docs/forever.md).

### New

- **WoW Forever logs** from forever.warcraftlogs.com. Report data is fetched through
  classic.warcraftlogs.com, where the v1 API exists.
- **Raid kills** from Hyjal Summit, Barrow Deeps and Onyxia, compared with the top 10 of Warcraft Logs' rankings,
  which opened with the raids on 9 December. Every Boss actor of a council fight counts as the boss (Bandalar's
  five, the Time-Lost Battalion's three), and so does Sylvestris Dusksong, whom the log types as an NPC. The
  landing page's examples are kills from the guild's own Hyjal Summit raid. Dungeon runs aren't boss fights: they're left out of the boss lists, also
  in reports that mix them with raid kills. (Before the raids opened, dungeon boss pulls were analyzed as a test
  mode; it's gone.)
- **The Windows package asks for a Warcraft Logs v2 client** besides the v1 key: WoW Forever's rankings and
  parses are only in the v2 API, so without one a local install has no Top 10. It's tested before it's saved, an
  install from before is asked once on its next start, and Enter skips it.
- **Talents from the log.** Forever logs only have the talent tree as trait IDs; they're translated into
  the sim's talent string, so the sim uses your own talents.
- **Comparison without rankings.** For a boss nobody has a ranked kill on yet, besides
  "Top 10" and "Same gear, a step ahead" there's "Other logs" (other players of your spec on the same
  boss in the report and in up to five reports you paste) and "Your sim" (your fight against the sim of
  your own setup). By default the top 10 is picked, otherwise other logs, otherwise your sim, and the page says
  why. With fewer than three players in the group the sim isn't scaled.
- **WoWSims Forever 1.0.43** as the sim, in the browser and on the server. `npm run update-wowsims` builds a new
  release, extracts data, generates the request types and runs a smoke test of the WebAssembly sim,
  so a renamed field is caught before a visitor sees it. The sim's version is shown at the bottom of the page.
- **Keeping up with the sim:** `npm run check-wowsims` lists newer WoWSims releases with their notes and the
  changed files that matter here (sim files Parse Mirror reads, protos, simulation code per class), and
  `npm run update-wowsims -- --latest` downloads and builds the newest one. The dev server says when one is out.
  From 1.0.31 to 1.0.34: Enhancement's rotation moved to a new file, Rogue's rotation and presets changed, and the
  Protection Paladin's default build changed; the presets copied from the sim follow. The tank sim fits the boss's
  hits from the log, so the sim's new default raid boss melee doesn't change it.
  1.0.35 brings the December 8 hotfix data, Warlock and Enhancement rotation changes (Enhancement swaps to Manual
  Crowd Pummeler only when the player has one) and new item procs (Demonslaying, The Needler).
  1.0.36 brings the items with the December 9 hotfixes, and Iceblade Hacker and Dreadfrost Saber no longer proc
  from hits that deal no damage (Sunder Armor); the Frost Mage and bear rotations changed.
  1.0.37 and 1.0.38 bring the Hyjal and Barrow Deeps items, Onyxia's loot and the Tier 1 token gear (before them, a
  player in Deathbringer or a Hyjal bow was simmed without the weapon), the hunter's new ranks and ammo.
  1.0.39 to 1.0.43 bring the 71346 item hotfixes, hunter rotations that downrank when mana runs short and set the
  weave per playstyle, and stronger low-rank shields.
- **Fury on Forever:** hit from gear and weapon skill (8 % miss on special attacks against a level 63 boss,
  6 % with +5 skill), Furious Precision, Forever's spell IDs (Reckless Swings, Spearing Strike,
  Victory Rush), an APL for two-handers, and APL groups for Sunder Armor, Overpower, Rend, Hamstring
  and Recklessness that follow what you cast yourself. World buffs (Rallying Cry, Songflower,
  Warchief's Blessing, Zandalar, Fengus) are simmed by their uptime, and Windfury Totem is found from
  its damage row. Consumables are found by buff ID with flask and elixirs together, plus jujus.
- **Arms Warrior** with the sim's Arms APL in Battle Stance: Mortal Strike, Slam, Overpower, Rend,
  Spearing Strike and Sweeping Strikes. Recklessness, stance dance, Hamstring and Sunder Armor are simmed
  when you used them yourself. Arms is found from Warcraft Logs' icon or, without it, from the talent split.
- **Rogue** in all three specs (Assassination, Combat, Subtlety) with the sim's rogue APL, which picks
  Mutilate, Hemorrhage or Sinister Strike from your talents. Backstab, your own Expose Armor,
  an opener from stealth, Ambush and Vanish are only simmed if you used them. Poisons are found from your damage and
  simmed next to stones and oils; the findings say so if the group used a poison you lacked.
  Weapon Expertise counts in the boss's dodge.
- **Enhancement Shaman** with the sim's Enhancement rotation: Stormstrike, Flame Shock, Earth Shock,
  Lightning Bolt at five Maelstrom Weapon stacks and Fire Nova. The sim drops Windfury, Strength of
  Earth, Mana Spring and Magma Totem itself, so other shamans' totems of those kinds don't count on top. Your imbue
  is found from your damage (Windfury Weapon when the log doesn't show one), and Rage of the Farseer is used when you
  used it.
- **Retribution Paladin** with the sim's three Retribution rotations: default (Unsealed Wrath, twisting Seal of
  Command and Seal of Righteousness on Echo stacks), Holy Shock (with that talent) and Unsealed Wrath with Seal of
  Fury (if you cast it). The judgement you kept on the boss for the raid (Crusader, Wisdom or Light), and your
  aura, come from the log. Which seal and which judgement you kept up isn't compared with others', since it
  follows build and raid assignment.
- **Feral Druid (cat)** with the sim's adaptive cat rotation: Shred (or Claw), Rake, Rip, Ferocious Bite with
  Predatory Discipline and Shifting Power, opening from Prowl. Faerie Fire is only kept up if you cast it.
  Warcraft Logs gives bears the same "Druid-Feral" icon as cats: if you were in bear form longer than in Cat Form, you get
  the tank page.
- **Arcane, Fire and Frost Mage** with one of the sim's five mage rotations, picked from your talents: Arcane (Arcane
  Wrath, Missile Barrage, Arcane Blast), Arcane with Fire fill (Pyroblast on Heating Up), Fire (Scorch to five stacks,
  Fire Blast, Fireball), Frostfire Bolt (if you cast it) or Frost. Your armor comes from the log; Arcane Power
  and Combustion are used when you used them. Forever logs Arcane Missiles as one cast per missile and nothing for the
  channel itself, so the missiles are folded into one cast; otherwise ten Missile Barrage procs counted as 47 casts.
- **Affliction, Demonology and Destruction Warlock** with one of the sim's five warlock builds, picked from your
  talents: Affliction with Wrack (or SM/Ruin without), Demonology with Searing Pain (Fire Brand) or Shadow Bolt
  (Shadow Brand), or Destruction. Your demon (only one that did damage; an Imp in phase shift for Blood Pact
  doesn't attack), Demon Armor and your curse (Elements, Recklessness or Weakness) come from the log. Demonic Sacrifice
  is the sim build's (Imp or Succubus) when you have the talent; see the testing notes. Suppression counts in hit.
- **Shadow Priest** with the sim's Shadow rotation: Shadow Word: Pain and Devouring Plague kept up, Mind Blast and
  Shadow Word: Death on cooldown, Starshards when it beats Mind Flay, Inner Focus with Mind Flay, and Mind Flay
  clipped after the third tick. Your race's own spells (Elune's Light, Eureka!, Shadowguard) are used when you have them.
  Shadow Focus counts in hit.
- **Balance Druid** with the sim's Balance rotation: Moonfire and Insect Swarm kept up, Starfire while Eclipse has
  charges (each Wrath gives charges that make the next Starfires faster), otherwise Wrath, and Read Leyline in
  the opening for High Order Skyborne. Innervate is only cast if you cast it: on yourself if you did,
  otherwise on someone else, so you only get Dreamstate's share back. Nature's Reach counts in hit.
- **Elemental Shaman** with the sim's Elemental rotation: Flame Shock kept up, Lightning Mastery (Forever's
  Elemental Mastery) when Flame Shock is up, Chain Lightning outside Lightning Mastery, otherwise Lightning Bolt, and
  Searing Totem kept down. The sim drops Strength of Earth, Windfury and Mana Spring Totem itself, so other shamans'
  totems of those kinds don't count on top, and Mana Tide under half mana when you have the talent. Lightning Mastery
  is used when you first used it. The logs call it "Master of the Elements" or "Lightning Mastery"; the page
  shows the sim's name. Tidal Focus counts in hit.
- **Beast Mastery, Marksmanship and Survival Hunter** with the sim's turret at range (Aimed, Arcane and Sniper Shot;
  with Summon Hawk first if you called hawks), or its melee rotation (Raptor Strike, Mongoose Bite and Strider Kick) if
  you stayed in melee. Weavers are simmed as turrets: the sim's weave swings between every Auto Shot, more than most
  bosses allow, and the top Survival hunters weave a fifth to a third of that. A weaver whose melee attacks did 3 % or
  more of their damage gets a "Full melee weave" what-if, with their melee DPS from the log (one top Survival hunter:
  139 DPS, 18 % of his damage; the full weave sims 247 DPS above his turret). The top Survival hunters now do 88–89 %
  of their sim instead of 72 %. Aimed Shot, Arcane Shot, Multi-Shot,
  Sniper Shot and Summon Hawk are only used if you used them, and Rapid Fire and Bestial Wrath when you first used
  them. The pet's family comes from its abilities (Forever's families) and its uptime from the log; without a pet (Lone
  Wolf) none is simmed. Arrows and quiver aren't in the log: Thorium Headed Arrow and Ancient Sinew Wrapped Lamina
  are assumed as in the sim's builds. Surefooted counts in hit.
- **Auto Shot casts are compared with the sim.** The sim's Auto Shots didn't count as casts, so Play by ability showed
  0 in the sim; now they count, so lost shots (e.g. from walking) can be seen.
- **Totem damage in Play by ability.** Searing and Magma Totem's damage showed as 0 under the totem and ended up in "Other",
  while the sim showed the totem's damage. Now the totem's hits count under the totem's name on both sides.
- **Enhancement Shaman: Tidal Focus also gives hit** (1 % per rank, melee and spells), and the sim's build takes 2.
  It didn't count in the hit check before.
- **The hit cap and the boss's dodge follow the boss's level**, as in the sim's table: 17 % spell miss, 8 % for special
  attacks and 6.5 % dodge against a level 63 raid boss.
- **The spell hit cap is 17 %**, not 16 %: a level 63 boss gives 17 % spell miss, and Forever has no 1 % floor.
  Mage, Warlock and Shadow Priest showed a cap 1 % too low.
- **Feral Druid: Nature's Reach also gives melee hit** (2 % per rank), and both of the sim's cat builds take it. It
  didn't count in the hit check before. A cat's Innervate is now only used in the sim if you cast it on yourself.
- **Weapon totems from hits per swing.** Windfury and Flametongue Totem aren't buffs in the log, only
  their hits. Now they only count in the sim when hits per swing show the totem was up at least 40 % of the fight
  (Windfury procs on about every fifth swing, Flametongue on every one). Before, three Windfury hits gave the totem the whole
  fight. Flametongue Totem is now simmed too.
- **Undead is found from Touch of the Grave**, Forever's passive racial that's only seen as damage. Before, the race was a
  guess for Undead without a cast racial.
- **Race from the official armory.** If the log shows no racial, the player is looked up in Blizzard's WoW
  Forever armory in the report's region (the same name can be another character in another region, so the class must
  also match). Only players who aren't found still get a guess, marked "(guess)".
- **Another race's racial isn't a finding.** "Eureka! not used" came up for a Night Elf, because a Gnome among the
  other players used it; racials are now only counted for players of that race. Eureka! now also shows that you're a Gnome.
- **Forever's three raids** are known: Onyxia's Lair (40), Hyjal Summit (20) and Barrow Deeps (10), which
  open on 9 December. Onyxia is set up as Dragonkin; the other bosses' IDs come with the first
  kills (`scripts/dev/raid-encounters.ts` shows them).
- **A DPS warrior who tanked** is no longer judged as DPS. If you took at least a third of
  the boss's melee damage, the page says so at the top, and the findings about rotation and cooldowns are left out, since
  the comparison and the sim assume a DPS player behind the boss. Players who tanked aren't used
  as "Other logs" either.
- **Totems' own damage doesn't count as casts.** Windfury Totem's extra swings and Searing Totem's shots showed
  as casts of the totem and as time on the global cooldown.
- **Trinket guardians and procs** (Battle Chicken, Flame Wrath) are paired with the sim under their own names.
- **Rankings and parses from Warcraft Logs v2.** Forever's rankings only exist in the v2 API. The server fetches
  them with its own v2 client (`WCL_CLIENT_ID`, `WCL_CLIENT_SECRET`) and answers in the same shape as before, so
  top 10, raid rankings and parses work when Warcraft Logs opens them. The browser's reader fetches them
  through the server (`/api/wcl/*`), since a v1 key can't read v2. Empty answers are only remembered for 15 minutes,
  so the page notices quickly when rankings open.
- **Protection Warrior on Forever.** Threat follows WoWSims Forever: Defensive Stance +80 %, Defiance 7/13/20 %
  by your talents and only with a shield, Heroic Strike, Cleave and Shield Slam by rank, Revenge ×2.25, Sunder
  Armor 206 + 5 % of your attack power, and rage threat multiplied by stance. Battle Shout gives no threat.
  Anticipation counts 4 defense per rank. The Sim tab is back for warriors with the sim's Protection rotation, and
  the sim's tank is healed as you were, so Last Stand and Shield Wall don't go off on every pull.
- **Situational cooldowns only when you used them.** The Protection sim uses Retaliation, Recklessness, Death
  Wish, Shield Wall and Last Stand when you first used them in the log, otherwise never. Before, it cast
  Retaliation before every pull. Fury and Arms do the same with Retaliation. If the cooldown needs another stance than
  the rotation's (Retaliation in Battle Stance, Recklessness in Berserker Stance), the sim swaps there and back,
  as a player does. A Retaliation cast before the pull (the buff is up from the start) stays before the pull.
- **Stance from abilities.** Warcraft Logs shows stance swaps in a pull, but not the stance a warrior had from
  before. Without it in combatant info it's found from what the warrior cast before the first swap: Revenge and Shield
  Block only in Defensive Stance, Overpower in Battle Stance, Whirlwind in Berserker Stance (the game's own
  stance requirements, extracted from the sim to `warrior-stances.json`).
- **Crit immunity for warriors** is measured on Shield Block: it pushes crits off the boss's hit table while it's up,
  and 440 defense can't be reached in current gear. The finding "Not crit immune by gear" no longer comes up for
  warriors; crits are counted instead while Shield Block was down.
- **The tank page reads Forever logs:** health is logged as points, not percent (effective health showed 0.2k), and a
  stance from before the pull isn't in Warcraft Logs' buff table. It's now taken from combatant info and
  the stance swaps, so stance uptime and the threat multiplier fit.
- **Protection Paladin on Forever.** Righteous Fury is +80 % threat, and +90 % more on Holy (×3.42 in all), Holy
  Shield's damage +20 % (also from a Shieldsworn Holy Strike), and Iron Creed +10/20/30 % on Holy Strike by your
  talents. Anticipation counts 4 defense per rank. Righteous Fury is cast before the pull and Warcraft Logs shows it
  nowhere in the pull, so it's read from your Righteous Fury casts earlier in the log; before, every paladin showed
  0 % uptime and threat without it. The Sim tab is back for paladins with the sim's Protection rotation (Seal of Fury,
  or Seal of Righteousness if you used that instead), and Templar's Bulwark only when you used it.
- **Bear on Forever.** Bear form is +115 % threat (×2.15), Maul ×1.2, Swipe ×1.75, Lacerate ×1.5 on the hit and ×2.3 a
  tick, Primal Bite ×2.1, Faerie Fire 120 in bear form and Demoralizing Roar 48; Feral Instinct is no longer threat.
  Rage threat takes the form, except Blood Frenzy's, and Enrage's rage ticks, which the log doesn't show, are added
  from the cast. Dire Bear Form from before the pull is read from earlier in the log as Righteous Fury is (or from bear
  abilities in the pull); before, bears showed no form and threat without it, and a bear with the cat's icon could get
  the DPS page. The Sim tab is back for bears with the sim's Feral Bear rotation, and Barkskin and Frenzied
  Regeneration only when you used them.
- **Healing makes threat**, as in the game and WoWSims Forever: half a point per point of health restored (overhealing
  makes none), Holy Light, Flash of Light and Holy Shock's heal half of that, split between the enemies. It counts for
  every tank and shows on the Threat tab under the heal's name. Absorbs, and heals and mana with the game's no-threat
  flag (a paladin's Shield Specialization mana), make none; before, Shield Specialization's mana counted.

### Changed

- Tank numbers (defense, armor, crit immunity at 440 defense) and the healers' base health are computed for level 60 against
  a level 63 boss.
- **Healers on WoW Forever.** The healer page reads Forever's healing: its own heals (Penance, Holy Binding,
  Light's Vigil, Riptide, Wild Growth, Bloom) tell a bare class icon's spec apart, procs that heal on their own (Holy
  Binding, Divine Aegis, Bloom, Light's Vigil, Prayer of Mending) no longer count as overheal by your own choice, Dark
  Sacrifice counts as a mana cooldown, and TBC's Divine Illumination, Symbol of Hope and Arcane Torrent are gone. Checked
  on 30 healers' dungeon boss pulls: mana, healing and casts read right.
- **Peers from your own kill:** until ranked raids give peers, a healer is compared with the other healers of the same
  spec in the same kill ("Your own kill").
- **The healer score is off** until it's fit on WoW Forever raid kills: its pool is from TBC kills, which heal on another
  scale. The uneven-split and held-back checks, which use the same pool, are off with it.
- **Damage taken counts absorbed damage** on the healer pages, as healing counts the shields that absorbed it. A
  Discipline priest's healing showed as up to seven times the raid's damage taken.
- Carrion Swarm (Anetheron) and Shadow of Death (Teron) are found by the boss's and the debuff's name, since Forever's
  Hyjal has its own ids.
- **Play by ability** counts poisons and bleeds that are only ticks in the log (Deadly Poison) as ticks on
  both sides, and a spell you cast but the sim never used is compared on casts.
- **Starting rage from the log.** The sim started every warrior with 50 rage. Now it gets the rage you had at
  the pull, from the log's rage graph: the last reading in the 5 seconds before the pull, otherwise 0, because rage
  decays out of combat without being logged. In dungeons it ranges from 0 to 70; on a 36-second
  pull, 50 rage is worth about 5 % DPS in the sim.
- **Death Wish** is logged in Forever as a debuff on the warrior. It's now read from there, so its uptime and
  length in the cooldown timeline are included.
- **Deep Wound** has no casts in the log, but one per crit in the sim. Play by ability now compares
  the log's hits with the sim's ticks instead of showing 0 casts.
- The finding about a missing stone or oil on the off hand no longer comes up with a two-hander, a
  shield or a held-in-off-hand item. The findings' titles keep spell names ("Low Bloodthirst cast
  efficiency", "No main-hand stone or oil").
- The finding about hit over the cap no longer says the white swings use it when you don't dual wield;
  in Forever a two-hander's white swings have the same cap as special attacks.
- Raid debuffs that don't exist in Forever (Misery, Mangle, Expose Weakness) are removed from
  the raid check, and texts about drums, Bloodlust and gems are gone.
- **Docs, changelog and release notes are in English** from this version on. The doc files got English names
  (`docs/architecture.md`, `docs/operations.md`, `docs/new-spec.md`, `docs/sim-accuracy.md`,
  `docs/developer-tools.md`, `docs/images/`), and the Windows package's update file is now "Update Parse Mirror".

### Fixed (pre-release review)

- **Rankings and parses for Forever characters.** Warcraft Logs' v2 API doesn't find Forever characters by name and
  server (two-part names, "Normal"/"PvP" servers), so every parse lookup came back empty. Characters are now found by
  their ID from the report they were ranked in, with the name lookup as a fallback.
- **Might of Stormwind** is simmed like Warchief's Blessing (15 % attack speed and spell haste, 300 health, 10 mp5),
  and a world buff that shows under two spell IDs counts once, at its best uptime.
- **The raid check's hit column** works again on Forever: hit from gear rating, talents and weapon skill against the
  cap for the boss.
- **Flasks and elixirs in the raid check:** "Elixirs, no flask" replaces TBC's battle and guardian elixir pair, since
  Forever lets a flask and elixirs stack.
- **Bloodlust** columns and texts only show when a log has them; Forever has none (and no drums: the drum
  column, finding and consume are gone).
- **Cat Form and Moonkin Form uptimes** are gone: a form taken before the pull isn't in Forever logs, so cats and
  moonkins showed 0 %.
- **Buffs and totems are raid-wide.** In WoW Forever every buff and totem reaches the whole raid (only a shadow
  priest's Dark Inspiration and Tremor Totem stay in the party), so nothing works out parties any more:
  - The sims assume the usual totems from any shaman in the raid: Strength of Earth and Grace of Air for physical
    DPS, Mana Spring for those who use mana. Windfury Totem is still found from its hits. It shares the air slot
    with Grace of Air, so with Windfury's hits and only one shaman, Grace of Air isn't assumed.
  - The whole-raid page's **Parties** panel is replaced by **Raid buffs**: each raid buff's coverage per kill, the
    share of the players it helps that had it, times the share of the kill. It sits next to the boss debuffs.
  - One player's **Your raid setup** shows their own uptime of the raid buffs that raise their damage instead of
    their party.
  - TBC's party mana from a shadow priest's Vampiric Touch is gone from the sims.
- **Tanks compared with their own kill:** until ranked raids give peers, a tank is compared with the other tanks of
  the same spec in the same kill ("Your own kill"), as healers are.
- **Damage taken while tanking** on the tank sim tab divided by the share of the boss's melee damage, which gave every
  tank in a kill the same number. It now divides by the share of the boss's swings.
- **Play by ability's findings** for melee, procs and Windfury Totem no longer say "if you spent that time on
  something else"; those hits follow your time on the boss.
- **Page polish:**
  - The supported specs on the front page are grouped by class.
  - Play by ability's findings say how much of the gap the reason explains ("about 50 DPS of those 71").
  - A group of one shows its value instead of a "143–143%" range.
  - The gear what-if is named after the player when the group isn't the top 10 ("Woyyer Iol's gear", not "Rank 1").
  - The luck line only says "as you'd expect for the best parses" against the top 10.
  - A neck with Forever's +5 Strength shows "+5 Strength" instead of the bracer enchant's name.
  - Healer and tank pages without peers drop the "/ 0" columns, "0 of 0 peers" and "nothing stands out against
    the peers".
  - The tank stance finding names your own class's stance, form or aura.
  - The top bar stays on one row with the tank page's eight tabs.
  - The progress page says why it's empty while Warcraft Logs hasn't ranked WoW Forever.
  - The raid page's consumables hint no longer asks for TBC's battle and guardian elixir pair.
- A link opened from the search box no longer blocks on a failed report lookup, the comparison picker resets when you
  switch fights, your own name is no longer among "Other logs", and the expertise row shows the boss's dodge for its
  level.
- **From testing on the first Hyjal Summit, Barrow Deeps and Onyxia kills:**
  - Fresh kills are ranked before Warcraft Logs works out their percentiles, and showed as parse 0. They now show
    no parse yet: the raid page leaves them out of the median, the progress page says how many kills wait for one,
    and "Same gear, a step ahead" says why it has no group.
  - A death is shown: the raid page marks the kill "died at 1:37" (and doesn't pick it as the kill to start with),
    and the analysis says that DPS, idle time and Execution count the time you were dead.
  - Healers got no peers while the percentiles aren't worked out, since peers are picked from healers who parse
    well. Healers with enough kills waiting for a parse are now taken unchecked, after the checked ones, and the
    page says so.
  - A healer's casts before a tank death read "Nature's Swiftness → undefined" for casts without a target; they now
    show just the spell.
  - The tank page no longer suggests gems (Forever has no sockets).
  - Well of Sorrow's Power Overwhelming keeps a caster's mana full for about a minute at a time. The sim didn't have it
    and ran out of mana, so casters there read up to 126 % of the sim; the mana it paid for now goes to the sim as
    MP5 (a Frost Mage's sim went from 507 to 741 DPS). It also stacks every 3 s while you stand in it, each stack
    3 % attack speed and spell haste: a Retribution paladin's swing went from 3.6 s to 1.7 s at about 38 stacks.
    The sim gets the haste at its average over the kill, melee players included, and the top Retribution Paladins
    there now do 98–123 % of their sim instead of 115–135 %.
  - Food was never simmed: Forever's foods share one Well Fed aura per stat, which isn't the spell the sim lists.
    The sim now gets the strongest food behind the aura, shown as "Well Fed, simmed as Lobster Stew".
  - A mage who downranked Fireball was taken to use Magic Candle or Brimstone (they cast Fireball ranks 1 and 2),
    and the sim failed on it.
  - A rate limit on parses no longer fails the raid and whole-raid pages: they show everything from the log and say
    the parses are left out.
  - When Warcraft Logs can't be asked for the top players (a rate limit), the comparison note says so instead of
    "no rankings for this boss yet".
- **From testing the tank pages on the raids:**
  - Bears often read as out of bear form, and paladins as without Righteous Fury, so their threat was counted
    without it (a bear peer at 394 threat per second instead of 848). Warcraft Logs misses some bear form
    applybuffs, and writes a removebuff for Righteous Fury at a death though the buff stays. A bear's form now comes
    from the pull itself (its first form event, else casting Lacerate, Maul or the like), and Righteous Fury
    removebuffs at a death don't count.
  - The tank sim's damage taken compares the log per second the boss swung at you. Bosses that stop to cast or move
    read at a quarter of the sim before (Kathris swings about a third of the kill); now they're close to it.
  - On fights with several bosses (Time-Lost Battalion, the councils) the tank sim's boss swings like the one you
    tanked, not whichever boss hit any tank most, and no longer mixes several bosses' swings.
  - Broodweaver Arrax counts as Khalith the Dreadspinner's boss (three fifths of the raid's damage and all the tank
    melee), and Well of Sorrow counts as the boss in reports that type it as an NPC. Khalith's DPS analyses said
    60 % of the damage went to adds, and the tank pages found no boss.
  - Bears aren't told to reach 440 defense: they have nothing that pushes crits off the table, so crits are a note,
    not a fix. Holy Shield is no longer said to stop crushing blows by itself (its +30% block does only with enough
    avoidance).
  - The opener reads "well above the peers" when it is, not "on par".
  - Execution and the sim count all your damage, adds included, as Warcraft Logs ranks it. Before, only boss damage
    went against the sim. When adds took 15 % or more, a note says the sim has one target, so cleave and AoE on them
    can put you over it (a Fire Mage on Elder Minderel: 128 % of the sim, the top 10 124-140 %).
- **From testing every DPS spec against the rankings (40 analyses with all their sims, on every ranked boss):**
  - A page of rankings with an anonymous player on it no longer fails: their row has no server, and reading it
    threw, so the top 10 (Arcane Mages on Sylvestris and Stormwraith) or the "same gear" group fell back or failed.
  - "Same gear, a step ahead" finds its band in today's rankings with today's percentile. Warcraft Logs locks a
    kill's percentile in when it's ranked, out of the parses there were then (rank 137 of 1,323 for a Bandalar kill
    that is rank 351 of 3,717 a week later), so the band landed among better players than meant. The item level
    window starts at ±1 (Forever's raid gear spans 57-63) and widens only for want of players.
  - Gear WoWSims doesn't have yet is left out of a player's sim, as before, and a weapon (a hunter's ranged one) or two
    items or more now keep that player out of the group's medians, sim scale, gap tiles, Play by ability and luck,
    with a note saying who and why. A Fury warrior in Deathbringer was simmed with no main hand, at 244 % execution,
    and a hunter with a Hyjal bow at 0 DPS. Your own missing gear is a warning, and the gear what-if takes the best
    player whose gear the sim has.
  - Blessing of Wisdom and Mana Tide Totem are in the sim when you had them. WoW Forever logs both only as mana every
    few seconds, never as a buff, so they were never found: a Frost Mage on Khalith simmed 18 % higher with them.
  - Arcane Intellect, Fortitude, Mark of the Wild, Divine Spirit, Shadow Protection and the blessings are read from
    the whole log. WoW Forever's log takes them off at each death but almost never logs them going back on, so after a
    player's first death of the night Warcraft Logs shows them without these buffs: 18 of 20 players in a top Fire
    Mage's raid, and nine of the top ten Fury warriors on Gharalis. A removal with no apply logged before it now means
    the buff was up. Sims had none of them for most players, you and the top players alike, and the raid and guild
    pages showed them at 0 %. With them, the top players do 90–93 % of their sim (the scale `k`) instead of about
    100 % for Fury and Feral, which was the missing buffs hiding the usual loss to the fight.
  - When fewer than ten parses of your spec are ranked on a boss, the group says how many.
  - Arcane Intellect, Fortitude, Mark of the Wild, Divine Spirit and Shadow Protection count as up all fight when a
    mage, priest or druid is in the kill, and the blessings as one per paladin: Kings, then Might for physical
    players and tanks or Wisdom for casters and healers; hunters get Kings, Wisdom, then Might, and Enhancement,
    Retribution and Feral Kings, Might, then Wisdom. WoW Forever has no
    Blessing of Salvation, so it's gone from the sim's buffs too. WoW Forever's log loses them too often to go by. The raid and guild pages
    mark them "assumed"; boss debuffs are still read from the log.
  - The guild page's "Weapon oils & stones" showed question marks: the log gives a stone or oil only as a weapon
    enchant, with no icon. The icons come from WoWSims' item data now, as do those of potions the log shows with the
    placeholder icon "temp" (Major Healing Potion).
  - Potions drunk before the pull count on the raid and guild pages. Warcraft Logs returns no events between fights,
    so the drink isn't there, but its buff is in the player's combatant info at the pull: a tank's Greater
    Stoneshield Potion went from showing on one kill in five to all five.
  - Demonic Sacrifice was missing from nearly every warlock sim: WoW Forever's log shows its buff only when it ends at
    a death, so Warcraft Logs' table has it on few kills, and the sim gave the warlock no sacrifice. With the talent,
    the sim now sacrifices the demon its build does (the Imp for Affliction and Shadow Brand, the Succubus for Fire
    Brand), and top Affliction warlocks on The Wild King do 91 % of their sim instead of 105 %. A kill where the
    sacrifice really was missing shows in the DoT ticks: about 13 % smaller than on your other boss fights in the log
    with the same consumables. That kill gets a finding, "No Demonic Sacrifice", and a "With Demonic Sacrifice"
    what-if (+121 DPS for an Affliction warlock who forgot it on Bandalar).
  - A bear off-tanking adds wasn't counted as a tank on the raid and tank pages: Warcraft Logs gives it the cat's
    "Druid-Feral" icon on such a kill. A Feral-icon druid who took a fifth of the melee and was in bear form longer
    than in Cat Form now counts (on Bandalar and Old Gloomlurker, a bear took 51 % and 32 % of the raid's melee).
  - Raid bosses have their creature types, from Wowhead's Forever tooltips: Humanoid, Elemental, Undead, Giant,
    Beast or Dragonkin per boss. Bonuses against a type (a hunter's Improved Tracking, Mark of the Champion against
    Gharalis and Kathris) now count.
  - A Frost mage who casts Frostfire Bolt is simmed with the Frost rotation. The sim's Frostfire rotation is a Fire
    one with Scorch and Fire Blast and no Ice Barrier, so a Frost mage there lost Frigid Power and ran out of mana:
    one top player read 160 % of their sim, now 117 %. Frostfire Bolt from a Fire build keeps the Frostfire rotation.
  - Luck counts DoTs. In WoW Forever DoT ticks crit, in the game and in the sim, but luck only counted direct hits, and
    the knock-on sim then gave every DoT the crit and hit of those few hits: an Affliction warlock's six Shadow Bolts
    without a crit read as −118 DPS of luck. Tick crits now count (at the difference between a crit and a normal tick),
    and so do a DoT's misses against its casts on the boss; that kill reads +12. The sim's crit multiplier for direct
    hits no longer includes crit ticks (Immolate, Moonfire).
  - A log with two raids in it (Onyxia, then Hyjal) had parses only for the raid the report is filed under: the raid,
    guild, progress and healer pages showed the other raid's kills unranked, and "Same gear, a step ahead" failed on
    them. Parses are now looked up in every raid of the log, and for one kill in that kill's raid.
  - A rate limit while your own fight was being fetched stopped the whole server (an unhandled promise rejection), and
    the page said only "Server error (500)". The analysis now fails with Warcraft Logs' message, and a missed catch
    anywhere is logged instead of stopping the server.
- **From a sweep of every DPS player in six Forever reports, and every healer and tank in five:**
  - A tank who took at least 40% of the boss's melee is its main tank, even when adds hit them more often
    (Landslide's shardlings, Gyth beside Rend); before, they showed as an add tank. A tank nobody hit is an off-tank.
  - Furious Precision counts as off-hand hit only, as in the sim; a dual-wielding Fury warrior's hit no longer shows
    10% too high.
  - Friendly boss NPCs (the Seven in Blackrock Depths) are no longer listed as players.
  - A character below 41 talent points (a dungeon run while levelling) gets a clear message instead of a level 60 sim;
    one below 51 gets a warning.
  - The race lookup asks the US and EU armories when the report's region is unknown, so fewer races are guesses.
  - The overview's luck line shows misses when they are off, not only crits, and the baseline group's "What it's
    worth" says there is no group to copy from yet.
  - The talent split finding, the group's world buffs label and the conjured item names no longer use TBC-era wording.

### Removed

- The TBC Anniversary profile, its data, the other specs' modules (they come back one at a time),
  the Classic Armory lookup and the TBC tests.

### Known

- Time-Lost Battalion, Sylvestris and Stormwraith (bosses of mixed types) and the Council of Thorns have no creature
  type in the sim, so bonuses against a type (Improved Tracking, Spearing Strike, Mark of the Champion) don't count
  there.
- Hunters do 79–89 % of their sim: the turret loses no Auto Shots to moving, and the top Beast Mastery hunters cast
  Multi-Shot where the sim prefers Aimed Shot.
- WoWSims' mages regain far less mana while casting than the log shows (about 36 mana/s unaccounted for on a Frost
  Mage), so mage sims can run out of mana that the player didn't.
- A boss nobody has a ranked kill on yet is compared with other logs of it or with your own sim.
- Destruction warlocks' Incinerate and Conflagrate hit about 1.2 times harder in the game than in WoWSims, with the
  same setup, so their Execution against their own sim reads high (see [docs/forever.md](docs/forever.md)).

## v0.4.0 (4 November 2026) · Windows package

Collects everything since v0.3.8: how certain the numbers are, Play split per ability, and gaps in the rotation
everyone had, kept apart from the ones only you had. The README has new pictures.

### New

- **Uncertainty on the sim numbers.** What-ifs now show e.g. "+120 DPS · ±25": the 95 % interval from
  the sim's own randomness. Every sim uses the same seed, so two sims can be subtracted from each other
  iteration by iteration, and most of the noise cancels. The tiles under "Where the DPS difference
  comes from" (Gear & buffs, Kill time, Play, Luck) also get a ± from what's measured with noise:
  the sims' own noise (paired iteration by iteration for the whole group's average) and the noise in
  the luck numbers. Who is in the top 10 doesn't count: they're the comparison, not a sample. On
  a warlock kill Play became ±17 and Gear ±10. A what-if or tile within its ± is grey.
- **"Chance alone" under luck:** how much crits and misses alone typically move DPS on a kill like
  yours (95 % of kills fall within it).
- **Play by ability** on the Sim tab, under "Where the DPS difference comes from": Play split per ability. At the top three
  tiles: Play against the group with ±, and your casts and your damage per cast overall as a share of the sim.
  For each ability (with icon) two small plots: your casts and your damage per cast as a share of the sim of
  your setup (100 % = like the sim, luck subtracted) as a dot, the group's average as a ring and
  their lowest to highest as a band, so you can see what's normal. The last column is
  what the difference is worth in DPS, with the same sign as the tile (+ = the group got more out of it);
  the rows and "Other" (the smaller abilities, named) add up to the Play tile. Red where
  the group got at least 1 % of your DPS more, green where you did. Luck is the ability's own crits, misses and resists plus its share
  (by damage) of luck from knock-on effects and procs, e.g. Flameshadow. When the Play difference is outside
  the noise, and one ability costs at least 3 % of your DPS, it's at the top and in Fix first, e.g.
  "Bloodthirst: 120 DPS behind the top 10".
- **Gaps everyone had, and gaps only you had.** Each gap between casts on the Rotation tab is now
  red if most of the group didn't have a gap in the same place, and grey if at least half did
  (a mechanic or movement). The tooltip says e.g. "Shared: 8 of 10 had a gap here" or "Only
  you", with the boss's health before and after the gap. "The same place" is the same boss health (±2 %), because phases and
  most mechanics happen at the same health, not the same second, or the same time (±2 s) for mechanics on
  a clock (Supremus' phase change, Air Burst). The group's own gaps decide which of the two is used:
  the one that lines up most of their gaps, so the choice doesn't lean towards excusing yours.
  The boss's health is read from the player's own hits, so there are no extra calls. Bosses are matched by
  NPC ID, not name, so a Chinese or Korean log lines up with the rest (on Reliquary the
  transitions between essences were otherwise "only you").
- **Avoidable idle:** a new number by the timeline, the time in gaps only you (or few) had. For
  casters also what it cost: those seconds at your DPS while you cast. Melee and hunters keep swinging
  in a gap, so only seconds are shown.

### Changed

- **"Time not casting"** (casters) now uses the avoidable time instead of all idle, so it
  doesn't blame you for mechanics. It comes up when your avoidable time is at least 2 % of the fight
  over the group's median (they also have some gaps alone), and names your longest gaps that most
  didn't have. The shared gaps are on a line of their own.
- **Fix first** only shows the consumes what-if when the gain is over 2 standard errors and over
  0.5 % (before: over 1 %).

### Fixed

- **Abilities with only DoT ticks** (Curse of Doom, Curse of Agony) were dropped from the log's
  damage, because they have no direct hits. In Play by ability it looked as if they did no damage,
  while the sim got 90-220 DPS from them. Now their damage counts.
- **Destruction warlocks' sim cast Immolate,** which top players with Shadow Bolt don't. Now
  the sim only casts it if the player did (as for Affliction). Fire warlocks keep it.
- **The Fury sim's execute phase** now plays like the top players: Execute on every GCD instead of
  Bloodthirst and Whirlwind, and Heroic Strike continues. WoWSims' APL kept Bloodthirst and
  Whirlwind first and stopped Heroic Strike under 20 %, while all of the top 10 on Rage Winterchill
  cast Execute 22-41 times a minute in the execute phase and almost never Bloodthirst or
  Whirlwind. The sim gives that about 1 % less DPS than its own order; in return
  Play by ability now fits (Bloodthirst 82 % and Execute 105 % of the sim's casts against 71 % and 145 % before).
- **Arcane Mage: potion and trinkets together with Arcane Power.** The sim used Destruction Potion and
  on-use trinkets at 10 s, while Arcane Power came when the player used it (often 20-30 s).
  The players stack them, so their Arcane Blasts under Arcane Power were up to 26 % bigger than
  the sim's. Now the sim waits with potion and trinkets until the first time the player used Arcane Power
  or Destruction Potion. The top 10's damage per Arcane Blast on Rage Winterchill went from 104 % to
  103 % of their sims, and the spread between the players got smaller.
- **Adept's Elixir in translated logs.** The buff is called "Spellpower Elixir" in logs from non-English
  clients and wasn't recognized, so the sim was missing 24 spell power. It's now found by the buff's ID.

Saved results get ± on the tiles, but not on what-ifs, and no Play by ability, until the sim
is run again.

## v0.3.8 (4 November 2026)

### Fixed

- **Luck counted damage on adds.** Crits, misses and resists were counted on all targets, but Play and
  "Execution, luck removed" only count damage on the boss. Adds have a lower level and miss, resist
  and crit differently from the boss, so fights with many adds (e.g. Shade of Akama) gave
  skewed luck. Now luck only counts the hits on the boss.
- **The execute phase** was yours for everyone: the top players' own sims used when your boss went under
  20 %. Now each player is simmed with their own kill, and only the sim at your kill time uses yours.
  Affects warriors' execution and "Kill time".
- **Deaths after a long time under 50 %** were counted as fast if the player was under 50 % in
  all of the 8 seconds looked at. Now they count as deaths with time to save, so tank healers
  get the finding for a tank who died that way.
- **The hit check on the raid page** gave Elemental shamans' Totem of Wrath twice, so some under
  the hit cap weren't shown.
- **The sim note for warriors** said Recklessness doesn't turn white swings into crits in the sim. It does,
  since our WoWSims patch.
- **Cast efficiency** used fixed cooldowns. Now talents that shorten them count: Improved
  Whirlwind, Improved Mortal Strike, Improved Judgement and Improved Mind Blast. Before, a Fury with
  Improved Whirlwind easily reached 100 %, so good and less good players looked the same.
- **The Improved Shadow Bolt share** of a warlock's hits was given up if all crits (often few on a
  short kill) had it. Then the sim used the debuff's lower time uptime. Now the ordinary hits decide.
- **Luck for crits without normal hits in the log** (or the other way round) counted every crit as double
  damage. Now the sim's crit bonus for the spell is used, so spells count 1.5×.
- **Proc luck** counted procs that come from crits twice: the sim with the player's crits already gave
  more procs. The proc uptime is now compared with that sim.
- **Party from drums** didn't know Drums of Speed and Drums of Restoration on the DPS page (the raid page
  did).
- **Tank threat** was missing threat from rage and mana the tank gains (Bloodrage, Primal Fury, Spiritual
  Attunement...): 5 per rage and 0.5 per mana, as in WoWSims. The peers' fights are fetched once more to
  include them.
- **Max health** without big hits to go by used `10 × stamina + 4000` for everyone; cloth classes
  got about 800 too much. Now the class's base health from WoWSims is used.
- **WoWSims: Improved Mortal Strike** gave no shorter cooldown with 1–4 points (a rounding to 0
  s). Fixed with a new WoWSims patch, so the sim is rebuilt (`wowsim.wasm.gz`).

## v0.3.7 (3 November 2026) · Windows package

### Improved

- **Boss debuffs are simmed with their real uptime.** Before, a debuff was up the whole fight if it was
  up at least 40 % of it, and otherwise not at all. Now it's up in the time windows the log shows, so a
  Curse of the Elements up 70 % counts as 70 %. Gaps in the raid's debuffs thereby move from Play
  to Gear & buffs, where they belong. "Top 10 raid buffs" raises a debuff to the top 10's median uptime
  if it's higher than yours. It needs a new WoWSims patch, so the sim is rebuilt
  (`wowsim.wasm.gz`). Saved results use the old rule until the fight is fetched again.

## v0.3.6 (3 November 2026)

### Fixed

- **Play in "Where the DPS difference comes from"** included the sim's general deviation. If
  the sim hit e.g. 3 % too high for everyone, top players with better gear seemed to play worse.
  The sim's numbers are now scaled by the median of how much of their simmed DPS the top players got out of
  it without luck, so Play and "Execution, luck removed" measure the same thing. Gear & buffs and Kill time are
  scaled by the same number, and the four parts still add up exactly. Saved results use
  the new split too.

## v0.3.5 (31 October 2026) · Windows package

### Fixed

- **Carrion Swarm on Anetheron** takes 75 % of the healing a player does, but the tool didn't account for
  it, so affected healers could show as sandbagging. HPS and healing per mana are now corrected for
  the time the healer was affected, before healer score, healing split and the held-back check. The HPS shown
  is still the real one. Anetheron kills already stored in the browser are fetched again. The healer page
  says the debuff hit, and gives no findings about healing per mana on that fight.
- **Fights were missing:** a fight list saved in the middle of a raid could stand as finished the next day.
- **Sims that never finished:** a sim worker that crashed left the page with a spinner
  forever. Now you get an error, and a page that leaves a run no longer holds up the others.
- **Wrong healer's history:** if you switched healer quickly, the previous one's kills could be shown.
- **Deaths at full health** were seen as Feign Death for everyone. Now that only applies to hunters.
- **Rate limits** showed as "no parses found". Now the right message is shown, also for peers.
- **Sandbagging check:** healers under 5 % of the healing inflated the others' share, and the same kill
  logged by two people counted twice in the healer's usual share.
- **Duplicated kills** on Progress and in the healer score when two people logged the same kill.
- **Error messages** from an old page could show up on the new one, and private logs gave a message about
  the key. A tank analysis is no longer lost if the upload for sims fails, and sims can be started
  again after the server has restarted.
- **Links with `fight=last`** now open the last fight.
- **CSV files** use semicolons and decimal commas, so they open correctly in Danish Excel.
- **Updating on Windows** now stops before anything changes if Parse Mirror is running, works from drives
  other than C:, and keeps the fetched logs.
- **False healers:** a Retribution paladin or Enhancement shaman with only a class icon became a healer
  from a single heal. Now the talents decide. The same check is used for roles on the raid page.
- **Tanks** with only a class icon were missing from the tank panel, and Shield Block counted as a defensive cooldown.
- **Progress** now shows healing parses for healers.
- **Potions:** Fel Mana and other potions now count, and sims get every conjured item.
- **Sims:** no comparison players no longer breaks the sim, gems and enchants WoWSims doesn't
  know are left out, and the notes show which items were left out.
- **API key:** save or forget now takes effect right away.
- **Non-English logs:** healer and tank analyses now use the TBC names of spells.
- **Sims:** a Destruction warlock now gets the demon the log shows, not always an Imp.
- **Findings:** "over the hit cap" only uses the high bound for dual wield, Arms shows potion names, and
  without comparison players consumes no longer show as "Different choice".
- **Gear:** items held in the off hand no longer show "No enchant".
- **Healers with only a class icon** now count by talents, so a Discipline priest doesn't need to use
  Pain Suppression to be seen as a healer.
- **Tank roles:** main and off-tank are now measured the same way for you and peers, from the boss's melee damage.
- **Small things:** Progress has a fallback icon, and Continue on the landing page opens Progress again.

### Improved

- **Faster healer analyses:** reaction and saves now look up heals per player instead of
  going through every heal for each drop in health, and the 4-week score isn't recomputed on every render.
- **Less memory and disk space:** the page remembers the latest 20 analyses, and the cache of fetched logs
  is kept under 2 GB (`WCL_CACHE_MB`).
- **Tests and CI:** `npm test` checks scoring, the sandbagging rules, the Warcraft Logs client,
  the sim queue and other core rules, and GitHub runs tests, typecheck and build on every change.
- **Sim files** get a new URL by themselves on a new build, and sim notes show items left out.
- **Dev scripts:** one-off scripts moved to `scripts/dev/`, and tank threat can be checked with
  `npm run check-threat`.
- **Documentation:** player names are removed from `docs/healer-score.md`, and new settings and
  commands are described.

### Security

- Local installs can only be reached from the pc itself, not from the rest of the network (`HOST`).
- Tank sims on the server check the key and report codes and have an hourly limit, and whole raid pages
  and analyses now count more towards the limit for lookups on the server's key.

## v0.3.4 (30 October 2026)

### Fixed

- **Empty Mug of Direbrew** counted as alcohol under consumables, so most people showed as missing
  something. Dire Drunkard is the trinket's on-use. It's now shown under cooldowns, and without the trinket it's
  a difference in gear. The sim already had it from the gear.
- **Alcohol in consumables:** the table of every player now gathers different drinks in one row,
  like the top table.

## v0.3.3 (30 October 2026)

### Improved

- **The README screenshots** were taken again, so they show the raid's date, the healer score over four
  weeks and wipes under **Show healers**.

## v0.3.2 (30 October 2026) · Windows package

### Improved

- **Fewer calls to Warcraft Logs**, so new keys with 1,000 calls an hour go further. More
  things are now fetched in one call: a DPS analysis costs about 78 calls against 122 before, and a player's whole raid
  46 against 57. Healer and tank pages save a bit less. The results are unchanged.
- **Healer and tank data is stored in the browser** with your own key, so opening
  a kill again costs no calls.
- The key panel now mentions the limit of 1,000 calls for new keys.
- **Version number** at the bottom of the page, so you can see what you're running.

## v0.3.1 (30 October 2026)

### New

- **The raid's date** is at the top of every page: DPS, healer, tank, a player's raid and the whole raid.
- **Scrolls on hunter pets** are shown under consumables as "Pet: Scroll of Agility V" and "Pet: Scroll
  of Strength V" and are simmed. Pets have no data at the pull, so a scroll is only seen when it's used,
  or the pet dies or is dismissed while the log runs. So they're assumed used: a scroll seen on
  your pet in the log applies to all your fights ("not seen here" on a boss where it wasn't seen), and all
  the hunters you're compared with are counted as using both ("9 seen" shows how many were actually
  seen on the boss). Without a scroll in your log it says None, but it isn't marked as missing.
- **Healers who hold back:** besides uneven kills, the single healer is now checked on kills and wipes
  of at least a minute. See [healer-score.md](docs/healer-score.md#healers-who-hold-back). The fight is shown
  under **Show healers** and on the healer page and doesn't count in anyone's four-week score. The check
  is only used on the healers being looked at, not on the reference pool.
- **Show healers** shows wipes of at least a minute.
- **Changelog:** this file.

### Fixed

- **Elixir of Major Mageblood** wasn't found, because the buff is called "Greater Versatility" in the log,
  so hunters with it showed as missing a guardian elixir. It's now found for every class and simmed.
- **Healers under 5 % of the raid's healing** gave an error on the healer page. The page now opens with a
  note, and they're shown under **Show healers**, but still don't count as the raid's healers.

## v0.3 (29 October 2026) · Windows package

### New

- **Healer score:** four habits (healing per mana, overheal by own choice, idle while someone is low,
  reaction time) and HPS for the situation, each as a percentile among healers of the same spec after
  taking out the raid's context and correcting for the boss. For the single kill and the last four weeks.
  The reference pool has all 14 bosses in Hyjal and Black Temple.
- **Uneven healing distribution:** kills more skewed than 95 % of the pool's on the boss are marked and
  don't count in the score. The **Healing split** view under **Show healers**.
- **Windows package:** two files, Start and Update, that handle Node.js, key, install and
  updates.

### Improved

- **Healer and tank pages run in the browser** with your own key, so they're much faster on
  the website. The DPS pages stay on the server.
- Kills for the four-week score are fetched in the browser, and fight lists are kept in memory on the server.
- The sim uses WoWSims' default reaction time: 5 times faster for rogues and 2.7 for hunters.
- Sunder Armor is counted until the raid's Expose Armor goes on after 10 s.

### Fixed

- "Everyone in this raid" no longer hangs on long rate limits from Warcraft Logs.
- Analyze works on kills where the player tanked or healed.
- Tank EHP read wrong under Fel Rage on Gurtogg.
- Curse of Doom uptime isn't mentioned when the cast efficiency is full.
- Enhancement no longer gets a Fire Elemental in the sim if the player didn't use one.

## v0.2 (28 October 2026)

### New

- **New specs:** Arms Warrior, Affliction Warlock, Elemental and Enhancement Shaman, Balance and Feral
  Druid, Retribution Paladin, Combat Rogue, and Beast Mastery, Marksmanship and Survival Hunter.
- **Healers:** their own analysis against healers from well-played raids.
- **Tanks:** their own analysis with tank sims and an opener analysis.
- **Pets** count: the hunter's pet (family and uptime), the warlock's demon, Fire Elemental,
  Shadowfiend and treants, also in "was it luck?".
- **Only the class in the log** ("Shaman", "Druid"): the talents decide the spec.

### Improved

- The sim plays like the top players: seal twisting, totem twisting, powershifting, Arms with two swords
  or a two-hander, Affliction with Shadow Bolt. Abilities and cooldowns you didn't use aren't simmed.
- Windfury Totem procs 32 % in Anniversary, not 20 % as in WoWSims.

### Fixed

- Dark Iron Smoking Pipe and Direbrew Hops counted both as a trinket and a consumable, so they gave double
  spell damage in the sim.
- The Battlemaster's trinkets have other item IDs in Anniversary than in WoWSims.

## v0.1 (25 October 2026)

First preview, with Fury Warrior, Destruction Warlock, Arcane Mage and Shadow Priest.

- One kill against the top 10: rotation, cooldowns, consumables, gear and hit, and what to fix first.
- The Sim tab splits the difference into gear and buffs, kill time, play and luck.
- "Same gear, a step ahead": players with your gear who did a bit better.
- A player's whole raid and the whole raid: parses, consumables, debuff uptime, parties and gear check.
