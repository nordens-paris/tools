import type { SpecConfig } from './types.ts';
import { WARRIOR_COOLDOWNS, warriorBase, warriorOptions, warriorSim } from './warrior.ts';

// Arms in WoW Forever: a two-hander in Battle Stance around Mortal Strike, Overpower, Rend and Slam (a 1.5 s cast on
// a 15 s cooldown, which Improved Slam changes), with Forever's Spearing Strike (more damage to Giants and
// Dragonkin), Bloodthrill (Overpower from swings into a Rended target) and Weaponmaster. Deep Wounds is the Arms
// bleed. Stance dancing to Berserker Stance is a rotation option.
export const warriorArms: SpecConfig = {
  ...warriorBase,
  key: 'warrior-arms',
  specName: 'Arms',
  wcl: { classId: 11, specId: 1, actorType: 'Warrior' },

  trackedCasts: [
    { name: 'Mortal Strike', higherIsBetter: true },
    { name: 'Overpower', higherIsBetter: null },
    { name: 'Slam', higherIsBetter: null },
    { name: 'Rend', higherIsBetter: null },
    { name: 'Spearing Strike', higherIsBetter: null },
    { name: 'Execute', higherIsBetter: null },
    { name: 'Heroic Strike', higherIsBetter: null },
    { name: 'Cleave', higherIsBetter: null },
    { name: 'Whirlwind', higherIsBetter: null },
    { name: 'Sweeping Strikes', higherIsBetter: null },
    { name: 'Reckless Swings', higherIsBetter: null },
    { name: 'Hamstring', higherIsBetter: null },
    { name: 'Victory Rush', higherIsBetter: null },
    { name: 'Sunder Armor', higherIsBetter: null },
  ],
  // Mortal Strike is the one cooldown every Arms warrior has (6 s). Slam's and Spearing Strike's depend on talents.
  efficiency: [{ name: 'Mortal Strike', cooldownSec: 6 }],
  cooldowns: ['Death Wish', 'Sweeping Strikes', ...WARRIOR_COOLDOWNS],
  uptimes: ['Battle Shout', 'Flurry', 'Enrage', 'Death Wish', 'Recklessness', 'Sweeping Strikes', 'Berserker Rage'],

  sim: {
    ...warriorSim,
    specOptions: (raw) => warriorOptions(raw, 'WarriorStanceBattle'),
    aplFile: 'warrior-arms.apl.json',
    notes: [
      'Talents come from the log; the rotation is WoWSims Forever’s Arms APL.',
      'Recklessness, Death Wish and Retaliation are used when you first used them in the log, or never if you didn’t.',
      'Your sim gets the rage from the hits you took, and the Enrages they started, at the times in the log. The compared players’ sims get theirs.',
      'Stance dancing (Berserker Stance between Overpowers), Sunder Armor and Hamstring weaving are switched on or off by whether you did them.',
    ],
    knockOn: 'extra rage, Deep Wounds and Overpower procs',
    // Groups that switch rotation lines on and off by what the player did (see aplGroupsFor in request.ts). An Arms
    // warrior who went into Berserker Stance was stance dancing; Recklessness needs it too.
    aplGroupsByCast: {
      'Recklessness ON/OFF': { cast: 'Recklessness', once: true },
      'Stance Dance ON/OFF': { cast: 'Berserker Stance', once: true },
      'Hamstring Weave ON/OFF': 'Hamstring',
      'Sunder Armor': 'Sunder Armor',
    },
  },
};
