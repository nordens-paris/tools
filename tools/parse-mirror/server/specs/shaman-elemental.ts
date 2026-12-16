// WoW Forever's Elemental shaman: Lightning Bolt, Chain Lightning, Flame Shock, Fire Nova (a spell in Forever) and
// Lightning Mastery (16166, Forever's Elemental Mastery; logs name it "Master of the Elements" or "Lightning Mastery",
// spellName gives the sim's name). WoWSims Forever's one rotation is in the spec's defaults
// (ui/specs/shaman/elemental/defaults.siml, a whole saved player), extracted from player.rotation. It drops its own
// Strength of Earth, Windfury, Mana Spring and Searing totems, and Mana Tide below half mana with the talent.
import type { PlayerFightRaw } from '../analysis/collect.ts';
import type { ShamanImbue } from '../data/consumes.ts';
import type { SpecConfig } from './types.ts';

const LIGHTNING_MASTERY = 16166;
/** Offensive and mana racials a shaman can have: Orc, Troll and High Order Skyborne (Read Leyline). */
const RACIALS = ['Blood Fury', 'Berserking', 'Read Leyline'];
const TRINKETS = ['Eye of the Beast', 'Analyzing Weaknesses', 'Ephemeral Power', 'Mind Quickening', 'Unstable Power', 'Essence of Sapphiron', 'Chromatic Infusion'];

/** A weapon imbue whose procs show in the log's damage; none (a caster's oil) when nothing does. */
export function elementalImbue(raw: Pick<PlayerFightRaw, 'outcomes'>): ShamanImbue | undefined {
  const names = raw.outcomes.map((o) => o.name);
  if (names.some((n) => /^Flametongue (Attack|Weapon)/.test(n))) return 'FlametongueWeapon';
  if (names.some((n) => /^Frostbrand (Attack|Weapon)/.test(n))) return 'FrostbrandWeapon';
  if (names.some((n) => /^Windfury Weapon/.test(n))) return 'WindfuryWeapon';
  return undefined;
}

export const shamanElemental: SpecConfig = {
  key: 'shaman-elemental',
  className: 'Shaman',
  specName: 'Elemental',
  wcl: { classId: 9, specId: 1, actorType: 'Shaman' },
  caster: true,
  activityLabel: 'Time casting',
  gapThresholdSec: 1,

  trackedCasts: [
    { name: 'Lightning Bolt', higherIsBetter: true },
    { name: 'Chain Lightning', higherIsBetter: true },
    { name: 'Flame Shock', higherIsBetter: null },
    { name: 'Earth Shock', higherIsBetter: null },
    { name: 'Frost Shock', higherIsBetter: null },
    { name: 'Fire Nova', higherIsBetter: null },
    { name: 'Searing Totem', higherIsBetter: null },
    { name: 'Magma Totem', higherIsBetter: null },
  ],
  efficiency: [],
  // Instants on the GCD, and Lightning Bolt and Chain Lightning made instant by Lightning Mastery, which then log only
  // a cast.
  gcdAbilities: [
    'Flame Shock',
    'Earth Shock',
    'Frost Shock',
    'Fire Nova',
    'Searing Totem',
    'Magma Totem',
    'Strength of Earth Totem',
    'Windfury Totem',
    'Grace of Air Totem',
    'Mana Spring Totem',
    'Mana Tide Totem',
    'Tremor Totem',
    'Totemic Call',
    'Water Shield',
    'Lightning Shield',
    'Lightning Bolt',
    'Chain Lightning',
  ],
  gcdSec: 1.5,
  cooldowns: ['Lightning Mastery', ...RACIALS, 'Mana Tide Totem', 'Restore Mana', ...TRINKETS],
  castLabels: { 'Restore Mana': 'Mana Potion' },
  uptimes: ['Clearcasting', 'Water Shield'],
  debuffUptimes: ['Flame Shock'],
  expectedAbilities: [],
  // Spell hit rating from the gear, 10 per 1%, against 17% (a level 63 boss's spell miss; Forever has no 1% floor).
  // Tidal Focus (Restoration) adds 1% per rank.
  hit: { stat: 'gear', perPct: 10, capPct: 17, talents: [{ name: 'Tidal Focus', pctPerPoint: 1 }] },
  // The sim's builds (presets.ts), only when the log has no talent tree.
  talentPresets: [
    { name: 'Mana Tide', talents: '3500331023101351-04-053150001001' },
    { name: 'Shamanistic Focus', talents: '4500331023101351-05500001-053' },
  ],

  sim: {
    specField: 'elementalShaman',
    specOptions: (raw: PlayerFightRaw) => {
      const imbueMh = elementalImbue(raw);
      return { options: { classOptions: imbueMh ? { imbueMh } : {} } };
    },
    aplFile: 'shaman-elemental.apl.json',
    // The rotation drops these totems itself; another shaman's would stack with them. Its Mana Tide, cast when the
    // player cast theirs, is left out of the raid buffs then.
    excludeBuffs: ['Windfury Totem', 'Strength of Earth', 'Mana Spring'],
    selfProvidedIfCast: { 'Mana Tide': 'Mana Tide Totem' },
    timedCooldowns: [{ spellId: LIGHTNING_MASTERY, name: 'Lightning Mastery' }],
    notes: [
      'Talents come from the log; the rotation is WoWSims Forever’s Elemental APL: Flame Shock kept up, Lightning Mastery when Flame Shock is up, Chain Lightning on cooldown outside Lightning Mastery, Lightning Bolt otherwise, and Searing Totem kept down.',
      'The sim drops its own Strength of Earth, Windfury and Mana Spring totems, so another shaman’s don’t count on top, and Mana Tide below half mana when you have it. Lightning Mastery is used when you first used it.',
    ],
    knockOn: 'Clearcasting and mana',
    distanceFromTarget: 20,
    defaultRace: { horde: 'RaceOrc', alliance: 'RaceDwarf' },
  },
};
