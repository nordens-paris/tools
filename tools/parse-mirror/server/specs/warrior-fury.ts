import type { SpecConfig } from './types.ts';
import { twoHanded, WARRIOR_COOLDOWNS, warriorBase, warriorOptions, warriorSim } from './warrior.ts';

export const warriorFury: SpecConfig = {
  ...warriorBase,
  key: 'warrior-fury',
  specName: 'Fury',
  wcl: { classId: 11, specId: 2, actorType: 'Warrior' },

  trackedCasts: [
    { name: 'Bloodthirst', higherIsBetter: true },
    { name: 'Whirlwind', higherIsBetter: true },
    { name: 'Heroic Strike', higherIsBetter: null },
    { name: 'Cleave', higherIsBetter: null },
    { name: 'Execute', higherIsBetter: null },
    { name: 'Reckless Swings', higherIsBetter: null },
    { name: 'Overpower', higherIsBetter: null },
    { name: 'Rend', higherIsBetter: null },
    { name: 'Hamstring', higherIsBetter: null },
    { name: 'Spearing Strike', higherIsBetter: null },
    { name: 'Victory Rush', higherIsBetter: null },
    { name: 'Sunder Armor', higherIsBetter: null },
  ],
  efficiency: [
    { name: 'Bloodthirst', cooldownSec: 6 },
    // Improved Whirlwind: 1 s per point.
    { name: 'Whirlwind', cooldownSec: 10, talents: [{ name: 'Improved Whirlwind', secPerPoint: 1 }] },
  ],
  cooldowns: ['Death Wish', ...WARRIOR_COOLDOWNS],
  uptimes: ['Flurry', 'Enrage', 'Death Wish', 'Recklessness', 'Battle Shout', 'Gore Drinker', 'Blood Craze', 'Berserker Rage'],

  sim: {
    ...warriorSim,
    specOptions: (raw) => warriorOptions(raw, 'WarriorStanceBerserker'),
    // The sim's two Fury rotations: dual wield, or a two-hander's rage thresholds.
    aplFile: (raw) => (twoHanded(raw.combatant?.gear ?? []) ? 'warrior-fury-2h.apl.json' : 'warrior-fury.apl.json'),
    notes: [
      'Talents come from the log; the rotation is WoWSims Forever’s Fury APL (the two-hander version with a two-handed weapon).',
      'Recklessness, Death Wish and Retaliation are used when you first used them in the log, or never if you didn’t.',
      'Your sim gets the rage from the hits you took, and the Enrages they started, at the times in the log. The compared players’ sims get theirs.',
      'Sunder Armor, Rend, Hamstring and Overpower weaving are switched on or off by whether you cast them (at least once every two minutes).',
    ],
    knockOn: 'extra rage, Flurry and Enrage',
    // Groups that switch rotation lines on and off by what the player did (see aplGroupsFor in request.ts).
    aplGroupsByCast: {
      'Recklessness ON/OFF': { cast: 'Recklessness', once: true },
      'Rend Weave ON/OFF': 'Rend',
      'Hamstring Weave ON/OFF': 'Hamstring',
      'Sunder Armor': 'Sunder Armor',
      'Overpower Weaving': 'Overpower',
    },
  },
};
