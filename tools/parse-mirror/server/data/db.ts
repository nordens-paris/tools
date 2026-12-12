// Name/icon lookups from the WoWSims database (see scripts/extract-wowsims-data.mjs).
import fs from 'node:fs';
import path from 'node:path';

import { simItemId } from './gear.ts';

const dir = path.resolve('data/wowsims');
const loaded = new Map<string, unknown>();
/** Reads a data file once; later calls share the parsed object, so don't mutate it. */
const load = <T>(file: string): T => {
  if (!loaded.has(file)) loaded.set(file, JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')));
  return loaded.get(file) as T;
};

// Field names: scripts/extract-wowsims-data.mjs. t: ItemType; w: WeaponType (5 held in off-hand); h: HandType
// (1 main hand, 2 one hand, 3 off hand, 4 two hand); l: item level; st: stats; ws: weapon skill bonuses; set: set ID.
export interface ItemInfo {
  n: string;
  i: string;
  q: number;
  t: number;
  w?: number;
  h?: number;
  l?: number;
  st?: Record<string, number>;
  ws?: [number, number][];
  set?: number;
}
const items = load<Record<string, ItemInfo>>('items.json');
const enchants = load<Record<string, { n: string; i: string; st?: Record<string, number> }>>('enchants.json');

/** A WoWSims consumable (see the extract script for the fields). */
export interface Consumable {
  id: number;
  type: number;
  name: string;
  buffs?: number[];
  temp?: number;
  onUse?: 1;
  pc?: number[];
  g?: string;
  /** A food's Well Fed aura and the value it hands over (WoW Forever's "Nutritious Food"). */
  wf?: [number, number];
  prof?: number;
  /** Icon, for the imbues (stones, oils, poisons) the log shows only as a weapon enchant, and potions it shows as "temp". */
  i?: string;
}
export const consumables = load<Consumable[]>('consumables.json');

// Slots worth an enchant for everyone. Rings are enchanter-only; ranged only matters for hunters.
export const ENCHANT_SLOTS = ['Head', 'Shoulder', 'Back', 'Chest', 'Wrist', 'Hands', 'Legs', 'Feet', 'Main Hand', 'Off Hand'];
/** Whether an item in a slot can take an enchant anyone would want (not a held-in-off-hand item). */
export const enchantable = (slot: string, id: number) => ENCHANT_SLOTS.includes(slot) && !(slot === 'Off Hand' && itemInfo(id)?.w === 5);

export { fixedSpellName, spellName } from './spellNames.ts';
export { gearStats, simItemId } from './gear.ts';
export const itemInfo = (id: number) => items[simItemId(id)];
export const enchantInfo = (effectId: number) => enchants[effectId];

// Stat names in the order of the sim's Stat enum, for enchants shown by their stats.
const STAT_NAMES = ['Strength', 'Agility', 'Stamina', 'Intellect', 'Healing Power', 'Spell Damage', 'Arcane Damage', 'Fire Damage', 'Frost Damage', 'Holy Damage', 'Nature Damage', 'Shadow Damage', 'Spell Piercing', 'Spirit', 'Attack Power', 'Ranged Attack Power', 'Feral Attack Power', 'Hit Rating', 'Crit Rating', 'Haste Rating', 'Armor Penetration', 'Expertise Rating', 'Defense Rating', 'Block Rating', 'Block Value', 'Dodge Rating', 'Parry Rating', 'Armor', 'Bonus Armor', 'Health', 'Mana', 'MP5', 'Arcane Resistance', 'Fire Resistance', 'Frost Resistance', 'Nature Resistance', 'Shadow Resistance', 'Physical Damage', 'Armor No Mods', 'HP5'];
// The slots an enchant's name is for ("Enchant Bracer - Strength"). WoW Forever shares one effect between slots, so
// the sim's data can name a neck's +5 Strength after the bracer enchant: a name for another slot shows the stats.
const ENCHANT_NAME_SLOTS: Record<string, string[]> = {
  Bracer: ['Wrist'],
  Cloak: ['Back'],
  Chest: ['Chest'],
  Boots: ['Feet'],
  Gloves: ['Hands'],
  Shield: ['Off Hand'],
  Weapon: ['Main Hand', 'Off Hand'],
  '2H Weapon': ['Main Hand'],
};
/** An enchant's name for an item in `slot`, or its stats ("+5 Strength") when the name is another slot's. */
export function enchantLabel(effectId: number, slot: string): string | undefined {
  const e = enchants[effectId];
  if (!e) return undefined;
  const word = /^Enchant (2H Weapon|\w+) - /.exec(e.n)?.[1];
  const stats = Object.entries(e.st ?? {}).filter(([, v]) => v);
  if (!word || !ENCHANT_NAME_SLOTS[word] || ENCHANT_NAME_SLOTS[word].includes(slot) || !stats.length) return e.n;
  return stats.map(([i, v]) => `+${v} ${STAT_NAMES[Number(i)] ?? `stat ${i}`}`).join(', ');
}
/** WoW Forever has no gems; kept for the code that still lists a log's gems. */
export const gemInfo = (_id: number): { n: string; i: string; q: number } | undefined => undefined;

export const loadJson = load;
