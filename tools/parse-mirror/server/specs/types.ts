// A spec module describes everything spec-specific: what to track in the logs,
// which talent presets to assume, and how to build the WoWSims player.
import type { TankDebuff } from '../analysis/debuffCasts.ts';
import type { PlayerFightRaw } from '../analysis/collect.ts';
import type { SimPlayerSetup } from '../sim/request.ts';
import type { WclClient } from '../wcl/client.ts';
import type { WclFightsResponse, WclGear } from '../wcl/types.ts';
import type { PlayerFight } from '../../shared/types.ts';

export interface TalentPreset {
  name: string;
  /** Wowhead-style talent string, e.g. "3400502130201-05050005505012050115". */
  talents: string;
}

/** One entry of a WoWSims APL priority list (the JSON as it is). */
export interface AplListItem {
  hide?: boolean;
  action: { condition?: unknown; castSpell?: { spellId: { spellId?: number; tag?: number } }; [key: string]: unknown };
}

/** A whole WoWSims APL (the JSON as it is): its priority list, groups and variables. */
export interface AplRotation {
  priorityList: AplListItem[];
  groups?: { name: string; actions: unknown[] }[];
  valueVariables?: { name: string; value: unknown }[];
}

/** A spell that's only cast on a proc, and what gives the proc. */
export interface ProcSpell {
  /** The spell, by cast name, and the buff that says to cast it. */
  spell: string;
  name: string;
  aura: number;
  /** The spells that give it. */
  fedBy: string[];
  /** What's cast in its place when the proc doesn't come: the one of these the player's sim casts most. Not given where its luck is in `chanceProcs`. */
  instead?: string[];
  /** Each tick of those rolls for it, through this talent. Its luck isn't in any crit, so the sim measures it (sim/procs.ts). */
  ticks?: { talent: string };
  /** Their crits give a stack each and `sure` one on every hit; the spell is cast at this many. Its luck is the crits'. */
  crits?: { stacks: number; sure: string };
}

/**
 * A proc whose number in a kill is chance, held against what the sim gives for the same hits or casts (specs/chanceProcs.ts has them,
 * sim/chanceProcs.ts does the sums). It shows as one of `damage`, `aura` or `overload`.
 */
export interface ChanceProc {
  name: string;
  /** For the page: "an extra attack". */
  gives: string;
  /** Hits under a name of their own, `perProc` at a time (1). */
  damage?: string;
  perProc?: number;
  /** A buff on the player: every time it came, those while it was up included. */
  aura?: number;
  /** A second hit inside `spell`'s own damage: the log's spell IDs of the cast and of the extra one (the sim tags it 6). */
  overload?: { spell: string; cast: number; log: number };
  /** What rolls for it: casts (by how likely each is next to the others), attacks that hit, and swings of which only the main hand's count. */
  from: {
    casts?: Record<string, number>;
    hits?: string[];
    mainHand?: string[];
    /** Those of `casts` that hit an area and seem to roll more than once (per target or wave): where they're many, the count says nothing. */
    area?: string[];
  };
  /**
   * What one is worth beyond hits of its own: from a sim without the totem, from one with `talent` at `rank` (or a rank more, for a player who has
   * that one; never more than the casts of `spell` it gives), or a cast of `spell`. A buff without it is only counted: the mana Clearcasting saves is
   * worth nothing until the player runs out, and the log can't say what one more was worth.
   */
  worth?: 'windfuryTotem' | 'spell' | { talent: string; rank: number };
  /** The spell it makes them cast more of. */
  spell?: string;
}

export interface SpecConfig {
  key: string;
  className: string;
  specName: string;
  /** Warcraft Logs class/spec IDs as used by the rankings API on fresh/classic. */
  wcl: { classId: number; specId: number; actorType: string };

  /** Casters: time casting (begincast -> cast) counts as active, and gaps between casts matter. */
  caster: boolean;
  /** Label for the active-time metric ("GCD usage", "Time casting"). */
  activityLabel: string;
  /** Idle stretches shorter than this aren't reported as gaps. */
  gapThresholdSec: number;

  /** Abilities whose casts per minute are compared. */
  trackedCasts: { name: string; higherIsBetter: boolean | null }[];
  /** Core rotational abilities with cooldowns: casts vs max possible casts. */
  efficiency: {
    name: string;
    cooldownSec: number;
    /** Damage lands this long after the cast (Curse of Doom). */
    delaySec?: number;
    /** Talents that take seconds off the cooldown, per point. */
    talents?: { name: string; secPerPoint: number }[];
  }[];
  /** Instant abilities that trigger the global cooldown (cast-time spells count from begincast). */
  gcdAbilities: string[];
  /** Attacks that fire by themselves but log a cast time as a spell does (Auto Shot): no part of the time spent acting. */
  autoAttacks?: string[];
  /** Channelled spells and their unhasted length in seconds (one cast event, at the start). */
  channels?: Record<string, number>;
  /**
   * Channels that log a cast for each tick and none for the channel (WoW Forever's Arcane Missiles), with the most
   * ticks one channel has: each run of ticks counts as one cast, busy from a tick before the first to the last.
   */
  tickedChannels?: Record<string, number>;
  gcdSec: number;
  /** Cooldowns whose usage timing is compared (cast names as in the log). */
  cooldowns: string[];
  /** Cooldowns used to finish the boss (e.g. Shadowburn), so their timing depends on kill length. */
  finishers?: string[];
  /** Display names for casts with unclear names, e.g. "Haste" -> "Haste Potion". */
  castLabels: Record<string, string>;
  /**
   * Abilities whose name covers more than the cast (by cast name -> the spell ID that is the cast):
   * Stormstrike logs a cast for each weapon's hit, Seal of Command one for each proc.
   */
  castIds?: Record<string, number[]>;
  /**
   * Log damage names to read as the sim's for the luck analysis, when the game has two versions of
   * one spell and WoWSims only one (Seal of the Martyr is the Alliance's Seal of Blood).
   */
  outcomeAliases?: Record<string, string>;
  /** Spells the rotation only casts on a proc (analysis/procSpells.ts). */
  procSpells?: ProcSpell[];
  /** Procs counted one by one for the luck (specs/chanceProcs.ts). */
  chanceProcs?: ChanceProc[];
  /** Buffs whose uptime is compared (higher is better). */
  uptimes: string[];
  /**
   * Auras the log has as debuffs on the player but that act as buffs (WoW Forever logs Death Wish this way);
   * read from the debuffs table on the player and counted among the buffs.
   */
  selfDebuffs?: string[];
  /** Debuffs the player applies to the boss whose uptime is compared. */
  debuffUptimes?: string[];
  /** Abilities top players should use if the fight allows it (e.g. Execute). */
  expectedAbilities: string[];
  /** Damage spell ID of an execute-range ability, used to measure the execute phase from logs. */
  executeSpellId?: number;
  /** Measure how long the pet was attacking (one more request per player); WoWSims takes it as pet uptime. */
  petUptime?: boolean;
  /** Rage class: track rage gained from damage taken (standing in boss AoE is a real strategy). */
  rageFromDamageTaken?: boolean;
  /** Tank sims: keep when each boss debuff was up on the clock, for the opener (sim/tank.ts). */
  tankOpener?: boolean;
  /** Tank sims: debuffs the rotation puts up itself. Those the player mostly cast don't come from the raid too (sim/tank.ts). */
  tankDebuffs?: TankDebuff[];
  /**
   * A Warcraft Logs resource type (101 rage) to read at the pull, for the sim's starting value: the last
   * reading in the RESOURCE_LOOKBACK_MS before the pull, else 0 (rage decays out of combat, unlogged).
   */
  resourceAtPull?: number;
  /**
   * Hit chance check: the combatant info's hit rating, rating per 1%, the cap against a raid boss,
   * and talents that add hit (per point).
   */
  hit: {
    /** 'gear': the hit rating on the items and enchants (WoW Forever's combatant info has no hit). */
    stat: 'hitSpell' | 'hitMelee' | 'hitRanged' | 'gear';
    perPct: number;
    /** The cap with no bonus weapon skill; with weaponSkill, worked out per weapon (analysis/weaponSkill.ts). */
    capPct: number;
    /** Melee: the cap follows the main hand's weapon skill, and dual wielders' white cap adds 19%. */
    weaponSkill?: boolean;
    /** Hit per talent point, or per rank; offHandOnly: only the off-hand weapon's attacks (shown, not added). */
    talents: { name: string; pctPerPoint?: number; pctByRank?: number[]; offHandOnly?: boolean }[];
    /** Dual wielders: white hits keep gaining from hit up to this (27% against a raid boss), so "over the cap" only counts past it. */
    whiteCapPct?: number;
  };
  /**
   * Melee specs: how much of the boss's dodge (6.5% for a level 63 boss) is gone, with talents that take
   * `perPoint` % of it away per point (Weapon Expertise). Bonus weapon skill is added from the gear.
   */
  expertise?: { talents: { name: string; perPoint: number }[] };

  /** Fallback talents when the armory has nothing, picked by closest tree split. */
  talentPresets: TalentPreset[];

  /**
   * More of the fight summary, read from the log after the rest (a warlock's Demonic Sacrifice, which can take a
   * request of its own). Merged into the player's fight.
   */
  fightExtras?: (ctx: { client: WclClient; report: string; fights: WclFightsResponse; fightId: number; actorName: string; fight: PlayerFight }) => Promise<Partial<PlayerFight>>;

  sim: {
    /** Name of the spec field on the WoWSims Player proto, e.g. "dpsWarrior". */
    specField: string;
    /** Spec options for the WoWSims player, possibly based on what the log shows. */
    specOptions: (raw: PlayerFightRaw, talents: string) => unknown;
    /** File in data/wowsims with the APL rotation (may depend on what the player cast). */
    aplFile: string | ((raw: PlayerFightRaw) => string);
    /**
     * Extra what-ifs on your own setup (a hunter's full melee weave, a warlock's missing Demonic Sacrifice), shown
     * with the other scenarios; none when the list is empty. `setup` changes your sim setup.
     */
    whatIfs?: (raw: PlayerFightRaw) => { key: string; label: string; description: string; setup: (s: SimPlayerSetup) => SimPlayerSetup }[];
    /** Damage abilities the sim can't model ; left out of execution %. */
    unmodeledDamage?: string[];
    /** Spec-specific notes shown with sim results. */
    notes: string[];
    /**
     * Buffs and boss debuffs (aura names) the sim's class code or rotation gives the player itself
     * (Trueshot Aura from talents, Judgement of the Crusader from the rotation). When the player
     * provided them in the log they're left out of the raid environment, so they aren't counted twice.
     */
    selfProvided?: string[];
    /**
     * Buffs left out of the raid environment whenever the player cast the spell that gives them, on anyone (buff name ->
     * cast name): a Balance druid's Innervate, whose buff on them is either their own or Dreamstate's share of one given
     * away (the sim models both); an Elemental's Mana Tide (cast as Mana Tide Totem), which the rotation drops itself.
     */
    selfProvidedIfCast?: Record<string, string>;
    /** What crits and hits feed, for the luck panel's knock-on wording ("rage, Flurry"). */
    knockOn?: string;
    /**
     * Toggle APL priority-list groups (by group name) so the sim plays like real top players.
     * WoWSims APLs use hidden groups as on/off switches.
     */
    aplGroups?: { enable?: string[]; disable?: string[] };
    /**
     * APL groups switched on when the player cast a spell often enough to be part of their rotation (group name -> cast
     * name, castOften) and off when they didn't: the rotation weaves Rend or Sunders only if the player did. `once`: any
     * cast is enough (a long cooldown). Runs before aplGroups.
     */
    aplGroupsByCast?: Record<string, string | { cast: string; once: true }>;
    /**
     * Change the APL's priority list in place, for rotation changes groups can't switch: e.g.
     * moving an action up so the sim plays like top players, or a seal the player chose. Runs after aplGroups.
     */
    aplEdit?: (priorityList: AplListItem[], player: PlayerUse) => void;
    /** As aplEdit, for changes to the groups and variables too (a warlock's Hellfire on adds). Runs after aplEdit. */
    aplRewrite?: (apl: AplRotation, player: PlayerUse, aplFile: string, fight?: AplFight) => void;
    /**
     * Rotation spells the sim only casts when the player cast them in the log (by cast name): e.g.
     * Immolate or Siphon Life for warlocks who skip them. The APL's actions for them are switched off. With `onSelf`,
     * only when they cast it on themselves (ownAuras): a druid whose Innervate went to a healer gets none in the sim.
     */
    onlyIfCast?: { spellId: number; name: string; onSelf?: boolean }[];
    /**
     * Target dummies (empty players) to add to the raid: someone for a spell the player cast on another, e.g. a
     * Balance druid's Innervate given to a healer, whose Dreamstate share comes back to the druid. They join the
     * player's party after the player, so the first is raid slot 1.
     */
    targetDummies?: (raw: PlayerFightRaw) => number;
    /**
     * APL value variables to set (by variable name, as APL values): from the simmed gear (which
     * branch of a rotation fits the weapons; follows gear swaps in what-ifs) or from what the player
     * did (`used`: cast names and pet summons; `ownAuras`: see PlayerFightRaw; `buffs`: the buffs they had, a seal
     * cast before the pull among them), e.g. "Use Faerie Fire".
     */
    aplVariables?: (gear: (WclGear | undefined)[], player: PlayerUse) => Record<string, unknown>;
    /**
     * APL groups (by name) whose actions become one cast of the given spell, from what the player did: the aura a
     * paladin keeps up, the seal it judges for the raid. `null` empties the group.
     */
    aplGroupCasts?: (player: PlayerUse) => Record<string, { spellId: number; rank?: number } | null>;
    /**
     * Buffs the sim's rotation always gives the player itself (an Elemental's own totems): left out
     * of the raid environment whoever gave them in the log, because WoWSims would stack the two.
     */
    excludeBuffs?: string[];
    /**
     * Cooldowns the sim uses at the time the player first used them in the log (or never, if they
     * didn't), instead of the APL's own timing. For situational cooldowns a raid plans around
     * (Retaliation, Shield Wall), not ones a player should press on cooldown.
     */
    timedCooldowns?: {
      spellId: number;
      name: string;
      /** Keep the APL's own condition too (e.g. don't recast while active). */
      keepCondition?: boolean;
      /** A pet summon that shows it was used before the pull (Fire Elemental Totem): then it goes at 0 s. */
      pet?: string;
      /**
       * Its aura, up from the pull with no use in the log when it was cast before the pull (Retaliation): then the APL's
       * own pre-pull cast stays, or it goes at 0 s.
       */
      prepullAura?: string;
      /**
       * A warrior cooldown the sim's stance can't cast (Retaliation in Defensive Stance) goes with a swap to its stance
       * and back. Only where the rotation doesn't swap stances around it itself (Arms' stance dance does).
       */
      stanceSwap?: boolean;
      /** Its cast time: the log has the end of the cast, so the sim starts it this much earlier. */
      castSec?: number;
      /** A use at 0 s was before the pull (a warlock's Infernal): the sim casts it this many seconds before it. */
      prepullSec?: number;
      /** What not using it costs has a finding of its own (infernal.ts), so the cooldown what-if only moves one you used. */
      onlyIfUsed?: boolean;
    }[];
    /**
     * An APL value variable holding when the rotation starts its other cooldowns (potions, on-use
     * trinkets via autocastOtherCooldowns), set to the first time the player used any of
     * `cooldowns` in the log, so they stack with the timed cooldowns as the player stacked them.
     * Unset (the player used none of them) keeps the APL's own value.
     */
    cooldownDelay?: { variable: string; cooldowns: string[] };
    distanceFromTarget: number;
    defaultRace: { horde: string; alliance: string };
  };
}

/** What the rotation is played against, for the APL hooks. */
export interface AplFight {
  /** The target that is only up while at least three adds are: when it comes next is when the next wave does. */
  waveTarget?: number;
}

/** What the player did, for the APL hooks: cast names and pet summons, their own auras, and the buffs they had. */
export interface PlayerUse {
  used: string[];
  /** Casts per minute alive of each cast in `used`, for castOften. */
  perMinute?: Record<string, number>;
  /** The spell ID of the rank they cast most, of each cast in `used`. */
  ranks?: Record<string, number>;
  ownAuras: string[];
  buffs?: string[];
  /** Ticks per second of each of their DoTs on adds, while adds were up. */
  addTicks?: Record<string, number>;
}

/**
 * Whether a spell was part of the player's rotation: a stray cast isn't. A hunter who cast Aimed Shot once would
 * otherwise get a sim that casts it on cooldown, in place of Multi-Shot. About a fifth of what the spell's cooldown (or
 * duration) allows is enough; 0.5 a minute for the rest. Without rates, any cast counts.
 */
export const castOften = (player: Pick<PlayerUse, 'used' | 'perMinute'>, name: string, perMinute = 0.5) =>
  player.used.includes(name) && (player.perMinute?.[name] ?? Infinity) >= perMinute;

export const castLabel = (spec: SpecConfig, name: string) => spec.castLabels[name] ?? name;

export function talentSplit(talents: string): [number, number, number] {
  const trees = talents.split('-');
  const sum = (s = '') => [...s].reduce((a, c) => a + Number(c), 0);
  return [sum(trees[0]), sum(trees[1]), sum(trees[2])];
}
