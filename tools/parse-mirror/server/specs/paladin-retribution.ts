// WoW Forever's Retribution paladin. Forever adds Unsealed Wrath: a seal's Echo stacks up while it is active, and
// top paladins twist Seal of Command and Seal of Righteousness on those stacks, judging in between. WoWSims Forever's
// rotations are SIML files (ui/specs/paladin/retribution/apls/*.apl.siml), compiled to APL JSON by the built
// wowsimcli (extract-wowsims-data.mjs): the default one (Unsealed Wrath with Seal of Command, or one seal without
// it), Holy Shock's, and Unsealed Wrath twisting Seal of Fury. The sim's own UI picks among them and sets their
// variables from its "simple" rotation (ui/specs/paladin/retribution/spec.ts); this does the same from the log.
import { talentRank } from '../data/talents.ts';
import { MELEE_RACIALS } from './melee.ts';
import { MELEE_TRINKETS } from './trinkets.ts';
import { MELEE_PROCS, SEAL_OF_COMMAND } from './chanceProcs.ts';
import type { PlayerUse, SpecConfig } from './types.ts';

const on = (yes: boolean) => ({ const: { val: yes ? 'true' : 'false' } });

// The seal a paladin judges for the raid (it stays on the boss as a debuff), by the seal's or the debuff's name.
const JUDGEMENTS = [
  { seal: 'Seal of the Crusader', debuff: 'Judgement of the Crusader', spell: { spellId: 20308, rank: 6 } },
  { seal: 'Seal of Wisdom', debuff: 'Judgement of Wisdom', spell: { spellId: 20357, rank: 3 } },
  { seal: 'Seal of Light', debuff: 'Judgement of Light', spell: { spellId: 20349, rank: 4 } },
];
// The auras the sim can turn on before the pull (ui/specs/paladin/retribution/inputs.ts AURA_SPELLS).
const AURAS: Record<string, { spellId: number; rank?: number }> = {
  'Retribution Aura': { spellId: 10301, rank: 5 },
  'Devotion Aura': { spellId: 10293, rank: 7 },
  'Concentration Aura': { spellId: 19746 },
  'Fire Resistance Aura': { spellId: 19900, rank: 3 },
  'Frost Resistance Aura': { spellId: 19898, rank: 3 },
  'Shadow Resistance Aura': { spellId: 19896, rank: 3 },
};

/** The judgement the player kept on the boss: their own debuff on it, else the seal they had up. */
export const assignedJudgement = ({ ownAuras, buffs = [] }: PlayerUse) =>
  JUDGEMENTS.find((j) => ownAuras.includes(j.debuff)) ?? JUDGEMENTS.find((j) => buffs.includes(j.seal));

export const paladinRetribution: SpecConfig = {
  key: 'paladin-retribution',
  className: 'Paladin',
  specName: 'Retribution',
  wcl: { classId: 6, specId: 3, actorType: 'Paladin' },
  caster: false,
  activityLabel: 'GCD usage',
  gapThresholdSec: 3,

  trackedCasts: [
    { name: 'Holy Strike', higherIsBetter: true },
    { name: 'Judgement', higherIsBetter: true },
    { name: 'Consecration', higherIsBetter: null },
    { name: 'Hammer of Wrath', higherIsBetter: null },
    { name: 'Holy Shock', higherIsBetter: null },
    { name: 'Exorcism', higherIsBetter: null },
    { name: 'Seal of Command', higherIsBetter: null },
    { name: 'Seal of Righteousness', higherIsBetter: null },
    { name: 'Seal of Fury', higherIsBetter: null },
  ],
  efficiency: [],
  // Seal of Command logs a cast for each proc (20424) as well as the seal's own (its five ranks).
  castIds: { 'Seal of Command': [20375, 20915, 20918, 20919, 20920] },
  chanceProcs: [...MELEE_PROCS, SEAL_OF_COMMAND],
  gcdAbilities: [
    'Holy Strike',
    'Consecration',
    'Hammer of Wrath',
    'Holy Shock',
    'Exorcism',
    'Holy Wrath',
    'Seal of Command',
    'Seal of Righteousness',
    'Seal of Fury',
    'Seal of the Crusader',
    'Seal of Wisdom',
    'Seal of Light',
    'Seal of Justice',
    'Hammer of Justice',
    'Cleanse',
  ],
  gcdSec: 1.5,
  cooldowns: ['Divine Favor', ...MELEE_RACIALS, 'Restore Mana', ...MELEE_TRINKETS],
  castLabels: { 'Restore Mana': 'Mana Potion' },
  // Vengeance's buff is "Conviction" in some logs (the same spell, 20050). Seals and the judgement on the boss aren't
  // compared: which seal a paladin keeps up is the build's (Holy Shock or Unsealed Wrath), which judgement the raid's.
  uptimes: ['Vengeance', 'Conviction'],
  expectedAbilities: ['Hammer of Wrath'],
  // Hit rating from the gear, 10 per 1%; the cap follows the weapon's skill. Precision adds 1% per rank (20189).
  hit: { stat: 'gear', perPct: 10, capPct: 8, weaponSkill: true, talents: [{ name: 'Precision', pctPerPoint: 1 }] },
  // The sim's builds, only when the log has no talent tree.
  talentPresets: [
    { name: 'Unsealed Wrath', talents: '050050002-503-05233011201301351' },
    { name: 'Holy Shock', talents: '05025210220121--0523300121130133' },
  ],

  sim: {
    specField: 'retributionPaladin',
    specOptions: () => ({ options: { classOptions: {} } }),
    // Holy Shock's rotation with the talent; Unsealed Wrath twisting Seal of Fury if the player cast it; else the
    // default one, which twists Seal of Command and Seal of Righteousness under Unsealed Wrath.
    aplFile: (raw) =>
      talentRank('Paladin', raw.fight.talents, 'Holy Shock') > 0
        ? 'paladin-retribution-holy-shock.apl.json'
        : talentRank('Paladin', raw.fight.talents, 'Unsealed Wrath') > 0 && raw.fight.casts.some((c) => c.name === 'Seal of Fury')
          ? 'paladin-retribution-uw-sof.apl.json'
          : 'paladin-retribution.apl.json',
    // The seal they kept up without Unsealed Wrath (the rotation ignores this with it) and whether they judged a seal
    // for the raid.
    aplVariables: (_gear, player) => {
      // A seal cast less than a fifth as often as the other one was a stray cast, not the seal they fought with.
      const rate = (seal: string) => (player.used.includes(seal) ? (player.perMinute?.[seal] ?? 1) : 0);
      const [commands, righteous] = [rate('Seal of Command'), rate('Seal of Righteousness')];
      const command = commands > 0 && commands >= righteous / 5;
      const righteousness = righteous > 0 && righteous >= commands / 5;
      return {
        'Has assigned judgement': on(!!assignedJudgement(player)),
        'Use Seal of Command': on(command || !righteousness),
        'Use Seal of Righteousness': on(righteousness || !command),
      };
    },
    aplGroupCasts: (player) => {
      const aura = Object.keys(AURAS).find((a) => player.ownAuras.includes(a));
      return {
        'Activate assigned aura': aura ? AURAS[aura] : null,
        'Cast assigned judgement': assignedJudgement(player)?.spell ?? null,
      };
    },
    // The sim's rotation judges and keeps the aura up itself.
    // Vindication too: the sim's paladin applies it from the talent.
    selfProvided: [...JUDGEMENTS.map((j) => j.debuff), ...Object.keys(AURAS), 'Vindication'],
    notes: [
      'Talents come from the log; the rotation is WoWSims Forever’s Retribution APL: Holy Strike, Judgement, Consecration, Hammer of Wrath and Exorcism, twisting Seal of Command and Seal of Righteousness under Unsealed Wrath (Holy Shock’s rotation with that talent).',
      'The seal you judged for the raid (Crusader, Wisdom or Light) and your aura come from the log.',
    ],
    knockOn: 'Seal of Command procs, Echo stacks and Vengeance',
    distanceFromTarget: 5,
    defaultRace: { horde: 'RaceUndead', alliance: 'RaceHuman' },
  },
};
