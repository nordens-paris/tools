// WoW Forever's Feral cat. Forever adds Shifting Power (energy back), Primal Bite and Predatory Discipline (Ferocious
// Bite with Rip up); Shred, Rake, Rip and Bite are the rest. WoWSims Forever's one cat rotation
// (ui/specs/druid/feralcat/apls/adaptive.apl.siml, compiled to druid-feral.apl.json) adapts to the talents itself.
// Warcraft Logs gives bears the same "Druid-Feral" icon: one in bear form most of the fight gets the tank page
// (server/index.ts roleOf, tanks.ts).
import { MELEE_RACIALS } from './melee.ts';
import { MELEE_TRINKETS } from './trinkets.ts';
import { FERAL_PROCS } from './chanceProcs.ts';
import type { SpecConfig } from './types.ts';

const FAERIE_FIRE = 9907;
const INNERVATE = 29166;

export const druidFeral: SpecConfig = {
  key: 'druid-feral',
  className: 'Druid',
  specName: 'Feral',
  wcl: { classId: 2, specId: 2, actorType: 'Druid' },
  caster: false,
  activityLabel: 'GCD usage',
  gapThresholdSec: 2,

  trackedCasts: [
    { name: 'Shred', higherIsBetter: true },
    { name: 'Rip', higherIsBetter: null },
    { name: 'Rake', higherIsBetter: null },
    { name: 'Ferocious Bite', higherIsBetter: null },
    { name: 'Claw', higherIsBetter: null },
    { name: 'Shifting Power', higherIsBetter: true },
    { name: 'Faerie Fire', higherIsBetter: null },
  ],
  efficiency: [],
  gcdAbilities: [
    'Shred',
    'Claw',
    'Rake',
    'Rip',
    'Ferocious Bite',
    'Ravage',
    'Pounce',
    'Shifting Power',
    'Faerie Fire',
    'Faerie Fire (Feral)',
    'Cat Form',
    'Innervate',
    'Cower',
    'Barkskin',
    'Hurricane',
  ],
  gcdSec: 1,
  cooldowns: ['Innervate', ...MELEE_RACIALS, 'Restore Energy', 'Restore Mana', ...MELEE_TRINKETS],
  castLabels: { 'Restore Energy': 'Thistle Tea', 'Restore Mana': 'Mana Potion' },
  // Not Cat Form: a form taken before the pull is in neither the buff table nor combatant info in WoW Forever logs,
  // so its uptime would read 0% for most players.
  uptimes: [],
  chanceProcs: FERAL_PROCS,
  debuffUptimes: ['Rip', 'Rake', 'Faerie Fire'],
  expectedAbilities: [],
  // Hit rating from the gear, 10 per 1%, against the 8% cap at 300 skill: a cat's skill comes from its level, not the
  // weapon, so weapon skill on the gear or a racial doesn't count. Nature's Reach (Balance) adds 2% per rank.
  hit: { stat: 'gear', perPct: 10, capPct: 8, talents: [{ name: "Nature's Reach", pctPerPoint: 2 }] },
  // The sim's presets, only when the log has no talent tree.
  talentPresets: [
    { name: 'Cat', talents: '050021-53200032123012125001-055' },
    { name: 'Hybrid', talents: '050012-50230302123110125011-055' },
  ],

  sim: {
    specField: 'feralCatDruid',
    // As the sim's presets: Rend and Tear and the rotation treat the boss as bleeding (it nearly always is in a raid).
    specOptions: () => ({ options: { classOptions: {}, assumeBleedActive: true } }),
    aplFile: 'druid-feral.apl.json',
    // The rotation keeps Faerie Fire up only if the player did (another druid or a priest may have had it).
    // Innervate only if they put it on themselves; their own is then left out of the raid buffs.
    onlyIfCast: [
      { spellId: FAERIE_FIRE, name: 'Faerie Fire' },
      { spellId: INNERVATE, name: 'Innervate', onSelf: true },
    ],
    selfProvided: ['Faerie Fire', 'Innervate'],
    notes: [
      'Talents come from the log; the rotation is WoWSims Forever’s adaptive cat APL: Shred (or Claw), Rake, Rip, Ferocious Bite with Predatory Discipline, and Shifting Power for energy, opening from Prowl.',
      'Faerie Fire is kept up only if you cast it in the log. Thistle Tea and mana potions are used when the rotation runs low, and Innervate if you cast it on yourself.',
    ],
    knockOn: 'combo points, Clearcasting and energy',
    distanceFromTarget: 5,
    defaultRace: { horde: 'RaceTauren', alliance: 'RaceNightElf' },
  },
};
