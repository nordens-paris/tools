// Types shared between the server and the web UI.
import type { DeathTimes, OwnDeath } from './death.ts';
import type { HealerScoreInputs, HeldBack } from './healerScore.ts';

export interface FightRef {
  report: string;
  fight: number;
  /** Warcraft Logs actor ID of the player. */
  source: number;
}

export interface GearItem {
  slot: string;
  id: number;
  name: string;
  icon: string;
  quality: number;
  itemLevel: number;
  enchantId?: number;
  enchantName?: string;
  /** Temporary enchant (sharpening stone, oil, etc.) effect ID. */
  tempEnchantId?: number;
  tempEnchantName?: string;
  /** A slot people enchant, with an item that can take one. */
  canEnchant?: boolean;
  /** Takes both hands. */
  twoHand?: true;
  gems: { id: number; name: string; icon: string }[];
}

export interface AuraUptime {
  id: number;
  name: string;
  icon?: string;
  uptimePct: number;
  uses: number;
  /** Seconds into the fight each time the aura was gained. */
  starts?: number[];
  /** Seconds into the fight the aura was up, [from, to] per band (saved results before v0.3.7 have none). */
  bands?: [number, number][];
  /** Not in the log; a totem from a shaman in the raid (WoW Forever's totems reach the whole raid). */
  fromShaman?: boolean;
  /** A shaman's usual totem, assumed up (until their first cast in its element) because pre-pull casts aren't logged. */
  assumed?: boolean;
}

/** A stretch of the fight when the boss takes more damage than usual, or none. */
export interface DamageWindow {
  /** The boss's buff behind it, or what the phase is. */
  name: string;
  /** Seconds into the fight. */
  from: number;
  to: number;
  /** Damage taken, 1 = as usual; 0: it can't be damaged. */
  multiplier: number;
  /** What everyone's attack and cast speed is multiplied by meanwhile, when the phase changes it. */
  speed?: number;
}

export interface AbilityCasts {
  id: number;
  /** The rank cast most, when that isn't `id` (the first one cast). */
  mainRank?: number;
  name: string;
  icon?: string;
  casts: number;
  perMinute: number;
}

export interface ConsumeUse {
  category: ConsumeCategory;
  name: string;
  /** WoWSims consumable item ID (or imbue spell ID), for consumes set by ID. */
  simId?: number;
  /** Whether the sim models this consume (by ID or by a flag like superSapper). */
  simulated: boolean;
  /** Gives health and nothing else: no DPS lost without it. */
  healthOnly?: true;
  /** Icon of the buff, cast or item it was found from. */
  icon?: string;
  /** Taken as used without being seen on this fight (scrolls on a pet, see collect.ts). */
  assumed?: boolean;
  /** A potion against the boss's type drunk before the pull (server/analysis/slayerPotion.ts): how long before, and whether they drank it again. */
  prepull?: { sec: number; again?: true };
}

// WoW Forever: a flask and any number of elixirs (one per stat group) stack; jujus and Zanza potions on top.
export type ConsumeCategory =
  | 'Flask'
  | 'Elixir'
  | 'Juju & Zanza'
  | 'Food'
  | 'Chili'
  | 'Scroll'
  | 'Potion'
  | 'Engineering'
  | 'Weapon (MH)'
  | 'Weapon (OH)'
  | 'Poison (MH)'
  | 'Poison (OH)'
  | 'World buff'
  | 'Other';

export const CONSUME_CATEGORIES: ConsumeCategory[] = [
  'Flask',
  'Elixir',
  'Juju & Zanza',
  'Food',
  'Chili',
  'Scroll',
  'Potion',
  'Engineering',
  'Weapon (MH)',
  'Weapon (OH)',
  'Poison (MH)',
  'Poison (OH)',
  'World buff',
  'Other',
];

export interface CooldownUse {
  name: string;
  icon?: string;
  /** Seconds into the fight of each use. */
  times: number[];
}

/** A pet, guardian or totem that did damage for the player (its damage counts as theirs). */
export interface PetSummary {
  name: string;
  /** pet: a hunter's or warlock's own pet; guardian: a temporary summon (Fire Elemental, trinkets...). */
  kind: 'pet' | 'guardian' | 'totem';
  /** Hunter pets: the WoWSims family worked out from its abilities (Lightning Breath -> WindSerpent). */
  family?: string;
  /** The spell that summoned it ("Summon Imp", "Call Pet", "Inferno"). */
  summon?: string;
  /** Share of the fight it was attacking, 0..100 (hunter pets; see collect.ts). */
  uptimePct?: number;
  damage: number;
  /** Share of the player's damage, 0..100. */
  sharePct: number;
  abilities: string[];
}

/** Gaps line up by boss health (phases, most mechanics) or by the clock (timer mechanics). */
export type GapAlignment = 'hp' | 'time';

/** One idle stretch, seconds into the fight. */
export interface IdleGap {
  start: number;
  duration: number;
  /** Boss health (0..100) at the hit before the gap and the hit after it. */
  bossHpStart?: number;
  bossHpEnd?: number;
  /** How many of the players compared with had a gap at the same point (see idleShare). */
  sharedBy?: number;
  /** Seconds of it that at least half of them were idle there too; the rest is the player's own. */
  sharedSec?: number;
}

export interface IdleShare {
  align: GapAlignment;
  /** Players compared with; a second of a gap is shared when at least half of them were idle there that long. */
  compared: number;
  sharedSec: number;
  /** The rest of the gap time: what most of the others didn't have. */
  avoidableSec: number;
  /** Casters: what the avoidable time cost at your DPS while casting. */
  avoidableDps?: number;
}

/** A player's damage on a kill's adds: the share of their damage, the adds, and the abilities that did it. */
export interface AddDamage {
  damagePct: number;
  dps: number;
  /** Adds hit (each add once, by its instance in the log). */
  count: number;
  /** The adds' names, most damage first. */
  names: string[];
  /** The player's abilities by damage on adds, most first; "Pet" is all their pets' together. */
  abilities: { name: string; damage: number }[];
  /** Damage by kind of add, most first, and how many of it they hit. Older stored analyses have none. */
  kinds?: { npc: number; name: string; damage: number; count: number }[];
}

/** One ability's damage in a kill, from the player's damage events (server/analysis/abilityDamage.ts). */
export interface AbilityDamage {
  /** "Fire Nova", "Melee", "Pet: Bite". */
  name: string;
  icon?: string;
  damage: number;
  /** The part of `damage` on adds. */
  addDamage: number;
  /** Hits, ticks and misses. */
  hits: number;
  /** Targets hit at the same moment, on average: 1 for a single-target spell, 4 for a Blizzard on four adds. */
  targets: number;
  /** A channel's ticks (one for all the targets it hits), or a DoT's. Left out for what doesn't tick. */
  ticks?: number;
  /** Channelled: fewer ticks a cast means it was cut short. */
  channel?: true;
  /** Damage on raid members a boss had charmed: Warcraft Logs counts it, the sims have nobody to hit. */
  onRaid?: true;
}

/** A spell that's only cast on a proc, and how the procs went in a kill (server/analysis/procSpells.ts). */
export interface ProcUse {
  /** "Pyroblast", cast on "Heating Up", from these spells. */
  spell: string;
  proc: string;
  fedBy: string[];
  /** Times the buff came, and casts of the spell. */
  uses: number;
  casts: number;
  /** They hardly cast it without the proc. */
  only?: true;
  /** For a proc that ticks roll for: the ticks, and the procs they gave, those while the buff was still up included. */
  rolls?: number;
  got?: number;
}

export interface PlayerFight {
  name: string;
  server?: string;
  report: string;
  fight: number;
  source: number;
  rank?: number;
  className: string;
  specName: string;
  race: string;
  durationSec: number;
  kill: boolean;
  /** Seconds into the fight the player died, if they did. */
  diedAtSec?: number;
  /** Seconds into the fight a resurrection brought them back (their first cast after the death), if one did. */
  backAtSec?: number;
  /** Deaths after that resurrection. */
  diedAgain?: DeathTimes[];
  totalDamage: number;
  dps: number;
  /** DPS, adds included as Warcraft Logs ranks it, without damage the sim can't model (e.g. a summoned Infernal). */
  simComparableDps: number;
  /** Part of `dps` that Dragonbreath Chili did before its hotfix and wouldn't do now: not in `simComparableDps` either. */
  oldChiliDps?: number;
  /** DPS on the boss alone, for the note on damage that went to adds. */
  bossDps?: number;
  /** Damage on adds (everything but the boss), when the player hit any. */
  adds?: AddDamage;
  /** Every ability's damage, most first. Older stored analyses have none. */
  abilityDamage?: AbilityDamage[];
  /** Spells their rotation only casts on a proc. */
  procs?: ProcUse[];
  avgItemLevel: number;
  talentSplit: [number, number, number];
  /** Talent string used for sims, and where it came from. */
  talents: string;
  /** 'log': the full tree from the log's combatant info; 'preset': a standard build with the log's split. */
  talentSource: 'log' | 'preset';
  gear: GearItem[];
  buffs: AuraUptime[];
  casts: AbilityCasts[];
  consumes: ConsumeUse[];
  cooldowns: CooldownUse[];
  /** Share of the time alive spent casting or on the GCD, 0..100. */
  activePct: number;
  /** Idle stretches between casts/GCDs while alive, longest first (seconds into the fight). */
  gaps: IdleGap[];
  /** Seconds alive without casting or being on the GCD. */
  idleSec: number;
  /** Which idle time the comparison group had too, and how much was yours alone (since v0.4.0). */
  idleShare?: IdleShare;
  /** Rage classes: rage per minute from damage taken, and what gave most of it. */
  rageFromDamageTaken?: { perMinute: number; mainSource?: string };
  /** Hit chance from rating and talents, against the cap for a raid boss. */
  /** whiteCapPct: dual wielders' cap for white hits (the special cap plus 19%). */
  /**
   * Hit against this boss's cap. raidCapPct: the cap against a raid boss, set when this boss is lower (a dungeon pull,
   * level 62): hit is geared for raid bosses, so "over the cap" is measured against that.
   */
  hit?: { pct: number; capPct: number; fromRating: number; extras: string[]; whiteCapPct?: number; raidCapPct?: number };
  /** Melee specs: the boss's dodge taken away by expertise rating and weapon skill, in tenths of a percent (cap: all of it, 6.5% on a raid boss, 6% on a dungeon boss). */
  expertise?: { points: number; capPoints: number; fromRating: number; extras: string[] };
  /** Pets, guardians and totems that did damage, most damage first. */
  pets?: PetSummary[];
  /**
   * Power Infusion from a priest: times received, and the DPS it's estimated to have added (20%
   * cast speed for 15 s, which doesn't stack with Bloodlust).
   */
  powerInfusion?: { uses: number; dps: number };
  /** Casts / max possible casts for core rotational abilities, 0..100. */
  abilityEfficiency: { name: string; pct: number }[];
  bossDebuffs: AuraUptime[];
  /** When the boss took more damage or none, on the bosses that have such phases (BOSS_PHASES in server/game.ts). */
  bossWindows?: DamageWindow[];
  /** When the boss kept the whole raid from acting: this player's idle time that most of the others had too. Their sims sit it out. */
  held?: { from: number; to: number }[];
  /** Seconds the player hit more than one boss at once, when the sims have the second one too (server/analysis/adds.ts). */
  severalBossesSec?: number;
  /** Debuffs this player kept on the boss (curses, DoTs), for specs that track them. */
  ownDebuffs: AuraUptime[];
  /**
   * A warlock with Demonic Sacrifice: the demon sacrificed and how that's known. log: its buff is in the fight;
   * assumed: the log doesn't show it, so the sim build's demon; missing: the DoT ticks were `tickPct`% of the
   * player's usual ones on the report's other boss fights (`comparedFights`), about 1/1.15, so the buff wasn't up.
   */
  demonicSacrifice?: { demon: string; buff: string; state: 'log' | 'assumed' | 'missing'; tickPct?: number; comparedFights?: number };
}

export type Severity = 'high' | 'medium' | 'low' | 'info';

export interface Finding {
  severity: Severity;
  area: 'Rotation' | 'Cooldowns' | 'Consumes' | 'Gear' | 'Talents' | 'Fight' | 'Buffs';
  title: string;
  detail: string;
  /** Short wording for a Fix first card: what to do, and the numbers behind it. `dps`: what it's worth, when that's measured from logs. `abilities`: the ones it is about, so no other card repeats them.
   * `reason`: 'idle' is time not casting, the same loss as casting the main spell less often; 'missedAdd' names an add you never hit. */
  fix?: { title: string; text: string; dps?: number; abilities?: string[]; reason?: 'idle' | 'missedAdd' };
  /**
   * Findings of the same kind (every missing enchant) show as one. `item` is this finding's part of the merged line,
   * listed under `note` with the others that share it ("10 of 10 enchant these: back, wrist").
   */
  group?: { key: 'consumes' | 'enchants' | 'cooldowns'; item: string; note: string };
}

export interface MetricRow {
  key: string;
  label: string;
  icon?: string;
  unit?: string;
  you: number;
  median: number;
  min: number;
  max: number;
  /** Values for each top player, in rank order (null when they had none). */
  top: (number | null)[];
  /** Whether a higher value is better (for colouring); null = neutral. */
  higherIsBetter: boolean | null;
  /** Decimals to show (default: 0 for % and s, else 1). */
  digits?: number;
}

/** Who you're compared with, and the words for them used throughout the page. */
export interface ComparisonGroup {
  /**
   * top: the best ranked parses. peers: same item level, parsed a bit better. reference: other players of the
   * spec on the boss in this report and pasted ones. baseline: no group, just the sim of your own setup.
   */
  mode: 'top' | 'peers' | 'reference' | 'baseline';
  /** What was asked for; `auto` takes the top 10, else other logs, else your sim. */
  requested?: 'auto' | 'top' | 'peers' | 'reference' | 'baseline';
  /** Why `auto` didn't land on the top 10. */
  fallback?: string;
  /** Reports pasted to compare with (reference group), as asked for. */
  refs?: string[];
  /** Toggle label, e.g. "Top 10" or "Same gear, a step ahead". */
  label: string;
  /** One-line description of how the group was picked. */
  description: string;
  /** "top players" / "players a step ahead" */
  players: string;
  /** Short prefix for labels: "Top 10" / "Peer" */
  short: string;
  /** Top 10 only: how many of them could be read, when Warcraft Logs didn't give them all. */
  got?: number;
}

export interface AnalysisResult {
  /** Healer analyses say kind: 'healer'; DPS ones leave it out. */
  kind?: 'dps';
  id: string;
  comparison: ComparisonGroup;
  generatedAt: string;
  /** Pull time, epoch ms (shown as the raid's date). */
  startTime?: number;
  encounter: { id: number; name: string };
  spec: { className: string; specName: string; caster: boolean; activityLabel: string };
  you: PlayerFight;
  top: PlayerFight[];
  metrics: {
    summary: MetricRow[];
    casts: MetricRow[];
    uptimes: MetricRow[];
    efficiency: MetricRow[];
  };
  findings: Finding[];
  warnings: string[];
  /** Your parse on this kill, when Warcraft Logs lists it; no percentile while it hasn't been worked out yet. */
  parse?: { percentile?: number };
  /** A DPS player who tanked: their share of the bosses' melee damage, in percent. */
  tanked?: { bossMeleePct: number };
}

export interface SimScenarioResult {
  key: string;
  label: string;
  description: string;
  /** Exactly what this scenario changed compared with your setup. */
  changes?: string[];
  dps: number;
  stdev: number;
  deltaVsBaseline: number;
  /** Standard error of deltaVsBaseline from the sims' own noise (paired by iteration). */
  deltaSe?: number;
}

export interface LuckSummary {
  /** DPS gained (+) or lost (-) from RNG for this setup: direct + knock-on + procs. */
  luckDps: number;
  luckPct: number;
  /** Damage of the extra (or missing) crits, hits and resists themselves. */
  directDps: number;
  /** What those rolls did beyond their own damage: rage, Flurry, Improved Shadow Bolt... */
  knockOnDps: number;
  /** Trinket, enchant and set bonus procs that were up more (+) or less (-) than the sim expects, and `spellProcs`' `dps`. */
  procLuckDps: number;
  /**
   * Procs counted one by one: how many came and how many the sim expects from as many ticks, hits or casts. `dps` is left out where the luck
   * is in the crits (Heating Up: in `directDps` and `knockOnDps`) and where it's only mana (Clearcasting, which has `gives`).
   */
  spellProcs?: {
    name: string;
    /** The spell it's for, if it's one, and what it gives ("an extra attack"). */
    spell?: string;
    gives?: string;
    /** Its damage has this name of its own, or is in this spell's. */
    hits?: string;
    within?: string;
    got: number;
    expected: number;
    dps?: number;
    /** Casts of the spell (or hits of its own) the extra (+) or missing (-) procs made, and for a spell only cast on them the spell they took the time from or left it to: luck in Play by ability. */
    casts?: number;
    instead?: string;
  }[];
  procs: { name: string; item: string; uptimePct: number; expectedUptimePct: number }[];
  critPct: number;
  expectedCritPct: number;
  /** Standard deviations from the expected crit count (|z| > 2 is unusual). */
  critZ: number;
  /**
   * How far direct crit and miss luck typically go by chance alone, in DPS (one standard deviation:
   * binomial counts times the damage of one crit or one hit).
   */
  critSeDps?: number;
  avoidSeDps?: number;
  /** The same for `spellProcs`, those with a `dps`. */
  procSeDps?: number;
  /** Standard error of luckDps from the sims' own noise (the knock-on and proc sims). */
  estimateSeDps?: number;
  avoidPct: number;
  expectedAvoidPct: number;
  /** Spells: share of direct damage lost to partial resists, actual vs expected (0..100). */
  resistPct?: number;
  expectedResistPct?: number;
  resistLuckDps?: number;
  abilities: {
    name: string;
    critPct: number;
    expectedCritPct: number;
    avoidPct: number;
    expectedAvoidPct: number;
    resistPct?: number;
    expectedResistPct?: number;
    luckDps: number;
  }[];
}

export interface SimPlayerResult {
  name: string;
  rank?: number;
  /**
   * Baseline mode: a stand-in for a group, your setup as the sim plays it (actual = sim, no luck). It has a
   * rank so the gap tiles and Play by ability compare you with it; player lists leave it out.
   */
  synthetic?: true;
  /** Gear WoWSims doesn't have yet, left out of this player's sim (item names). */
  unsimmed?: string[];
  /**
   * So much gear left out (a weapon, or two items or more), or no weapon in the log, that this player's sim can't be compared
   * with anyone's: kept out of the group's medians, sim scale, gap tiles and Play by ability.
   */
  partialSim?: true;
  /** The log has gear for this player but no weapon: disarmed, or changing weapons, at the pull. */
  noWeapon?: true;
  actualDps: number;
  simDps: number;
  /** The sim of this player's setup on your kill (its length and adds), without hits taken. */
  simDpsOnYourTime?: number;
  /** As simDpsOnYourTime, with your raid buffs and boss debuffs: what's left to your sim is gear, talents, consumes, cooldown times and weaves. */
  simDpsYourBuffs?: number;
  /** As simDpsYourBuffs, with the cooldowns used when you did and, for warriors, the abilities you weave in. Unset when that's no different. */
  simDpsYourCooldowns?: number;
  /** This player's setup on their own kill length with the adds you hit, without hits taken: what's left to their own sim is the adds. Unset when neither of you hit any. */
  simDpsYourAdds?: number;
  /** Warriors: the part of simDps from the rage and Enrage of the hits they took in the log (server/analysis/hits.ts). */
  hitsSimDps?: number;
  durationSec?: number;
  /** The player died: seconds they were dead, and the part of simDps their sim did in that time. */
  deadSec?: number;
  deadSimDps?: number;
  /** Actual DPS as a percentage of what the sim says their setup could do in the time they were alive. */
  executionPct: number;
  /**
   * executionPct relative to the top players' median (100 = as well as the median top player); executionPct itself in a
   * group too small to scale by (dpsGap.ts simIsScaled).
   */
  relativePct: number;
  luck: LuckSummary;
  /** relativePct with luck taken out of the actual DPS. */
  luckAdjustedPct: number;
  /**
   * The sims' own noise, in simmed DPS: standard error of simDps, and of the paired differences
   * behind the gear, cooldowns, raid buffs, kill length and adds parts (shared/dpsGap.ts gapParts), all without hitsSimDps, and
   * hitsSimDps itself.
   */
  noise?: {
    simSe: number;
    gearSe?: number;
    cooldownsSe?: number;
    buffsSe?: number;
    killSe?: number;
    addsSe?: number;
    hitsSe?: number;
    /**
     * Your row only: the standard error of the group's average gear, cooldowns, buffs, kill, adds, hits and play differences to
     * you from the sims' noise, paired by iteration (server/sim/noise.ts groupGapSe). Unscaled.
     */
    group?: { gearSe: number; cooldownsSe?: number; buffsSe?: number; killSe: number; addsSe?: number; playSe: number; hitsSe?: number; luckSe?: number };
  };
  /** Per-ability real and simmed DPS, for Play by ability (shared/dpsGap.ts playByAbility). */
  abilities?: AbilityPlay[];
}

/** One ability of one player: what it did on the boss in the log and in the sim of their own setup. */
export interface AbilityPlay {
  name: string;
  /** Damage on the boss ÷ kill length. */
  realDps: number;
  /** The sim's damage per iteration ÷ kill length (DoT ticks included). For a player who died, only what falls in their time alive, as for simCasts. */
  simDps: number;
  /** Casts on the kill, and per sim iteration. With byHits, hits and misses instead (Melee, procs, pets). */
  casts: number;
  simCasts: number;
  byHits?: boolean;
  /** Direct crit, miss and resist luck on it (LuckSummary.abilities); 0 when it wasn't counted. */
  luckDps: number;
  /** The proc it's only cast on. */
  proc?: string;
  /** Casts (+ or -) from more or fewer of those procs than expected, or on the spell cast in their place, from the time they left or took. Luck, but not in `luckDps`. */
  procCasts?: number;
  /** The log's icon for it, when it was cast. */
  icon?: string;
}

export interface SimResult {
  analysisId: string;
  iterations: number;
  scenarios: SimScenarioResult[];
  execution: SimPlayerResult[];
  notes: string[];
  /** What the player's crits and hits feed, for the luck panel ("rage, Flurry"). */
  knockOn?: string;
}

/** One boss kill in a player's raid overview. */
export interface RaidBoss {
  fight: number;
  encounterId: number;
  name: string;
  durationSec: number;
  /** Missing when a DPS player healed or tanked this kill; then there's no parse or top 10 either. */
  dps?: number;
  /** Warcraft Logs parse percentile for this kill, if ranked. */
  percentile?: number;
  topMedianDps?: number;
  topMedianDurationSec?: number;
  /** The player's previous ranked kill of this boss (before this one), and their best this tier. */
  previous?: { percentile: number; startTime: number };
  bestPercentile?: number;
  /** Seconds into the kill the player died, if they did. */
  diedAtSec?: number;
  /** Place among the raid's DPS players on this kill (1 = most damage), and among those of the player's kind (none when they were the only one). */
  raidRank?: { rank: number; of: number; among?: { role: 'melee' | 'ranged'; rank: number; of: number } };
  /** DPS of the comparison players (RaidSummary.peers) on this kill, by source. */
  peerDps: Record<number, number>;
  consumes?: GuildFight['consumes'];
  potions: GuildFight['potions'];
  /** The raid buffs that raise this player's damage, with their uptime on this kill (missing before v0.5.0). */
  buffs?: { name: string; icon: string; uptime: number; target: number; assumed?: boolean }[];
  /** The raid debuffs that raise this player's damage, with their uptime on this kill. */
  debuffs: { name: string; icon: string; uptime: number; target: number }[];
  /** The player's healing on this kill, when they healed. */
  healing?: HealerRaidRow;
  /** The player's tanking on this kill, when they tanked. */
  tanking?: TankRaidRow;
}

export interface GuildSummary {
  report: string;
  title: string;
  /** Report start, epoch ms (shown as the raid's date). */
  startTime?: number;
  /** Parses couldn't be fetched (a rate limit): why, for a note on the page. */
  parsesFailed?: string;
  /** `deaths`: each player's first death on the kill, in order, without a hunter's Feign Death. */
  bosses: { fight: number; encounterId: number; name: string; durationSec: number; deaths: { source: number; atSec: number }[] }[];
  players: {
    source: number;
    name: string;
    server?: string;
    icon: string;
    /** Full analysis available for this spec. */
    supported: boolean;
    /** Parses on DPS (not a healer or tank spec). */
    dps: boolean;
    /** By fight id, for the kills the player was in. */
    fights: Record<number, GuildFight>;
    /** Gear problems on their latest kill, for a DPS player the latest as DPS (missing enchants, empty sockets, hit under the cap). */
    gearIssues: GearIssue[];
  }[];
  /** Raid buffs (they reach the whole raid in WoW Forever): uptime per kill (missing before v0.5.0). */
  raidBuffs?: RaidUptimeRow[];
  /** The raid's totems per kill; missing without a shaman, or when the log's events couldn't be read (before v0.9.30 too). */
  totems?: RaidTotemRow[];
  /** Raid debuffs on the boss: uptime per kill. Only debuffs someone in the raid can bring. */
  debuffs: RaidUptimeRow[];
}

/** One totem on one kill. */
export interface RaidTotemKill {
  /** Share of the kill one stood, %. */
  up: number;
  /**
   * How that's known: Windfury's extra attacks ('hits'), the stats on everyone's casts ('stats'), mana or healing ticks
   * ('ticks'), or only the shamans' casts, which miss a totem set down before the pull ('casts').
   */
  from: 'hits' | 'stats' | 'ticks' | 'casts';
  /** The log can't show all of it: it may have stood longer. */
  atLeast?: boolean;
  /** Share of the kill the players it helps had it, %, on average (stat totems). */
  reach?: number;
  /** Players it did something for (Windfury and the ticking totems). */
  reached?: number;
  /** Casts during the kill. */
  casts: number;
  /** Mana Tide: how often it was used, shown in place of `up`: a long cooldown can't stand all kill. */
  uses?: number;
  /** Uptime % that counts as good; only for totems a raid with a shaman should always have. */
  target?: number;
}

/** A totem over a raid's kills, by fight id; no entry where the log shows none of it. */
export interface RaidTotemRow {
  name: string;
  icon: string;
  kills: Record<number, RaidTotemKill>;
}

/** A raid buff or boss debuff over a raid's kills. Only ones someone in the raid can bring. */
export interface RaidUptimeRow {
  name: string;
  icon: string;
  /** Who brings it ("Warrior", "Shaman"...). */
  by: string;
  /** Uptime % per kill, by fight id. */
  uptime: Record<number, number>;
  /** Uptime % that counts as good. */
  target: number;
  /**
   * Battle Shout, by fight id: uptime % on the warrior (with more than one, the one who had it longest): how well it was
   * kept up, whoever it reached. Only kills with a warrior.
   */
  onCaster?: Record<number, number>;
  /**
   * Battle Shout, by fight id: the coverage points lost by players a shout didn't reach, and those shouts (`reached` of
   * the living players it helps). Only kills where that cost anything.
   */
  outOfRange?: Record<number, { pct: number; shouts: { atSec: number; reached: number; of: number }[] }>;
  /** Not in the log (shaman totems): assumed up all fight when someone who brings it was there. */
  assumed?: boolean;
}

export interface GuildFight {
  /** Only on kills a DPS player played as DPS: a kill they healed or tanked has no DPS and no parse. */
  dps?: number;
  percentile?: number;
  /** Pre-pull buffs; missing when the player was out of logging range at the pull. */
  consumes?: {
    flask: boolean;
    /** They had a flask, but one that does nothing for their class (elixirs.ts): its name, and the right one's. */
    wrongFlask?: { had: string; right: string };
    /** The elixirs their spec should have on top of the flask but didn't, by name (elixirs.ts). */
    noElixirs: string[];
    food: boolean;
    weapon?: boolean;
    /** Flask, elixirs, food, weapon oils/stones and scrolls found at the pull. */
    used: { name: string; icon?: string; category: 'Flask' | 'Elixir' | 'Food' | 'Weapon' | 'Scroll' }[];
  };
  /** Potions, runes and similar used from just before the pull to the kill. */
  potions: PotionUse[];
  /** Thistle Tea, healthstones, mana gems, tubers and explosives used during the kill. They don't count as a potion. */
  others: Omit<PotionUse, 'kind'>[];
}

/** `kind`: what it's for. 'power': damage (or healing done). 'defence': healing, protection and armor potions. */
export interface PotionUse {
  name: string;
  icon?: string;
  /** Item ID, for its tooltip. */
  item?: number;
  kind: 'power' | 'mana' | 'rune' | 'defence';
}

export interface GearIssue {
  kind: 'enchant' | 'socket' | 'gem' | 'hit';
  slot?: string;
  item?: { id: number; name: string; icon: string; quality: number };
  text: string;
}

export interface ProgressSummary {
  report: string;
  /** What the parses rank; `dps` on each kill is this amount per second. */
  metric: 'dps' | 'hps';
  /** Ranked kills Warcraft Logs hasn't worked out a percentile for yet (left out of `bosses`). */
  pendingKills?: number;
  player: { name: string; server?: string; region?: string; icon: string; source: number };
  bosses: {
    encounterId: number;
    name: string;
    /** Oldest first. */
    kills: { report: string; fight: number; startTime: number; percentile: number; dps: number; durationSec: number; itemLevel?: number; spec: string }[];
  }[];
}

export interface RaidSummary {
  report: string;
  title: string;
  /** Report start, epoch ms (shown as the raid's date). */
  startTime?: number;
  /** Parses couldn't be fetched (a rate limit): why, for a note on the page. */
  parsesFailed?: string;
  /** The browser couldn't fetch the healer and tank rows on the visitor's key: why. The kills then only have DPS. */
  rolesFailed?: string;
  /** healer: they healed on most kills; the boss table then shows healing instead of DPS. */
  /** healer / tank: they healed or tanked on most kills. healerLocked: may be a healer or tank, but
   * those views need the visitor's own key on this site. */
  player: {
    name: string;
    server?: string;
    icon: string;
    source: number;
    supported: boolean;
    dps: boolean;
    healer?: boolean;
    tank?: boolean;
    healerLocked?: boolean;
    /** The healer and tank rows are left to the browser (the visitor's own key): what to look for. */
    rolesPending?: { heal: boolean; tank: boolean };
  };
  bosses: RaidBoss[];
  /** Who the player is compared with in their own raid: the same class, or else the top DPS of the same role. */
  peers: { basis: 'class' | 'role'; players: { source: number; name: string; icon: string }[] };
  /** Gear problems on the latest kill, for a DPS player the latest as DPS. */
  gearIssues: GearIssue[];
}

// ---- Healers ---------------------------------------------------------------------------------

/** Where a healer's effective healing went: mostly tanks, mostly the raid, or both. */
export type HealerRole = 'tank' | 'mixed' | 'raid';

export interface HealerSpellRow {
  name: string;
  icon?: string;
  casts: number;
  /** Mana spent on the casts. */
  mana: number;
  effective: number;
  overheal: number;
  hits: number;
  /** By rank, highest first, when more than one was cast. */
  ranks?: HealerRankRow[];
}

/** One rank of a healing spell. */
export interface HealerRankRow {
  rank: number;
  casts: number;
  mana: number;
  effective: number;
  overheal: number;
}

export interface HealerCooldownUse {
  name: string;
  icon?: string;
  atSec: number;
  /** Healer's mana (0-1) just before. */
  manaPct?: number;
  /** Cast by someone else on the healer (Innervate, Power Infusion). */
  from?: string;
  /** Cast by the healer on someone else (the same two): used, but not for their own mana or healing. */
  to?: string;
}

export interface HealerUpkeep {
  name: string;
  icon?: string;
  /** The target it was kept on the most. */
  target: string;
  /** Uptime on that target, 0-1. */
  uptime: number;
  targets: number;
  /** How many players had it at a time, on average while the healer was alive. */
  average: number;
  /** Lifebloom: share of the fight at 3 stacks on that target. */
  stack3?: number;
}

/** Overheal by cause, as shares (0-1) of the healer's overheal. */
export interface OverhealSplit {
  /** Heal bigger than the gap when the healer committed (cast start, or landing for instants). */
  ownChoice: number;
  /** The gap was there at cast start, but other heals filled it before this one landed. */
  othersFilled: number;
  chainHealBounces: number;
  hotTicks: number;
  /** Prayer of Mending, Earth Shield: fire on their own when damage lands. */
  procHeals: number;
}

export interface HealerMetrics {
  source: number;
  name: string;
  /** Kill length, for rows that would otherwise favour shorter kills. */
  durationSec: number;
  /** Seconds the healer was dead: the score's HPS leaves them out, as idle time and activity do. */
  deadSec?: number;
  /** Dead when the kill ended: their mana at the end is from when they died. */
  deadAtEnd?: boolean;
  /** Class-spec icon, e.g. "Priest-Holy". */
  icon: string;
  specLabel: string;
  hps: number;
  effective: number;
  /** Shield absorbs, included in effective. */
  absorbed: number;
  /** Share of the healer's direct heals that was overheal (0-1). */
  overhealPct: number;
  /** Share of the raid's effective healing. */
  shareOfRaid: number;
  role: HealerRole;
  /** Share of effective healing on tanks (players tanking the boss). */
  tankShare: number;
  /** The same, counting only tank-spec players: matches how peers are picked. */
  tankShareIcon: number;
  topTargets: { name: string; icon: string; share: number }[];
  mana?: {
    max: number;
    spent: number;
    /** Mana 0-1 over the fight, one point per few seconds. */
    curve: { t: number; pct: number }[];
    lowest: number;
    end: number;
    secBelow10: number;
    /** Effective healing per point of mana spent on heals. Unset where the boss makes casts free. */
    healPerMana?: number;
    /** The boss makes casts free (Well of Sorrow): mana says nothing about how they healed. */
    free?: boolean;
    /** Mana spent on spells that don't heal (dispels, totems, damage), in all and per spell. */
    other: number;
    otherSpells: { name: string; amount: number }[];
  };
  /** From the log, and Innervate worked out from the mana bar (the log has no number for it). */
  manaGained: { name: string; amount: number }[];
  /** Mana gains lost to a full mana bar. */
  manaWasted: number;
  cooldowns: HealerCooldownUse[];
  /** Cooldowns from a talent this healer doesn't have, by the names in `cooldowns`. */
  untalented?: string[];
  spells: HealerSpellRow[];
  overheal: OverhealSplit;
  castsClean: number;
  castsWithOverheal: number;
  cancels: { count: number; started: number; secLost: number; likelyTopped: number };
  /** Heals on tanks started at 90%+ HP, vs heals started after the damage. */
  tankPreheal?: { preheals: number; reactive: number; prehealEffective?: number; reactiveEffective?: number };
  /**
   * Players they heal dropping below 50%: how many they answered within 6 s with a heal, shield or heal over time, and the
   * median time over the `timed` answers they chose after the drop.
   */
  reaction: { drops: number; answered: number; timed: number; medianSec?: number; firstResponder?: number };
  saves: number;
  /** Share of the time alive spent casting (0-1), without the breaks in `breakSec`. */
  activity: number;
  /** Seconds as Teron's ghost after Shadow of Death (0 elsewhere). */
  ghostSec?: number;
  /** Seconds with Carrion Swarm's healing cut (Anetheron only, 0 if never hit). */
  carrionSwarmSec?: number;
  /** Seconds not casting while someone they heal was below 70%, without the breaks in `breakSec`. */
  idleWhileNeeded: { sec: number; ofSec: number };
  /** Seconds in which the fight stopped the whole raid: no healer cast and the others hardly did (0 or unset without any). */
  breakSec?: number;
  upkeep: HealerUpkeep[];
  dispels: number;
  context: { raidHealers: number; raidDtps: number; healPerRaidDamage: number };
}

export interface HealerDeath {
  player: string;
  icon: string;
  atSec: number;
  killedBy: string;
  /** burst: from 60%+ in one hit; fast: under 2 s below 50%; window: time to save them. */
  kind: 'burst' | 'fast' | 'window';
  secBelow50?: number;
  /** The killing ability hits on a timer (seconds between). */
  periodicSec?: number;
  damage5s: { name: string; amount: number }[];
  /** HP % in the last seconds, [seconds before death, pct]. */
  hp: [number, number][];
  /** What each healer cast in the window. `dead`: they were dead themselves. */
  healers: { name: string; casts: string[]; dead?: boolean }[];
}

export interface HealerFightSummary {
  fight: number;
  encounter: { id: number; name: string };
  durationSec: number;
  tanks: { name: string; icon: string }[];
  raid: { effective: number; hps: number; dtps: number; healers: number };
  healers: HealerMetrics[];
  deaths: HealerDeath[];
}

export interface HealerPeer {
  name: string;
  /** The boss they healed, when it isn't yours (match 'otherBoss'). */
  boss?: string;
  server?: string;
  region?: string;
  report: string;
  fight: number;
  /** Which whole-raid ranking the raid came from, and its place there. None for a healer from your own kill. */
  raidRanking?: { metric: 'execution' | 'speed'; rank: number; guild?: string };
  raid: { healers: number; dtpsPerHealer: number; deaths: number; durationSec: number };
  tankShareIcon: number;
  /** Median percentile of their healing parses this tier, and how many kills. */
  consistency?: { median: number; kills: number };
}

export interface HealerPeerGroup {
  /**
   * How strictly the peers match: same healers and damage, looser, or only the closest assignment. When no ranked raids
   * on the boss gave peers: `otherBoss`, healers of your spec on other bosses of the raid, or `raid`, those in your own kill.
   */
  match: 'close' | 'loose' | 'assignment' | 'otherBoss' | 'raid' | 'none';
  description: string;
  you: { healers: number; dtpsPerHealer: number; role: HealerRole; tankShareIcon: number };
  peers: HealerPeer[];
  raidsChecked: number;
}

export type HealerTab = 'Overview' | 'Mana' | 'Spells' | 'Response' | 'Peers';
/** Parts of a tab that used to be tabs of their own: Overheal is on Spells, Deaths on Response. */
export type HealerSection = 'Overheal' | 'Deaths';

export interface HealerFinding {
  severity: Severity;
  tab: HealerTab | HealerSection;
  title: string;
  detail: string;
  /** What it's called when it comes back on several kills of a raid (web/src/healerEvening.ts); unset for what isn't a habit. */
  habit?: string;
}

/** One compared number. null = no data for that player. */
export interface HealerRow {
  key: string;
  label: string;
  you: number | null;
  median: number | null;
  peers: (number | null)[];
  format: 'pct' | 'num' | 'sec' | 'int' | 'dec' | 'signed';
  /** Unset for context rows: shown, never judged. */
  higherIsBetter?: boolean;
  /** How far chance alone can move the number on one kill: a gap to the peers within it is about level. */
  luck?: number;
  /** `median` is the share over all the peers' tries together, not the middle peer's (a few tries each say little). */
  pooled?: boolean;
  hint?: string;
}

export interface HealerSpellCompare {
  name: string;
  icon?: string;
  /** `perMin`: casts per minute alive. */
  you: { share: number; healPerMana: number | null; casts: number; perMin: number; overheal: number };
  /** Peer medians; healPerMana and overheal only over peers who cast it. */
  peers: { share: number; healPerMana: number | null; perMin: number; overheal: number; users: number };
}

export interface HealerAnalysis {
  kind: 'healer';
  id: string;
  generatedAt: string;
  report: string;
  fight: number;
  encounter: { id: number; name: string };
  durationSec: number;
  kill: boolean;
  you: HealerMetrics;
  peers: (HealerMetrics & { peer: HealerPeer; durationSec: number })[];
  group: HealerPeerGroup;
  /** Compared and judged: fair whatever the raid around you. */
  judged: HealerRow[];
  /** Depends on the raid around you: shown for context only. */
  context: HealerRow[];
  spells: HealerSpellCompare[];
  findings: HealerFinding[];
  deaths: HealerDeath[];
  /** Your own death on the kill, if you died. */
  died?: OwnDeath;
  tanks: { name: string; icon: string }[];
  raid: { hps: number; dtps: number; healers: number };
  warnings: string[];
  /** Pull time, epoch ms: matches the kill to the healer's other logs of it. */
  startTime: number;
  /** Every healer on the kill, for the rolling healer score (kept in the browser). */
  scores: HealerKillScores['healers'];
}

/** A boss kill, for the rolling healer score. */
export interface HealerKillRef {
  report: string;
  fight: number;
  encounterId: number;
  name: string;
  /** Pull time, epoch ms. */
  startTime: number;
}

/** A healer's boss kills in the four weeks up to a report, from their ranked healing parses. */
export interface HealerHistory {
  name: string;
  server?: string;
  region?: string;
  from: number;
  until: number;
  kills: HealerKillRef[];
}

/** What the healer score needs from every healer on one kill. */
export interface HealerKillScores extends HealerKillRef {
  /** minor: in a heal spec but under 5% of the raid's healing (left out of the split check). */
  healers: { name: string; inputs: HealerScoreInputs; minor?: boolean }[];
}

/** One healer on one kill, for the raid pages (no peers). */
export interface HealerRaidRow {
  source: number;
  name: string;
  icon: string;
  specLabel: string;
  role: HealerRole;
  tankShare: number;
  hps: number;
  /** HPS after Carrion Swarm's cut, for the healing split (only when the healer was hit). */
  hpsUncut?: number;
  healPerMana?: number;
  overhealPct: number;
  /** Overheal by the healer's own choice, as a share of all their healing. */
  ownOverheal: number;
  manaEnd?: number;
  /** Mana potions and runes. */
  potions: number;
  /** Mana was short at some point, so a potion would have helped. */
  ranLow?: boolean;
  /** Other cooldowns used (Divine Favor, Nature's Swiftness...). */
  cooldowns: number;
  idleSec: number;
  saves: number;
  /** The healer score on this kill, as a percentile (shared/healerScore.ts); none on wipes. */
  score?: number;
  /** In a heal spec but under 5% of the raid's healing: not counted as one of the raid's healers. */
  minor?: boolean;
}

export interface HealerRaidBoss {
  fight: number;
  /** Encounter id, for the healing split check. */
  encounterId: number;
  name: string;
  /** Wipes of a minute or more are included while the held-back check is on. */
  kill: boolean;
  durationSec: number;
  healers: number;
  dtpsPerHealer: number;
  deaths: Record<HealerDeath['kind'], number>;
  rows: HealerRaidRow[];
  /** Healers who held back on this fight (shared/healerScore.ts heldBack). */
  heldBack: HeldBack[];
}

/** Every healer on every boss kill of a report. */
export interface HealerRaidSummary {
  report: string;
  bosses: HealerRaidBoss[];
}

// ---- Tanks -----------------------------------------------------------------------------------

/** Main tank: most of the boss's swings; off-tank: some; adds: mostly other enemies. */
export type TankRole = 'main' | 'off' | 'adds';

/** Outcomes of the swings a tank took from the enemy they tanked most. */
export interface TankSwings {
  total: number;
  hit: number;
  crit: number;
  crush: number;
  block: number;
  dodge: number;
  parry: number;
  miss: number;
  /** Miss + dodge + parry, as a share of swings. */
  avoided: number;
  /** Damage per swing that landed, and what it would have been before armor and block. */
  damagePerHit: number;
  unmitigatedPerHit: number;
}

export interface TankMitigationBuff {
  name: string;
  icon?: string;
  uptime: number;
  /** Share of the swings taken while it was up. */
  swingsCovered: number;
  /** Crushing blows taken while it was up / down. */
  crushesCovered: number;
  crushesUncovered: number;
  /** Crits taken while it was down (saved results before v0.5.0 have none). */
  critsUncovered?: number;
  /** Share of the swings taken while it was down though its cooldown was over and, for Shield Block, there was rage for it. */
  ready?: number;
  /** Warriors: Sunder Armor cast on five fresh stacks while Shield Block was down and ready, per minute. */
  spareSunders?: number;
}

/** One of their class's abilities over the kill. */
export interface TankCasts {
  name: string;
  icon?: string;
  /** Casts per minute alive. */
  perMin: number;
}

export interface TankGear {
  /** Defense skill (300 base + rating + talents) and the crit reduction it gives. */
  defense: number;
  critReduction: number;
  /** Crit immune by gear (crits taken in the log say the same, or not). */
  critImmune: boolean;
  /** Share of the gear's stat budget on mitigation stats (stamina, armor, defense, avoidance, block). */
  mitigationLean: number;
  stats: Record<string, number>;
}

/** One of the tank's actions in the opener, in order. */
export interface TankOpenerAction {
  /** Seconds after the pull. */
  t: number;
  name: string;
  icon?: string;
  /** How it landed; 'cast' for abilities without a hit (Sunder Armor, Holy Shield, shouts). */
  outcome: 'hit' | 'crit' | 'block' | 'glance' | 'miss' | 'dodge' | 'parry' | 'resist' | 'cast';
  threat: number;
  /** Avoided attacks: the threat that ability usually does when it lands. */
  lost?: number;
  /** One of their own attacks (not damage from a buff like Thorns). */
  attack?: boolean;
  /** Uses a global cooldown. */
  gcd: boolean;
}

/**
 * The opener. Threat from the pull is what the DPS can open on; the rest is measured over the same
 * window from the tank's first attack, which is what's in their hands once in melee: bad luck
 * (attacks missed, dodged or parried, fewer crits than their usual rate) and the rotation (unused
 * global cooldowns, weaker abilities).
 */
export interface TankOpener {
  windowSec: number;
  /** Threat in the window from the pull. */
  pullThreat: number;
  /** Their first attack (auto attacks included) and the enemy's first swing on them, after the pull. */
  startSec?: number;
  bossSwingSec?: number;
  /** Their first ability (not an auto attack), after the pull. */
  firstActionSec?: number;
  /** Threat in the window from their first attack. */
  threat: number;
  /** Their own attacks in that window that could miss, and how many missed, were dodged or parried. */
  attacks: number;
  avoided: number;
  /** Avoided at their own rate over the rest of the kill. */
  expectedAvoided: number;
  /** Threat the avoided attacks would have done. */
  lostThreat: number;
  /** Crits among their attacks that landed, and what their crit rate over the rest of the kill gives. */
  crits: number;
  landed: number;
  expectedCrits: number;
  /** Threat bad luck cost, from avoids and from crits (negative: good luck gained threat). */
  avoidLuckThreat: number;
  critLuckThreat: number;
  luckThreat: number;
  /** Global cooldowns used in the window, of those available. */
  gcds: number;
  possibleGcds: number;
  /** Uses per ability in the window (their own abilities only). */
  abilities: Record<string, number>;
  /** Everything from the pull to the end of the window. */
  actions: TankOpenerAction[];
  /** Warriors: how the enemy they opened on got to five Sunder Armor (not when it had Expose Armor instead). */
  sunders?: TankSunders;
  /** The enemy they tanked swung at someone who isn't a tank in their first 20 s of fighting (after its first swing at them, if that came by then). Not known for peers. */
  lost?: { atSec: number; name: string }[];
}

/** The first five Sunder Armor on the enemy a warrior opened on. */
export interface TankSunders {
  /** The enemy. */
  on: string;
  /** When it had five, seconds after the tank's first attack on it; missing when it never did. */
  fiveSec?: number;
  /** Who cast the five (without five: those landed in the first 20 s). */
  own: number;
  others: { name: string; casts: number }[];
  /** The tank's casts on the way there that missed, were dodged or parried. */
  missed: number;
  /** Fury and Arms Warriors in the raid. */
  dpsWarriors: number;
}

/** How the enemy they tanked swung at them, from the log; the tank sims are set up from this. */
export interface TankBossMelee {
  /** Average seconds between swings on them while they tanked (slows and parry haste included). */
  swingGapSec: number;
  /** Two weapons: about every other swing comes right after the one before. */
  dualWield: boolean;
  /** Average landed normal hit before armor and block. */
  hitBeforeArmor: number;
  swings: number;
}

export interface TankMetrics {
  source: number;
  name: string;
  icon: string;
  specLabel: string;
  className: string;
  role: TankRole;
  /** Who they tanked most (boss or add), and their share of that enemy's swings on players. */
  tanked: string;
  /** Its NPC id: names differ between logs in different languages. */
  tankedNpc?: number;
  swingShare: number;
  survivability: {
    armor: number;
    /** Physical damage reduction from armor against a level 63 boss. */
    armorReduction: number;
    maxHp: number;
    maxHpFrom: 'log' | 'damage' | 'stamina';
    /** Health / (1 - armor reduction), without an armor potion or a healer's armor proc. */
    effectiveHealth: number;
    stamina: number;
    /** The armor potion they had up the longest, and their effective health while it was up. */
    armorPotion?: { name: string; uptime: number; effectiveHealth: number };
  };
  gear?: TankGear;
  swings: TankSwings;
  mitigation: TankMitigationBuff[];
  bossDebuffs: { name: string; icon?: string; uptime: number }[];
  /** Share of the fight in the tanking stance/form/aura, and in Cat Form (druids). */
  tankAuraUptime: number;
  catFormUptime?: number;
  /** The same as shares of the swings they took: what counts for a tank who has the boss only part of the kill. */
  tankAuraOnSwings?: number;
  catFormOnSwings?: number;
  /** The log doesn't say whether Righteous Fury was up, so it counts as up. */
  tankAuraAssumed?: true;
  /** Their class's abilities, most cast first, and the share of their time alive those on the global cooldown filled. */
  casts?: TankCasts[];
  gcdShare?: number;
  /** `prePull`: a potion drunk before the pull and still up at it. */
  cooldowns: { name: string; icon?: string; atSec: number; hpPct?: number; prePull?: true }[];
  threatDrops: { name: string; atSec: number }[];
  taunts: { name: string; atSec: number; target?: string }[];
  threat: {
    /** Threat per second on every enemy. */
    tps: number;
    /** Threat per second over the first 5, 10 and 20 seconds. */
    opener: [number, number, number];
    /** Threat per second on the enemy they tanked (the sims have that one target). */
    onTanked: number;
    byAbility: { name: string; icon?: string; share: number }[];
  };
  /** The enemy they tanked: when it first swung, and how much it swung at players who aren't tanks.
   * Missing for peers: only your own raid's data shows who else the enemy hit. */
  holding?: { firstSwingSec?: number; firstSwingOnYou: boolean; swingsOnNonTanks: number; nonTankShare: number };
  dtps: number;
  /** Melee damage taken per second from the enemy they tanked. */
  meleeDtps: number;
  /** The same per second it swung at them (their swings × its swing timer), else over their share of its swings. */
  meleeDtpsTanking?: number;
  opener: TankOpener;
  bossMelee?: TankBossMelee;
  nearDeaths: number;
  died: boolean;
  /** Seconds they were dead: the tank sims hold their threat against the time alive. */
  deadSec?: number;
}

export interface TankFightSummary {
  fight: number;
  encounter: { id: number; name: string };
  durationSec: number;
  tanks: TankMetrics[];
}

export type TankTab = 'Overview' | 'Survival' | 'Threat' | 'Sim' | 'Peers';
/** A part of the Survival tab that a finding, or a link from when it was a tab of its own, opens it at. */
export type TankSection = 'Swings' | 'Mitigation' | 'Cooldowns';

/** The opener next to the peers': fine, or held back mostly by a later start, bad luck or the rotation. */
export interface TankOpenerVerdict {
  /** 'mixed': no part is close to half the gap. 'sunders': low, but the boss had five Sunder Armor in time and turned on nobody else. */
  verdict: 'fine' | 'sunders' | 'start' | 'luck' | 'rotation' | 'mixed';
  /** Warriors: seconds from the first attack to five Sunder Armor, yours and what tanks who cast as many of the five themselves usually take, and whether yours took too long next to that. */
  sunders?: { you?: number; usual: number; slow: boolean };
  /** Threat per second from the pull: yours and the peers' median. */
  tps: number;
  peerTps: number;
  /** From your first attack, with your usual luck: yours and the peers' median. */
  engagedTps: number;
  peerEngagedTps: number;
  /**
   * The gap to the peers in threat per second, split into starting later than them, worse luck than
   * them, and the rest (rotation and gear). Negative parts went your way.
   */
  parts: { start: number; luck: number; rotation: number };
  /** Your and the peers' median first attack and first boss swing on you, seconds after the pull. */
  start: { you?: number; peers?: number; bossYou?: number; bossPeers?: number };
  reasons: string[];
}

/** One tank in the tank sims: what they did next to what WoWSims says their setup can do. */
export interface TankSimPlayer {
  name: string;
  you?: boolean;
  /** Tanked another enemy than you: not in the peers' median. */
  otherTarget?: true;
  role: TankRole;
  swingShare: number;
  /** Threat per second on the boss: from the log, and simmed with their own gear and buffs. */
  actualTps: number;
  simTps: number;
  /** Actual ÷ simmed threat, and that next to the peers' median (100% = like the peers). */
  threatPct: number;
  relativePct: number;
  /** The same over the opener. */
  actualOpenerTps: number;
  simOpenerTps: number;
  openerPct: number;
  /** Melee damage taken per second from the boss while tanking it: from the log (melee taken ÷ share
   * of the boss's swings), and simmed. */
  actualDtps: number;
  simDtps: number;
}

export interface TankSimScenario {
  key: string;
  label: string;
  description: string;
  changes?: string[];
  tps: number;
  dtps: number;
  openerTps?: number;
  deltaTps: number;
  deltaDtps: number;
}

export interface TankSimResult {
  kind: 'tank';
  analysisId: string;
  iterations: number;
  /** The boss as the sims have it, set up from your raid's main tank. */
  boss: { from: string; swingSpeed: number; swingGapSec: number; dualWield: boolean; minBaseDamage: number; hitBeforeArmor: number };
  scenarios: TankSimScenario[];
  players: TankSimPlayer[];
  notes: string[];
  warnings: string[];
}

export interface TankFinding {
  severity: Severity;
  tab: TankTab | TankSection;
  title: string;
  detail: string;
}

export interface TankPeer {
  name: string;
  server?: string;
  region?: string;
  report: string;
  fight: number;
  /** Missing for a tank from your own kill (match `raid`). */
  raidRanking?: { metric: 'execution' | 'speed'; rank: number; guild?: string };
  raid: { tanks: number; healers: number; deaths: number; durationSec: number };
  /** Share of the boss's melee damage on players that this tank took. */
  swingShare: number;
  /** They tanked another enemy than you, so only their gear and cooldowns compare with yours. */
  otherTarget?: true;
}

export interface TankPeerGroup {
  /** `raid`: no ranked raids had one, so the other tanks of your spec in your own kill. */
  match: 'close' | 'loose' | 'role' | 'raid' | 'none';
  description: string;
  you: { role: TankRole; tanks: number; durationSec: number };
  peers: TankPeer[];
  raidsChecked: number;
}

export interface TankAnalysis {
  kind: 'tank';
  id: string;
  generatedAt: string;
  /** Pull time, epoch ms (shown as the raid's date). */
  startTime?: number;
  report: string;
  fight: number;
  encounter: { id: number; name: string };
  durationSec: number;
  kill: boolean;
  you: TankMetrics;
  peers: (TankMetrics & { peer: TankPeer; durationSec: number })[];
  group: TankPeerGroup;
  /** Compared and judged. */
  judged: HealerRow[];
  /** Depends on the raid and the fight: shown, not judged. */
  context: HealerRow[];
  findings: TankFinding[];
  openerVerdict?: TankOpenerVerdict;
  /** Other tanks in your raid on this kill (name, role, share). */
  raidTanks: { name: string; icon: string; role: TankRole; swingShare: number }[];
  /** Your own death on the kill, if you died. */
  died?: OwnDeath;
  warnings: string[];
}

/** A character in a guild's list on Warcraft Logs, for the search by name. */
export interface CharacterRef {
  /** Warcraft Logs' character ID. */
  id: number;
  name: string;
  className: string;
}

/** A guild the search can look for a character in. */
export interface GuildRef {
  /** Warcraft Logs' guild ID. */
  id: number;
  name: string;
  /** "PvP", "Normal"... */
  server: string;
}

/** A log a character has boss kills in. A kill logged by several people is listed in one of them only. */
export interface CharacterRaid {
  report: string;
  title: string;
  startTime: number;
  /** The raids the kills are from ("Hyjal Summit"). */
  zones: string[];
  /** The character's ID in this log. */
  source: number;
  /** Their class and spec icon in this log ("Warrior-Fury"). */
  icon: string;
  /** `percentile`: their parse (healing for a healer), when Warcraft Logs has one. */
  kills: { fight: number; name: string; durationSec: number; percentile?: number }[];
}

export interface CharacterRaids extends CharacterRef {
  /** Newest first. */
  raids: CharacterRaid[];
  /** Logs Warcraft Logs wouldn't give just now. */
  failed: number;
}

/** One of the guild's raids on the front page. */
export interface GuildRaid {
  report: string;
  title: string;
  /** The first boss kill. */
  startTime: number;
  /** The raids the kills are from ("Hyjal Summit"). */
  zones: string[];
  kills: number;
}

/** One tank on one kill, for the raid pages (no peers). */
export interface TankRaidRow {
  source: number;
  name: string;
  icon: string;
  specLabel: string;
  role: TankRole;
  tanked: string;
  swingShare: number;
  effectiveHealth: number;
  avoided: number;
  crushes: number;
  swings: number;
  /** Share of swings taken under Holy Shield / Shield Block (warriors, paladins). */
  coverage?: number;
  /** Threat per second on the enemy they tanked. */
  tps: number;
  opener: number;
  cooldowns: number;
  threatDrops: number;
  died: boolean;
}

export interface TankRaidSummary {
  report: string;
  bosses: { fight: number; name: string; durationSec: number; rows: TankRaidRow[] }[];
}
