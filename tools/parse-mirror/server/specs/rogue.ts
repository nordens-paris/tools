// WoW Forever's rogues: Assassination, Combat and Subtlety share one class, one sim spec (rogue, no options) and
// one WoWSims APL (ui/specs/rogue/dps/apls/default.apl.json), which picks its builder from the talents: Mutilate,
// Hemorrhage, or Sinister Strike (Backstab with daggers when "Use Backstab" is on). Forever adds Shank, Death Mark
// (a Subtlety finisher), Venom and Boot Knife. Poisons come from the weapons' temporary enchants in the log, like
// stones and oils (consumes.ts); the sim procs them off the weapon that carries them.
import { MELEE_RACIALS } from './melee.ts';
import { MELEE_TRINKETS } from './trinkets.ts';
import { INSTANT_POISON, MELEE_PROCS } from './chanceProcs.ts';
import { castOften, type PlayerUse, type SpecConfig } from './types.ts';

const ADRENALINE_RUSH = 13750;
const BLADE_FLURRY = 13877;

const ROGUE_COOLDOWNS = [...MELEE_RACIALS, 'Restore Energy', 'Vanish', 'Preparation', ...MELEE_TRINKETS];

/** Openers that need stealth: a rogue who used one started the fight in stealth. */
const STEALTH_OPENERS = ['Garrote', 'Ambush', 'Cheap Shot', 'Premeditation'];
const on = (yes: boolean) => ({ const: { val: yes ? 'true' : 'false' } });

const rogueBase = {
  className: 'Rogue',
  caster: false,
  activityLabel: 'GCD usage',
  gapThresholdSec: 2,
  gcdAbilities: [
    'Sinister Strike',
    'Mutilate',
    'Hemorrhage',
    'Backstab',
    'Ghostly Strike',
    'Shank',
    'Slice and Dice',
    'Rupture',
    'Eviscerate',
    'Death Mark',
    'Expose Armor',
    'Garrote',
    'Ambush',
    'Kidney Shot',
    'Feint',
    'Kick',
    'Blade Flurry',
    'Preparation',
  ],
  gcdSec: 1,
  castLabels: { 'Restore Energy': 'Thistle Tea' },
  chanceProcs: [...MELEE_PROCS, INSTANT_POISON],
  debuffUptimes: ['Rupture', 'Expose Armor'],
  expectedAbilities: [],
  efficiency: [],
  // Hit rating from the gear, 10 per 1%; the cap follows the main hand's weapon skill, and dual wielders' white
  // hits miss 19% more (see warrior.ts). Precision adds 1% per rank (13705).
  hit: { stat: 'gear', perPct: 10, capPct: 8, weaponSkill: true, talents: [{ name: 'Precision', pctPerPoint: 1 }] },
  // Weapon Expertise takes 2% per rank off the boss's dodge (30919, A_MOD_EXPERTISE).
  expertise: { talents: [{ name: 'Weapon Expertise', perPoint: 2 }] },
  // Presets from the sim (ui/specs/rogue/dps/presets.ts), only when the log has no talent tree.
  talentPresets: [
    { name: 'Asn Muti', talents: '00530311231251031-32030302020103-001' },
    { name: 'Combat SS', talents: '00530320201-3200132202012321551' },
    { name: 'Combat BS', talents: '005303002-3203030202012321351-005' },
    { name: 'Death Mark no Slice', talents: '005320012-320002-025210231321101151' },
    { name: 'Death Mark with Slice', talents: '005303012-320001-025210231321101151' },
    { name: 'Combat Venom', talents: '00530320241001-320013220201232115' },
    { name: 'Hemo Seal Fate', talents: '0053031121135102-02-0052030313210001' },
  ],
} satisfies Partial<SpecConfig>;

const rogueSim = {
  specField: 'rogue',
  specOptions: () => ({ options: { classOptions: {} } }),
  aplFile: 'rogue.apl.json',
  // The APL's switches, from what the player did: Slice and Dice, daggers from behind, their own Expose Armor, a
  // stealth opener, Ambush, and Vanish for another opener.
  aplVariables: (_gear: unknown, player: PlayerUse) => ({
    'Use Slice and Dice': on(castOften(player, 'Slice and Dice')),
    'Use Backstab': on(castOften(player, 'Backstab', 1)),
    'Use Expose Armor': on(castOften(player, 'Expose Armor', 0.4)),
    'Start In Stealth': on(STEALTH_OPENERS.some((s) => player.used.includes(s))),
    'Use Ambush Opener': on(player.used.includes('Ambush')),
    'Use Vanish for Damage': on(player.used.includes('Vanish')),
  }),
  // Your own Expose Armor comes from your rotation in the sim.
  selfProvided: ['Expose Armor'],
  timedCooldowns: [
    { spellId: ADRENALINE_RUSH, name: 'Adrenaline Rush' },
    { spellId: BLADE_FLURRY, name: 'Blade Flurry' },
  ],
  notes: [
    'Talents come from the log; the rotation is WoWSims Forever’s rogue APL, which picks Mutilate, Hemorrhage or Sinister Strike from your talents.',
    'Slice and Dice, Backstab, your own Expose Armor, a stealth opener, Ambush and Vanish are used only if you used them in the log (the first three: regularly, not once).',
    'Poisons come from your weapons in the log. Adrenaline Rush and Blade Flurry are used when you first used them, or never if you didn’t.',
  ],
  knockOn: 'combo points, energy and poison procs',
  distanceFromTarget: 5,
  // Without a racial cast in the log the race is a guess; Undead has no damage racial, so the sim doesn't add one.
  defaultRace: { horde: 'RaceUndead', alliance: 'RaceHuman' },
} satisfies Partial<SpecConfig['sim']>;

const BUILDERS_AND_FINISHERS = (builder: string, extra: string[] = []) => [
  { name: builder, higherIsBetter: true },
  ...extra.map((name) => ({ name, higherIsBetter: null })),
  ...['Slice and Dice', 'Rupture', 'Eviscerate', 'Shank', 'Expose Armor', 'Garrote', 'Ambush', 'Backstab'].map((name) => ({ name, higherIsBetter: null })),
];

// Mutilate (two weapons, from behind) and Eviscerate, with Cold Blood, Seal Fate and Venom.
export const rogueAssassination: SpecConfig = {
  ...rogueBase,
  key: 'rogue-assassination',
  specName: 'Assassination',
  wcl: { classId: 8, specId: 1, actorType: 'Rogue' },
  trackedCasts: BUILDERS_AND_FINISHERS('Mutilate'),
  cooldowns: ['Cold Blood', ...ROGUE_COOLDOWNS],
  uptimes: ['Slice and Dice', 'Venom'],
  sim: { ...rogueSim },
};

// Sinister Strike (Backstab with daggers), Slice and Dice, Rupture and Eviscerate, with Blade Flurry and Adrenaline Rush.
export const rogueCombat: SpecConfig = {
  ...rogueBase,
  key: 'rogue-combat',
  specName: 'Combat',
  wcl: { classId: 8, specId: 2, actorType: 'Rogue' },
  trackedCasts: BUILDERS_AND_FINISHERS('Sinister Strike'),
  cooldowns: ['Adrenaline Rush', 'Blade Flurry', ...ROGUE_COOLDOWNS],
  uptimes: ['Slice and Dice', 'Adrenaline Rush', 'Blade Flurry'],
  sim: { ...rogueSim },
};

// Hemorrhage, Ghostly Strike and Forever's Death Mark finisher, with Premeditation and Preparation.
export const rogueSubtlety: SpecConfig = {
  ...rogueBase,
  key: 'rogue-subtlety',
  specName: 'Subtlety',
  wcl: { classId: 8, specId: 3, actorType: 'Rogue' },
  trackedCasts: BUILDERS_AND_FINISHERS('Hemorrhage', ['Ghostly Strike', 'Death Mark']),
  cooldowns: ['Premeditation', ...ROGUE_COOLDOWNS],
  uptimes: ['Slice and Dice', 'Ghostly Strike', 'Boot Knife'],
  debuffUptimes: ['Rupture', 'Expose Armor', 'Death Mark'],
  chanceProcs: MELEE_PROCS,
  sim: { ...rogueSim },
};
