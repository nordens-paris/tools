// WoW Forever's Enhancement shaman: one two-handed or one-handed weapon (shamans don't dual wield here), Stormstrike,
// Earth and Flame Shock, Maelstrom Weapon's instant Lightning Bolts, Fire Nova (a spell in Forever, not a totem) and
// Rage of the Farseer. WoWSims Forever's rotation lives in the spec's saved defaults
// (ui/specs/shaman/enhancement/defaults.siml, player.rotation, since 1.0.34), extracted to shaman-enhancement.apl.json.
// It drops its own Windfury, Strength of Earth, Mana Spring and Magma totems and keeps Water Shield up.
import type { ShamanImbue } from '../data/consumes.ts';
import { MELEE_RACIALS } from './melee.ts';
import { MELEE_TRINKETS } from './trinkets.ts';
import { ENHANCEMENT_PROCS, LIGHTNING_BOLT_ON_MAELSTROM } from './chanceProcs.ts';
import type { SpecConfig } from './types.ts';

const RAGE_OF_THE_FARSEER = 425336;

// The weapon's imbue from its damage in the log (Forever's combatant info has only the stone or oil, which sits beside
// the imbue): Windfury Weapon's extra attacks are "Windfury Weapon" (439440), Flametongue's and Frostbrand's procs
// "... Attack". Rockbiter does no damage of its own, so a log without any of them is taken as Windfury Weapon too.
const IMBUE_DAMAGE: [RegExp, ShamanImbue][] = [
  [/^Flametongue (Attack|Weapon)/, 'FlametongueWeapon'],
  [/^Frostbrand (Attack|Weapon)/, 'FrostbrandWeapon'],
  [/^Windfury Weapon/, 'WindfuryWeapon'],
];
export const imbueFromDamage = (names: string[]): ShamanImbue =>
  IMBUE_DAMAGE.find(([re]) => names.some((n) => re.test(n)))?.[1] ?? 'WindfuryWeapon';

export const shamanEnhancement: SpecConfig = {
  key: 'shaman-enhancement',
  className: 'Shaman',
  specName: 'Enhancement',
  wcl: { classId: 9, specId: 2, actorType: 'Shaman' },
  caster: false,
  activityLabel: 'GCD usage',
  gapThresholdSec: 3,

  trackedCasts: [
    { name: 'Stormstrike', higherIsBetter: true },
    { name: 'Earth Shock', higherIsBetter: null },
    { name: 'Flame Shock', higherIsBetter: null },
    { name: 'Lightning Bolt', higherIsBetter: null },
    { name: 'Fire Nova', higherIsBetter: null },
    { name: 'Chain Lightning', higherIsBetter: null },
    { name: 'Magma Totem', higherIsBetter: null },
    { name: 'Searing Totem', higherIsBetter: null },
  ],
  efficiency: [],
  // Stormstrike may log a cast per hit as well; 17364 is the cast.
  castIds: { Stormstrike: [17364] },
  chanceProcs: ENHANCEMENT_PROCS,
  procSpells: [LIGHTNING_BOLT_ON_MAELSTROM],
  gcdAbilities: [
    'Stormstrike',
    'Earth Shock',
    'Flame Shock',
    'Frost Shock',
    'Lightning Bolt',
    'Chain Lightning',
    'Fire Nova',
    'Magma Totem',
    'Searing Totem',
    'Windfury Totem',
    'Grace of Air Totem',
    'Strength of Earth Totem',
    'Mana Spring Totem',
    'Lightning Shield',
    'Water Shield',
    'Totemic Call',
  ],
  gcdSec: 1.5,
  cooldowns: ['Rage of the Farseer', ...MELEE_RACIALS, 'Restore Mana', ...MELEE_TRINKETS],
  castLabels: { 'Restore Mana': 'Mana Potion' },
  uptimes: ['Flurry', 'Rage of the Farseer', 'Elemental Devastation', 'Improved Stormstrike', 'Water Shield', 'Lightning Shield'],
  debuffUptimes: ['Flame Shock'],
  expectedAbilities: [],
  // Hit rating from the gear, 10 per 1%; the cap follows the weapon's skill. Tidal Focus (Restoration) adds 1% per rank.
  hit: { stat: 'gear', perPct: 10, capPct: 8, weaponSkill: true, talents: [{ name: 'Tidal Focus', pctPerPoint: 1 }] },
  // The sim's Default build, only when the log has no talent tree.
  talentPresets: [{ name: 'Standard', talents: '053303102-053030310051012251-02' }],

  sim: {
    specField: 'enhancementShaman',
    specOptions: (raw) => ({ options: { classOptions: { imbueMh: imbueFromDamage(raw.outcomes.map((o) => o.name)) } } }),
    aplFile: 'shaman-enhancement.apl.json',
    // The rotation drops these totems itself; another shaman's would stack with them.
    excludeBuffs: ['Windfury Totem', 'Strength of Earth', 'Mana Spring'],
    timedCooldowns: [{ spellId: RAGE_OF_THE_FARSEER, name: 'Rage of the Farseer' }],
    notes: [
      'Talents come from the log; the rotation is WoWSims Forever’s Enhancement APL: Stormstrike, Flame Shock, Earth Shock, Lightning Bolt at five Maelstrom Weapon stacks and Fire Nova.',
      'The sim drops its own Windfury, Strength of Earth, Mana Spring and Magma totems and keeps Water Shield up, so other shamans’ totems of those kinds aren’t added on top.',
      'The weapon imbue comes from your weapon in the log (Windfury Weapon when the log doesn’t show one). Rage of the Farseer is used when you first used it, or never if you didn’t.',
    ],
    knockOn: 'Flurry, Windfury and Maelstrom Weapon',
    distanceFromTarget: 5,
    defaultRace: { horde: 'RaceOrc', alliance: 'RaceDwarf' },
  },
};
