// What WoW Forever's DPS warrior specs (warrior-fury.ts, warrior-arms.ts) share: one class, one sim spec
// (dpsWarrior), the same cooldowns, hit rules and options. Spell IDs are Forever's; logs and the sim agree, except
// Execute: the sim casts 20662, the log's damage is 20647.
import { itemInfo } from '../data/db.ts';
import type { PlayerFightRaw } from '../analysis/collect.ts';
import { MELEE_RACIALS } from './melee.ts';
import { MELEE_TRINKETS } from './trinkets.ts';
import { MELEE_PROCS } from './chanceProcs.ts';
import type { SpecConfig } from './types.ts';

export const RECKLESSNESS = 1719;
export const DEATH_WISH = 12328;
export const RETALIATION = 20230;
/**
 * Retaliation: a 15-minute cooldown a raid plans around, cast in Battle Stance (before the pull, or with a stance swap).
 * The sim casts it only when the player did, then.
 */
export const RETALIATION_TIMED = { spellId: RETALIATION, name: 'Retaliation', prepullAura: 'Retaliation', stanceSwap: true };

/** The main hand's index in combatant info gear. */
const MAIN_HAND = 15;
/** HandType of the main hand (items.json h: 4 two hand). */
export const twoHanded = (gear: (undefined | { id: number })[]) => itemInfo(gear[MAIN_HAND]?.id ?? 0)?.h === 4;

export const WARRIOR_GCD_ABILITIES = [
  'Bloodthirst',
  'Whirlwind',
  'Mortal Strike',
  'Slam',
  'Execute',
  'Hamstring',
  'Overpower',
  'Rend',
  'Spearing Strike',
  'Reckless Swings',
  'Victory Rush',
  'Sunder Armor',
  'Battle Shout',
  'Demoralizing Shout',
  'Intercept',
  'Thunder Clap',
  'Death Wish',
  'Berserker Rage',
  'Recklessness',
  'Retaliation',
  'Pummel',
];

/** Cooldowns every warrior can press: rage tools, racials, potions and on-use trinkets. */
export const WARRIOR_COOLDOWNS = ['Recklessness', 'Retaliation', 'Bloodrage', 'Berserker Rage', ...MELEE_RACIALS, 'Mighty Rage', 'Juju Flurry', ...MELEE_TRINKETS];

export const warriorBase = {
  className: 'Warrior',
  caster: false,
  activityLabel: 'GCD usage',
  gapThresholdSec: 3,
  gcdAbilities: WARRIOR_GCD_ABILITIES,
  gcdSec: 1.5,
  castLabels: { 'Mighty Rage': 'Mighty Rage Potion' },
  // One cast per hit for these, but the sim and the log both count Execute's cast (20662) apart from its damage (20647).
  castIds: { Execute: [20662] },
  // Forever logs Death Wish as a debuff on the warrior.
  selfDebuffs: ['Death Wish'],
  expectedAbilities: ['Execute'],
  chanceProcs: MELEE_PROCS,
  executeSpellId: 20647,
  rageFromDamageTaken: true,
  // Starting rage from the log (101 is rage in Warcraft Logs' resource graphs).
  resourceAtPull: 101,
  // Hit rating from the gear (combatant info has none in Forever), 10 per 1%. The miss chance depends on weapon
  // skill per hand: 8% for specials against a level 63 boss at no bonus skill, 6% with 5 (a racial), and white
  // hits while dual wielding miss 19% more (sim/core/target.go and spell_outcome.go).
  hit: {
    stat: 'gear',
    perPct: 10,
    capPct: 8,
    weaponSkill: true,
    // Furious Precision: off-hand weapon attacks only (spell 1323963, equip slot off hand; warrior_test.go).
    talents: [{ name: 'Furious Precision', pctByRank: [4, 7, 10], offHandOnly: true }],
  },
  // Presets from the sim (ui/specs/warrior/dps/presets.ts), only when the log has no talent tree.
  talentPresets: [
    { name: 'Fury', talents: '30303213102-050530035122100231' },
    { name: 'Fury 2H', talents: '30303213032-050500350122110231' },
    { name: 'Arms', talents: '30303213132215201-05050005012-1' },
  ],
} satisfies Partial<SpecConfig>;

/** The sim's warrior options from what the player did: the stance they fight in, their shout and its rank. */
export function warriorOptions(raw: PlayerFightRaw, defaultStance: 'WarriorStanceBattle' | 'WarriorStanceBerserker' | 'WarriorStanceDefensive') {
  const casts = raw.fight.casts;
  return {
    options: {
      classOptions: {
        queueDelay: 250,
        // The rage they had at the pull: carried over from trash or a pre-pull Bloodrage, 0 after a wait.
        startingRage: Math.min(100, Math.max(0, Math.round(raw.resourceAtPull ?? 0))),
        useBattleShout: casts.some((c) => c.name === 'Battle Shout'),
        // The rank the player shouted with: rank 7 (25289) needs the manual.
        hasBattleShoutRank7: casts.some((c) => c.id === 25289),
        // The sim turns on Battlegear of Wrath's 3-piece from the gear itself (sim/warrior/items.go); this is for a
        // set the sim can't see.
        hasBsT2: false,
        defaultStance,
        stanceSnapshot: true,
      },
    },
  };
}

/** Sim settings both specs use. */
export const warriorSim = {
  specField: 'dpsWarrior',
  timedCooldowns: [
    { spellId: RECKLESSNESS, name: 'Recklessness' },
    { spellId: DEATH_WISH, name: 'Death Wish' },
    RETALIATION_TIMED,
  ],
  distanceFromTarget: 5,
  defaultRace: { horde: 'RaceOrc', alliance: 'RaceHuman' },
} satisfies Partial<SpecConfig['sim']>;
