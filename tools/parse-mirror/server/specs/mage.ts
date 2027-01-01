// WoW Forever's mages: Arcane, Fire and Frost share one class and one sim spec (mage, whose only option is the armor).
// Forever adds Arcane Wrath (a cast that procs Missile Barrage), Missile Barrage's fast Arcane Missiles, Heating Up
// (three stacks make the next Pyroblast fast), Frostfire Bolt, Fingers of Frost, Ice Lance and Frigid Power (Ice
// Barrier's buff). WoWSims Forever has five mage rotations (ui/specs/mage/dps/apls): Arcane, Arcane with a Fire fill
// (Pyroblast on Heating Up), deep Fire, Frostfire Bolt and Frost. The sim's UI only defaults to Arcane; this picks one
// from the talents and what the player cast.
// Forever logs Arcane Missiles as one cast per missile and none for the channel (spec.tickedChannels folds them).
import type { PlayerFightRaw } from '../analysis/collect.ts';
import { talentRank } from '../data/talents.ts';
import { CASTER_TRINKETS } from './trinkets.ts';
import { ARCANE_MISSILES_ON_BARRAGE, FROST_PROCS, MAGE_PROCS } from './chanceProcs.ts';
import { castOften, type AplFight, type AplListItem, type AplRotation, type PlayerUse, type SpecConfig } from './types.ts';

const ARCANE_POWER = 12042;
const COMBUSTION = 11129;

/** Offensive racials a mage can have: Troll, Orc, Gnome (Eureka!) and Night Elf (Elune's Light). */
const RACIALS = ['Berserking', 'Blood Fury', 'Eureka!', "Elune's Light"];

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

const FLAMESTRIKE = 10216;
const BLAST_WAVE = 13021;
const ARCANE_EXPLOSION = 10202;
const SCORCH = 10207;
/** Fireball's ranks in the sim, from rank 1 to the book's rank 12. */
const FIREBALL_RANKS = [133, 143, 145, 3140, 8400, 8401, 8402, 10148, 10149, 10150, 10151, 25306];
const FIREBALL = 10151;
const MISSILE_BARRAGE = 400589;
/** An Arcane mage's mana for the next wave, and how long before it they start to save: 30% comes back in about 45 s. */
const WAVE_MANA = '30%';
const WAVE_SOON = '60s';
const spell = (spellId: number) => ({ spellId: { spellId } });
const not = (val: unknown) => ({ not: { val } });
const boss = { sourceUnit: { type: 'CurrentTarget' } };
/** Walk up to 5 yards from the target, as the Destruction warlock's rotation does for Hellfire. */
const stepIn = {
  action: {
    condition: { and: { vals: [{ cmp: { op: 'OpGt', lhs: { unitDistance: boss }, rhs: { const: { val: '5' } } } }, not({ unitIsMoving: boss })] } },
    move: { rangeFromTarget: { const: { val: '5' } }, recheckWhileMoving: true },
  },
};

/**
 * Fire and Arcane mages on adds, from the log. WoWSims' rotations for them have no AoE. Fire: while the top ten on Bandalar did over a third
 * of their damage to the Treants, so their sims came out at 72% of them. While three or more targets are up, the sim
 * now casts the AoE spells the player cast, in the order most of the top ten did: one Flamestrike, Blast Wave,
 * then Arcane Explosion until the adds are dead. Flamestrike waits for Blast Wave to be ready too, which gives one a
 * wave; without Blast Wave, or for a mage who cast it clearly more often than Blast Wave (up to 24 to 4 on the Council of
 * Thorns, where the waves never stop), a new one goes down when the last has burned out. The last two only reach a few yards, so
 * the sim steps in for them first, as the mages do. Arcane: only Arcane Explosion, which the top ten on Bandalar cast all
 * the time three or more targets were up and never otherwise, for half their damage. They cast one Flamestrike a wave at
 * most, and without Blast Wave to space them out the sim would cast four times as many. When the next wave is near, they go
 * into it with mana left; the sim had spent it all on the boss and cast a fifth fewer Arcane Explosions on Onyxia's whelps.
 */
export function mageAoe(apl: AplRotation, player: PlayerUse, aplFile: string, fight: AplFight = {}) {
  if (aplFile === 'mage-frost.apl.json') return;
  const cast = (name: string) => castOften(player, name);
  const arcane = aplFile.startsWith('mage-arcane');
  // The Arcane-Fire rotation ends on Scorch. Top mages hardly cast it, and it kept the sim's mana so low that it rarely had
  // enough for Arcane Blast, Fire Blast or Pyroblast. Without it the sim waits for those, or casts Fireball if they did, at
  // their rank: most who do cast rank 1. It's cheap and quick, and gives Missile Barrage and Heating Up as often as the top
  // rank. In the sim it beat waiting by 2% on a two-minute kill and 5% on three minutes; the top rank gained under 1%.
  if (aplFile === 'mage-arcane-fire.apl.json' && !cast('Scorch')) {
    const rank = player.ranks?.Fireball;
    const at = apl.priorityList.findIndex((i) => i.action.castSpell?.spellId.spellId === SCORCH);
    if (at >= 0) apl.priorityList.splice(at, 1, ...(cast('Fireball') ? [{ action: { castSpell: spell(rank && FIREBALL_RANKS.includes(rank) ? rank : FIREBALL) } }] : []));
  }
  const blastWave = !arcane && cast('Blast Wave');
  const rate = (name: string) => player.perMinute?.[name] ?? 0;
  const oncePerWave = blastWave && rate('Flamestrike') <= 1.5 * rate('Blast Wave');
  const actions: AplListItem[] = [
    // Scrolls and bombs hit everything nearby too, so they're for the waves. Arcane gets them below, after Evocation.
    ...(arcane ? [] : [{ action: { autocastOtherCooldowns: {} } }]),
    ...(!arcane && cast('Flamestrike')
      ? [{ action: { condition: { and: { vals: [...(oncePerWave ? [{ spellIsReady: spell(BLAST_WAVE) }] : []), not({ dotIsActive: spell(FLAMESTRIKE) }), not({ spellIsCasting: spell(FLAMESTRIKE) })] } }, castSpell: spell(FLAMESTRIKE) } }]
      : []),
    ...(blastWave || cast('Arcane Explosion') ? [stepIn] : []),
    ...(blastWave ? [{ action: { castSpell: spell(BLAST_WAVE) } }] : []),
    ...(cast('Arcane Explosion') ? [{ action: { castSpell: spell(ARCANE_EXPLOSION) } }] : []),
  ];
  if (!actions.some((a) => a.action.castSpell)) return;
  (apl.groups ??= []).push({ name: 'AOE', actions });
  // After Evocation, which comes first when mana runs out. Arcane's Fire fill has Pyroblast and Fire Blast above that, so
  // for Arcane it goes to the top, with Evocation and the cooldowns in it.
  const evocation = apl.priorityList.findIndex((i) => JSON.stringify(i.action.groupReference ?? '').includes('Evocation'));
  if (arcane) actions.unshift(...(evocation >= 0 ? [structuredClone(apl.priorityList[evocation])] : []), { action: { autocastOtherCooldowns: {} } });
  apl.priorityList.splice(arcane ? 0 : evocation + 1, 0, {
    action: { condition: { cmp: { op: 'OpGe', lhs: { numberTargets: {} }, rhs: { const: { val: '3' } } } }, groupReference: { groupName: 'AOE' } },
  });
  if (!arcane || fight.waveTarget === undefined || !cast('Arcane Explosion')) return;
  const below = (lhs: unknown, val: string) => ({ cmp: { op: 'OpLt', lhs, rhs: { const: { val } } } });
  const nextWave = { timeUntilTargetActive: { targetUnit: { type: 'Target', index: fight.waveTarget } } };
  // Missile Barrage's Arcane Missiles are free, so those still go out.
  const saves = { and: { vals: [below({ currentManaPercent: {} }, WAVE_MANA), below(nextWave, WAVE_SOON), not({ auraIsActive: { auraId: spell(MISSILE_BARRAGE).spellId } })] } };
  apl.priorityList.splice(1, 0, { action: { condition: saves, wait: { duration: { const: { val: '500ms' } } } } });
}

const SPELLS = ['Arcane Blast', 'Arcane Missiles', 'Arcane Wrath', 'Pyroblast', 'Fireball', 'Scorch', 'Fire Blast', 'Frostfire Bolt', 'Frostbolt', 'Ice Lance', 'Cone of Cold'];
const tracked = (main: string[]) => [
  ...main.map((name) => ({ name, higherIsBetter: true })),
  ...SPELLS.filter((s) => !main.includes(s)).map((name) => ({ name, higherIsBetter: null })),
  { name: 'Evocation', higherIsBetter: null },
];

/** Fire's Pyroblast waits for three stacks of Heating Up: in the logs of the top ten on Gharalis (December 2026) nearly every one had them. */
const HEATING_UP = { spell: 'Pyroblast', name: 'Heating Up', aura: 400625, fedBy: ['Fire Blast', 'Scorch', 'Fireball', 'Frostfire Bolt'], instead: ['Scorch', 'Fireball', 'Frostfire Bolt'], crits: { stacks: 3, sure: 'Fire Blast' } };

const mageBase = {
  className: 'Mage',
  procSpells: [HEATING_UP, ARCANE_MISSILES_ON_BARRAGE],
  chanceProcs: MAGE_PROCS,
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
    'Fire Ward',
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
    'Arcane with a Fire fill casts Fireball while it waits for mana only if you did, at the rank you cast most: rank 1 is cheap and gives Missile Barrage and Heating Up as often as the top rank.',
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
  cooldowns: ['Arcane Power', 'Presence of Mind', ...RACIALS, 'Restore Mana', 'Replenish Mana', 'Evocation', ...CASTER_TRINKETS],
  uptimes: ['Arcane Power'],
  sim: {
    ...mageSim,
    aplRewrite: mageAoe,
    notes: [...mageSim.notes, 'WoWSims’ Arcane rotations have no AoE. While three or more targets are up, your sim casts Arcane Explosion, if you did.'],
    knockOn: 'Missile Barrage, Clearcasting and mana',
  },
};

export const mageFire: SpecConfig = {
  ...mageBase,
  key: 'mage-fire',
  specName: 'Fire',
  wcl: { classId: 4, specId: 2, actorType: 'Mage' },
  trackedCasts: tracked(['Pyroblast', 'Fire Blast']),
  cooldowns: ['Combustion', 'Presence of Mind', 'Arcane Power', ...RACIALS, 'Restore Mana', 'Replenish Mana', 'Evocation', ...CASTER_TRINKETS],
  // No Combustion: it stays up until its crits have come, so a long uptime is bad luck. When it was used is in the cooldowns.
  uptimes: ['Arcane Power'],
  debuffUptimes: ['Fire Vulnerability'],
  sim: {
    ...mageSim,
    aplRewrite: mageAoe,
    notes: [...mageSim.notes, 'WoWSims’ Fire rotation has no AoE. While three or more targets are up, your sim uses the AoE spells you cast: Flamestrike, Blast Wave, then Arcane Explosion.'],
    knockOn: 'Heating Up, Ignite and Clearcasting',
  },
};

export const mageFrost: SpecConfig = {
  ...mageBase,
  key: 'mage-frost',
  specName: 'Frost',
  wcl: { classId: 4, specId: 3, actorType: 'Mage' },
  trackedCasts: tracked(['Frostbolt']),
  cooldowns: ['Cold Snap', 'Presence of Mind', 'Arcane Power', ...RACIALS, 'Restore Mana', 'Replenish Mana', 'Evocation', ...CASTER_TRINKETS],
  uptimes: ['Frigid Power'],
  debuffUptimes: ["Winter's Chill"],
  chanceProcs: FROST_PROCS,
  sim: { ...mageSim, knockOn: 'Fingers of Frost, Winter’s Chill and Clearcasting' },
};
