// Which elixirs each spec should have at the pull (server/analysis/elixirs.ts), and what consumesAt makes of a pull.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { missingElixirs } from '../server/analysis/elixirs.ts';
import { consumesAt, othersUsed, potionsUsed } from '../server/analysis/raidAudit.ts';
import { detectConsumes } from '../server/data/consumes.ts';
import { consumablesSpec, type SimPlayerSetup } from '../server/sim/request.ts';

const MONGOOSE = 13452;
const OWL = 250337;
const GRIZZLY = 250351;
const STRENGTH = 9206;
const AGILITY = 9187;
const FIREWATER = 12820;
const ARCANE = 13454;
const SHADOW = 9264;
const FIRE = 6373;
const NATURE = 250343;
const FROST = 17708;
const PHALANX = 250329;
const JUJU_POWER = 12451;
const CRIT = 'crit elixir (Mongoose, Owl or similar)';
const AGI = 'Agility elixir (Mongoose)';
const STR = 'Strength elixir or Juju Power';

test('a full set per spec leaves nothing missing', () => {
  const full: [string, number[]][] = [
    ['Warrior-Fury', [MONGOOSE, STRENGTH, FIREWATER]],
    ['Rogue-Combat', [GRIZZLY, AGILITY, FIREWATER]],
    ['Warrior-Protection', [MONGOOSE, STRENGTH, FIREWATER, PHALANX]],
    ['Paladin-Retribution', [MONGOOSE, STRENGTH, FIREWATER, ARCANE]],
    ['Shaman-Enhancement', [GRIZZLY, AGILITY, FIREWATER, ARCANE, NATURE]],
    // Not every hunter weaves melee attacks: no Strength asked for.
    ['Hunter-Marksmanship', [MONGOOSE]],
    ['Mage-Fire', [OWL, ARCANE]],
    ['Mage-Frost', [OWL, ARCANE, FROST]],
    ['Priest-Shadow', [OWL, ARCANE, SHADOW]],
    ['Warlock-Destruction', [OWL, ARCANE, FIRE]],
    ['Priest-Holy', [MONGOOSE]],
  ];
  for (const [icon, had] of full) assert.deepEqual(missingElixirs(icon, had), [], icon);
});

test('names what is missing, and asks a class without its spec only for what all need', () => {
  assert.deepEqual(missingElixirs('Druid-Guardian', [STRENGTH]), [AGI, 'Winterfall Firewater', 'health elixir (Phalanx or Fortitude)']);
  assert.deepEqual(missingElixirs('Priest-Shadow', [MONGOOSE, FIRE]), ['Greater Arcane Elixir', 'Elixir of Shadow Power']);
  assert.deepEqual(missingElixirs('Druid', []), [CRIT]);
  assert.deepEqual(missingElixirs('Rogue', [MONGOOSE]), [STR, 'Winterfall Firewater']);
});

test('Strength and Agility are two buffs, each asked for by itself', () => {
  const missing = (...had: number[]) => missingElixirs('Warrior-Fury', [FIREWATER, ...had]);
  assert.deepEqual(missing(), [AGI, STR]);
  assert.deepEqual([missing(MONGOOSE), missing(STRENGTH), missing(OWL, STRENGTH)], [[STR], [AGI], [AGI]]);
  assert.deepEqual(missing(MONGOOSE, JUJU_POWER), []);
  // The Grizzly is the Strength one, and shuts out the Mongoose: Agility from its own elixir then.
  assert.deepEqual([missing(GRIZZLY), missing(GRIZZLY, AGILITY), missing(AGILITY, STRENGTH)], [[AGI], [], [AGI]]);
  // Hunters need the Agility only.
  assert.deepEqual(missingElixirs('Hunter-Survival', []), [AGI]);
  // Juju Power (16323) counts from the pull's buffs, and is shown with the elixirs.
  const pull = consumesAt({ sourceID: 1, gear: [], auras: [17538, 16323, 17038].map((ability) => ({ ability, name: '' })) } as never, 'Rogue-Combat')!;
  assert.deepEqual([pull.noElixirs, pull.used.map((u) => [u.name, u.category])], [[], [['Elixir of the Mongoose', 'Elixir'], ['Juju Power', 'Elixir'], ['Winterfall Firewater', 'Elixir']]]);
});

test('elixirs do not stand in for a flask, nor a flask for elixirs', () => {
  const at = (...auras: number[]) => consumesAt({ sourceID: 1, gear: [], auras: auras.map((ability) => ({ ability, name: '' })) } as never, 'Rogue-Combat')!;
  const elixirs = at(17538, 11405, 17038);
  assert.deepEqual([elixirs.flask, elixirs.noElixirs], [false, []]);
  const flask = at(17626);
  assert.deepEqual([flask.flask, flask.noElixirs.length], [true, 3]);
});

test('a hunter with a flask for casters has the wrong one', () => {
  const at = (icon: string, aura: number) => consumesAt({ sourceID: 1, gear: [], auras: [{ ability: aura, name: '' }] } as never, icon)!;
  const [WISDOM, POWER, TITANS, AGGRESSION] = [17627, 17628, 17626, 1293741];
  const hunter = at('Hunter-Marksmanship', WISDOM);
  assert.deepEqual([hunter.flask, hunter.wrongFlask], [true, { had: 'Flask of Distilled Wisdom', right: 'Flask of Natural Aggression' }]);
  assert.equal(at('Hunter', POWER).wrongFlask?.had, 'Flask of Supreme Power');
  for (const [icon, aura] of [['Hunter-Survival', AGGRESSION], ['Hunter-Survival', TITANS], ['Priest-Holy', WISDOM], ['Paladin-Retribution', POWER]] as const) assert.equal(at(icon, aura).wrongFlask, undefined, icon);
});

test('every healer is asked for a weapon oil, melee are not', () => {
  const weapon = (icon: string, temporaryEnchant?: number) => {
    const gear = Array.from({ length: 17 }, (_, i) => (i === 15 ? { id: 1, temporaryEnchant } : { id: 0 }));
    return consumesAt({ sourceID: 1, gear, auras: [] } as never, icon)!.weapon;
  };
  // 2625: Lesser Mana Oil.
  for (const icon of ['Priest-Holy', 'Priest-Discipline', 'Paladin-Holy', 'Druid-Restoration', 'Shaman-Restoration']) assert.deepEqual([weapon(icon), weapon(icon, 2625)], [false, true], icon);
  assert.equal(weapon('Shaman-Enhancement'), undefined);
});

test("a mage's scroll on the staff goes to the sim as a weapon imbue", () => {
  for (const [enchant, name, id] of [[8708, 'Scroll of Imbue Striking', 277486], [8712, 'Scroll of Imbue Quickening', 277495]] as const) {
    const { list, flags } = detectConsumes({ buffs: [], casts: [], mhTempEnchant: enchant });
    assert.deepEqual(list.map((c) => [c.category, c.name]), [['Weapon (MH)', name]]);
    const spec = consumablesSpec({ consumes: list, flags } as unknown as SimPlayerSetup);
    assert.deepEqual([spec.mhWeaponImbueId, spec.mhImbueId], [id, undefined]);
  }
});

test('potions by what they are for', () => {
  const kind = (guid: number) => potionsUsed([{ timestamp: 0, type: 'cast', sourceID: 1, ability: { guid, name: '' } }], 1)[0].kind;
  // Mighty Rage, Major Frenzy, Major Mana, Dark Rune, Major Healing, Greater Stoneshield.
  const rune = (guid: number) => potionsUsed([{ timestamp: 0, type: 'cast', sourceID: 1, ability: { guid, name: '', abilityIcon: 'inv_misc_rune_04.jpg' } }], 1)[0];
  // The log has one icon for both runes; their items' differ.
  assert.notEqual(rune(27869).icon, rune(16666).icon);
  assert.deepEqual([rune(27869).item, rune(16666).item], [20520, 12662]);
  assert.deepEqual([17528, 1251940, 17531, 27869, 17534, 17540].map(kind), ['power', 'power', 'mana', 'rune', 'defence', 'defence']);
  // Not in the sim's database: Major Discolored Healing, Free Action and Limited Invulnerability.
  assert.deepEqual([1231578, 6615, 3169].map(kind), ['defence', 'defence', 'defence']);
});

test('Thistle Tea, healthstones, mana gems and explosives are used, but no potion', () => {
  const cast = (guid: number, sourceID = 1) => ({ timestamp: 0, type: 'cast', sourceID, ability: { guid, name: '' } });
  const events = [9512, 11732, 10058, 5405, 13241, 23063].map((id) => cast(id));
  assert.deepEqual(othersUsed([...events, cast(9512, 2), cast(17531), cast(27869), cast(133)], 1).map((o) => o.name), ['Thistle Tea', 'Major Healthstone', 'Mana Ruby', 'Mana Agate', 'Goblin Sapper Charge', 'Dense Dynamite']);
  assert.deepEqual(potionsUsed(events, 1), []);
});
