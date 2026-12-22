// WoW Forever's mages: Arcane, Fire and Frost share one class and one sim spec (mage, whose only option is the armor).
// Forever adds Arcane Wrath (a cast that procs Missile Barrage), Missile Barrage's fast Arcane Missiles, Heating Up
// (three stacks make the next Pyroblast fast), Frostfire Bolt, Fingers of Frost, Ice Lance and Frigid Power (Ice
// Barrier's buff). WoWSims Forever has five mage rotations (ui/specs/mage/dps/apls): Arcane, Arcane with a Fire fill
// (Pyroblast on Heating Up), deep Fire, Frostfire Bolt and Frost. The sim's UI only defaults to Arcane; this picks one
// from the talents and what the player cast.
// Forever logs Arcane Missiles as one cast per missile and none for the channel (spec.tickedChannels folds them).
import type { PlayerFightRaw } from '../analysis/collect.ts';
import { talentRank } from '../data/talents.ts';
import type { SpecConfig } from './types.ts';

const ARCANE_POWER = 12042;
const COMBUSTION = 11129;

/** Offensive racials a mage can have: Troll, Orc, Gnome (Eureka!) and Night Elf (Elune's Light). */
const RACIALS = ['Berserking', 'Blood Fury', 'Eureka!', "Elune's Light"];
/** On-use caster trinkets, by the name of the spell they cast. */
const TRINKETS = ['Eye of the Beast', 'Ephemeral Power', 'Mind Quickening', 'Unstable Power', 'Essence of Sapphiron', 'Chromatic Infusion'];

/** Points per talent tree (Arcane, Fire, Frost), from the dash-separated talent string. */
const treePoints = (talents: string) => [0, 1, 2].map((i) => [...(talents.split('-')[i] ?? '')].reduce((s, d) => s + Number(d), 0));

/**
 * The WoWSims mage rotation for a player, by their deepest tree. Frost gets the Frost rotation even when they cast
 * Frostfire Bolt: the sim's Frostfire rotation is a Fire one (Scorch, Fire Blast, Pyroblast) with no Ice Barrier, so
 * a Frost mage there lost Frigid Power and simmed a third under the Frost rotation (Apmbillion on Khalith, 413 vs
 * 537). Frostfire Bolt from a Fire or Arcane build gets the Frostfire rotation.
 */
export function mageAplFile(raw: Pick<PlayerFightRaw, 'fight'>): string {
  const cast = (name: string) => raw.fight.casts.some((c) => c.name === name);
  const [arcane, fire, frost] = treePoints(raw.fight.talents);
  if (frost > arcane && frost > fire) return 'mage-frost.apl.json';
  if (cast('Frostfire Bolt')) return 'mage-ffb.apl.json';
  if (fire > arcane) return 'mage-fire.apl.json';
  return talentRank('Mage', raw.fight.talents, 'Heating Up') > 0 || cast('Pyroblast') ? 'mage-arcane-fire.apl.json' : 'mage-arcane.apl.json';
}

/** The armor the player kept up (Mage Armor, or Ice Armor as the sim's "Frost Armor"); none if the log shows none. */
export function mageArmor(buffs: { name: string; uptimePct: number }[]): string {
  const up = (name: string) => buffs.some((b) => b.name === name && b.uptimePct > 0);
  if (up('Mage Armor')) return 'MageArmorMageArmor';
  if (up('Ice Armor') || up('Frost Armor')) return 'MageArmorFrostArmor';
  return 'MageArmorNone';
}

const SPELLS = ['Arcane Blast', 'Arcane Missiles', 'Arcane Wrath', 'Pyroblast', 'Fireball', 'Scorch', 'Fire Blast', 'Frostfire Bolt', 'Frostbolt', 'Ice Lance', 'Cone of Cold'];
const tracked = (main: string[]) => [
  ...main.map((name) => ({ name, higherIsBetter: true })),
  ...SPELLS.filter((s) => !main.includes(s)).map((name) => ({ name, higherIsBetter: null })),
  { name: 'Evocation', higherIsBetter: null },
];

const mageBase = {
  className: 'Mage',
  caster: true,
  activityLabel: 'Time casting',
  gapThresholdSec: 1,
  efficiency: [],
  // Instants on the GCD, and cast-time spells made instant (Presence of Mind) that then log only a cast.
  gcdAbilities: [
    'Fire Blast',
    'Arcane Explosion',
    'Ice Lance',
    'Cone of Cold',
    'Frost Nova',
    'Counterspell',
    'Blink',
    'Ice Barrier',
    'Ice Block',
    'Remove Lesser Curse',
    'Read Leyline',
    'Arcane Blast',
    'Arcane Wrath',
    'Pyroblast',
    'Fireball',
    'Frostbolt',
    'Frostfire Bolt',
    'Scorch',
  ],
  // Blizzard logs one cast for the whole channel, like Evocation.
  channels: { Evocation: 8, Blizzard: 8 },
  tickedChannels: { 'Arcane Missiles': 5 },
  gcdSec: 1.5,
  castLabels: { 'Restore Mana': 'Mana Potion', 'Replenish Mana': 'Mana Gem' },
  expectedAbilities: [],
  // Spell hit rating from the gear, 10 per 1%, against 17% (a level 63 boss's spell miss; Forever has no 1% floor).
  // Precision (Frost) adds 2% per rank to all spells.
  hit: { stat: 'gear', perPct: 10, capPct: 17, talents: [{ name: 'Precision', pctPerPoint: 2 }] },
  // The sim's presets (ui/specs/mage/dps/presets.ts), only when the log has no talent tree.
  talentPresets: [
    { name: 'Arcane', talents: '050205223101311531-5500003-003' },
    { name: 'Arcane Fire', talents: '050205203100311531-525000012001-003' },
    { name: 'FFB', talents: '-5550000123011303-2035010311013002' },
    { name: 'Fire', talents: '0502052001001-55500001230133031-003' },
    { name: 'Frost Incin', talents: '203205-3-053500031121331251' },
    { name: 'Frost Med', talents: '2032250100003--053500001121331251' },
  ],
} satisfies Partial<SpecConfig>;

const mageSim = {
  specField: 'mage',
  specOptions: (raw: PlayerFightRaw) => ({ options: { classOptions: { defaultMageArmor: mageArmor(raw.fight.buffs) } } }),
  aplFile: mageAplFile,
  // Improved Scorch's Fire Vulnerability comes from the Fire rotations' Scorches, Winter's Chill from Frost's talents.
  selfProvided: ['Fire Vulnerability', "Winter's Chill"],
  timedCooldowns: [
    { spellId: ARCANE_POWER, name: 'Arcane Power' },
    { spellId: COMBUSTION, name: 'Combustion' },
  ],
  notes: [
    'Talents come from the log; the rotation is one of WoWSims Forever’s five mage APLs, picked from them: Arcane (Arcane Wrath, Missile Barrage, Arcane Blast), Arcane with a Fire fill (Pyroblast on Heating Up), Fire (Scorch to five stacks, Fire Blast, Fireball), Frost (deepest in Frost, Frostfire Bolt or not), or Frostfire Bolt if you cast it from a Fire or Arcane build.',
    'Your armor comes from the log. Arcane Power and Combustion are used when you first used them, or never if you didn’t; Evocation (with Read Leyline for Skyborne) when mana runs low.',
  ],
  distanceFromTarget: 20,
  defaultRace: { horde: 'RaceTroll', alliance: 'RaceGnome' },
} satisfies Partial<SpecConfig['sim']>;

export const mageArcane: SpecConfig = {
  ...mageBase,
  key: 'mage-arcane',
  specName: 'Arcane',
  wcl: { classId: 4, specId: 1, actorType: 'Mage' },
  trackedCasts: tracked(['Arcane Blast', 'Arcane Wrath']),
  cooldowns: ['Arcane Power', 'Presence of Mind', ...RACIALS, 'Restore Mana', 'Replenish Mana', 'Evocation', ...TRINKETS],
  uptimes: ['Arcane Power'],
  sim: { ...mageSim, knockOn: 'Missile Barrage, Clearcasting and mana' },
};

export const mageFire: SpecConfig = {
  ...mageBase,
  key: 'mage-fire',
  specName: 'Fire',
  wcl: { classId: 4, specId: 2, actorType: 'Mage' },
  trackedCasts: tracked(['Pyroblast', 'Fire Blast']),
  cooldowns: ['Combustion', 'Presence of Mind', 'Arcane Power', ...RACIALS, 'Restore Mana', 'Replenish Mana', 'Evocation', ...TRINKETS],
  uptimes: ['Combustion', 'Arcane Power'],
  debuffUptimes: ['Fire Vulnerability'],
  sim: { ...mageSim, knockOn: 'Heating Up, Ignite and Clearcasting' },
};

export const mageFrost: SpecConfig = {
  ...mageBase,
  key: 'mage-frost',
  specName: 'Frost',
  wcl: { classId: 4, specId: 3, actorType: 'Mage' },
  trackedCasts: tracked(['Frostbolt']),
  cooldowns: ['Cold Snap', 'Presence of Mind', 'Arcane Power', ...RACIALS, 'Restore Mana', 'Replenish Mana', 'Evocation', ...TRINKETS],
  uptimes: ['Frigid Power'],
  debuffUptimes: ["Winter's Chill"],
  sim: { ...mageSim, knockOn: 'Fingers of Frost, Winter’s Chill and Clearcasting' },
};
