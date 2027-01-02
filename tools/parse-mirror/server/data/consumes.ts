// Detects consumables from a player's buffs, casts and weapon enchants, and maps them to the WoWSims items
// (ConsumesSpec takes item IDs). WoW Forever's database lists, per consumable, the aura its use gives
// (itemEffects[].buffId, extracted as `buffs`), so a buff or cast in the log finds its item by spell ID, foods
// included (each Well Fed has its own spell). World buffs aren't consumables: see WORLD_BUFFS in sim/environment.ts.
import type { ConsumeUse } from '../../shared/types.ts';
import { consumables, type Consumable } from './db.ts';

// WoWSims ConsumableType.
const T = { None: 0, Potion: 1, Flask: 2, Food: 3, Scroll: 4, Explosive: 5, Imbue: 6, Other: 7, Device: 10, Elixir: 11, Conjured: 12, WeaponImbue: 13 } as const;
/** WoWSims PotionClass: which APL potion slot a potion fits. */
export const PotionClass = { Resource: 1, Defensive: 2, Offensive: 3 } as const;
/** WoWSims Profession enum value of Engineering (a consumable's `prof`). */
const ENGINEERING = 4;

/** Breathes fire at everything in front of a melee player. */
const DRAGONBREATH_CHILI = 12217;

const categoryOf = (c: Consumable): ConsumeUse['category'] | undefined => {
  switch (c.type) {
    case T.Flask:
      return 'Flask';
    case T.Elixir:
      return 'Elixir';
    case T.Food:
      // Dragonbreath Chili and rum go with a Well Fed food, not in its place.
      return c.id === DRAGONBREATH_CHILI ? 'Chili' : c.g === 'Rum' ? 'Other' : 'Food';
    case T.Potion:
      return 'Potion';
    case T.Scroll:
      return 'Scroll';
    case T.Explosive:
    case T.Device:
      return 'Engineering';
    case T.Conjured:
      return 'Other';
  }
  // Jujus have no type; R.O.I.D.S. and Spirit of Zanza are "other" in the Zanza group.
  if (c.onUse && (c.type === T.None || c.type === T.Other)) return 'Juju & Zanza';
  return undefined;
};

// Buff or cast spell ID -> consumable. When two items give the same aura, the one listed first wins (the
// database lists the original item before later copies).
// Class spells some items cast are left out: Magic Candle and Brimstone cast Fireball ranks 1 and 2, so a mage
// downranking Fireball would show as using an explosive (and the sim fails on the shared aura).
const CLASS_SPELLS = new Set([133, 143]);
const BY_SPELL = new Map<number, Consumable>();
for (const c of consumables) for (const id of c.buffs ?? []) if (!BY_SPELL.has(id) && !CLASS_SPELLS.has(id) && categoryOf(c)) BY_SPELL.set(id, c);
/** Every flask's buff ID (the old ones and WoW Forever's Flasks of Natural Accuracy, Aggression, Precision, Swiftness). */
export const FLASK_BUFF_IDS = [...BY_SPELL].filter(([, c]) => categoryOf(c) === 'Flask').map(([id]) => id);
// Well Fed aura -> the strongest food that leads to it. Forever's foods share one Well Fed per stat (a fish's
// spell damage is always 1249520) and hand it their own value, so the log can't tell Lobster Stew from Nightfin
// Soup: raiders eat the best one, so that's what the sim gets.
const BY_WELL_FED = new Map<number, Consumable>();
for (const c of consumables) if (c.wf && c.wf[1] > (BY_WELL_FED.get(c.wf[0])?.wf?.[1] ?? -Infinity)) BY_WELL_FED.set(c.wf[0], c);
// Weapon temporary enchant effect ID -> stone, oil, firestone or poison.
const BY_ID = new Map(consumables.map((c) => [c.id, c]));
const BY_TEMP_ENCHANT = new Map<number, Consumable>();
for (const c of consumables) if (c.temp && !BY_TEMP_ENCHANT.has(c.temp)) BY_TEMP_ENCHANT.set(c.temp, c);

// Consumables the sim's database doesn't have, by the spell their use casts (IDs from its tooltip data). Only the raid
// pages count them; the sim never gets them.
const defensive = (id: number, name: string, spell: number, i: string): Consumable => ({ id, type: T.Potion, name, buffs: [spell], pc: [PotionClass.Defensive], i });
const NOT_SIMMED = new Map(
  [
    defensive(4596, 'Minor Discolored Healing Potion', 1244863, 'inv_potion_35'),
    defensive(247239, 'Lesser Discolored Healing Potion', 1244864, 'inv_potion_36'),
    defensive(247240, 'Discolored Healing Potion', 1244865, 'inv_potion_37'),
    defensive(247241, 'Greater Discolored Healing Potion', 1244866, 'inv_potion_38'),
    defensive(247242, 'Superior Discolored Healing Potion', 1244867, 'inv_potion_39'),
    defensive(241650, 'Major Discolored Healing Potion', 1231578, 'inv_potion_40'),
    defensive(5634, 'Free Action Potion', 6615, 'inv_potion_04'),
    defensive(20008, 'Living Action Potion', 24364, 'inv_potion_07'),
    defensive(3387, 'Limited Invulnerability Potion', 3169, 'inv_potion_62'),
    { id: 5514, type: T.Conjured, name: 'Mana Agate', buffs: [5405], i: 'inv_misc_gem_emerald_01' },
  ].map((c) => [c.buffs![0], c] as const),
);

/** The consumable a cast or buff belongs to. */
export const consumableBySpell = (spell: number) => BY_SPELL.get(spell) ?? NOT_SIMMED.get(spell);

// Potions that only help against one type of creature, by WoWSims' MobType: the item, and the buff it gives.
const SLAYER_POTIONS: Record<string, { id: number; buff: number }> = {
  MobTypeDemon: { id: 9224, buff: 11406 }, // Potion of Demon Slaying
  MobTypeElemental: { id: 250954, buff: 1252558 }, // Potion of Elemental Purging
  MobTypeBeast: { id: 250955, buff: 1252559 }, // Potion of Beast Slaying
};
/** They last 5 minutes and share the potions' 2 minute cooldown, so raiders drink one before the pull and another potion in the fight. */
export const SLAYER_SEC = 300;
export const POTION_COOLDOWN_SEC = 120;
/** The potion against this type of boss, if there is one. */
export const slayerPotion = (mobType: string | undefined) => (mobType ? SLAYER_POTIONS[mobType] : undefined);

/** Potion cast spell IDs -> name and WoWSims item (raid checks count potions by cast). */
export const POTIONS: Record<number, { name?: string; simId?: number }> = Object.fromEntries(
  [
    ...[...BY_SPELL].filter(([, c]) => c.type === T.Potion).map(([id, c]) => [id, { name: c.name, simId: c.id }]),
    ...[...NOT_SIMMED].filter(([, c]) => c.type === T.Potion).map(([id, c]) => [id, { name: c.name }]),
  ],
);

/** Dark and Demonic Rune casts. */
export const RUNES = [27869, 16666];

/** Casts of what's used in a fight besides potions and runes: Thistle Tea, healthstones, mana gems, tubers and explosives. */
export const OTHER_CASTS = [...BY_SPELL, ...NOT_SIMMED].filter(([id, c]) => (c.type === T.Conjured || c.type === T.Explosive) && !RUNES.includes(id)).map(([id]) => id);

// Temporary enchants a shaman's Windfury Totem puts on the weapon, not a consumable (every rank).
const WINDFURY_TOTEM_ENCHANTS = new Set([563, 564, 1783, 2638, 2639]);

/** WoWSims' ShamanImbue names. */
export type ShamanImbue = 'WindfuryWeapon' | 'FlametongueWeapon' | 'FrostbrandWeapon' | 'RockbiterWeapon';
// A shaman's own weapon imbues, every rank. Class spells, not consumables: shaman specs pass them as spec options.
const SHAMAN_IMBUES: Record<number, { name: string; imbue: ShamanImbue }> = Object.fromEntries([
  ...[283, 284, 525, 1669].map((id) => [id, { name: 'Windfury Weapon', imbue: 'WindfuryWeapon' }]),
  ...[5, 4, 3, 523, 1665, 1666].map((id) => [id, { name: 'Flametongue Weapon', imbue: 'FlametongueWeapon' }]),
  ...[2, 12, 524, 1667, 1668].map((id) => [id, { name: 'Frostbrand Weapon', imbue: 'FrostbrandWeapon' }]),
  ...[1, 6, 29, 503, 1663, 683].map((id) => [id, { name: 'Rockbiter Weapon', imbue: 'RockbiterWeapon' }]),
]);

/** The shaman imbue a weapon's temporary enchant is, if any. */
export const shamanImbueOf = (effect?: number) => (effect ? SHAMAN_IMBUES[effect]?.imbue : undefined);

// Alcohol shows as a buff without an item behind it; shown, not simmed.
const ALCOHOL = /Stout|Brew|Ale\b|Drunk|Rumsey|Grog/;

/** Pet scrolls (hunter): none in WoW Forever's sim yet; kept so collect.ts's lookup stays in one place. */
export const PET_SCROLL_IDS: number[] = [];

export interface ConsumeInput {
  buffs: { id: number; name: string; icon?: string }[];
  casts: { id: number; name: string; icon?: string }[];
  /** Scrolls on the player's pet (buff IDs); assumed: not seen on this fight. */
  petScrolls?: { id: number; assumed: boolean }[];
  mhTempEnchant?: number;
  ohTempEnchant?: number;
  /** The player's own damage by ability name: a poison shows there ("Instant Poison VI"). */
  damage?: string[];
}

/** What the sim gets beyond the one-per-kind list: whether Engineering is needed for an explosive. */
export interface DetectedConsumes {
  list: ConsumeUse[];
  flags: { engineering?: boolean };
  conjuredId?: number;
  conjuredIds?: number[];
}

/** Exclusive groups that only give health: rum's stamina, and the Fortitude elixirs with the Phalanx. */
const HEALTH_GROUPS = ['Rum', '34/0'];

const isHealthstone = (id: number) => /Healthstone/.test(consumableById(id)?.name ?? '');

export function detectConsumes(input: ConsumeInput): DetectedConsumes {
  const out: DetectedConsumes = { list: [], flags: {} };
  const seen = new Set<string>();
  const add = (category: ConsumeUse['category'], name: string, icon: string | undefined, sim: { simId?: number; simulated?: boolean; healthOnly?: boolean } = {}) => {
    const key = `${category}:${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.list.push({ category, name, simId: sim.simId, simulated: sim.simulated ?? sim.simId !== undefined, ...(sim.healthOnly ? { healthOnly: true as const } : {}), ...(icon ? { icon } : {}) });
  };
  const found = (id: number, icon?: string) => {
    const c = BY_SPELL.get(id);
    const category = c && categoryOf(c);
    if (!c || !category) return false;
    add(category, c.name, icon, { simId: c.id, healthOnly: HEALTH_GROUPS.includes(c.g ?? '') });
    if (c.prof === ENGINEERING) out.flags.engineering = true;
    if (c.type === T.Conjured) {
      // The one the rotation uses (WoWSims' runes ask which was picked): a healthstone only when it's the only one.
      if (!out.conjuredId || (isHealthstone(out.conjuredId) && !isHealthstone(c.id))) out.conjuredId = c.id;
      out.conjuredIds = [...new Set([...(out.conjuredIds ?? []), c.id])];
    }
    return true;
  };

  for (const b of input.buffs) {
    if (found(b.id, b.icon)) continue;
    if (ALCOHOL.test(b.name)) add('Other', `Alcohol (${b.name})`, b.icon, { healthOnly: /Rumsey/.test(b.name) });
    else if (b.name === 'Well Fed') {
      const food = BY_WELL_FED.get(b.id);
      add('Food', food ? `Well Fed, simmed as ${food.name}` : `Well Fed (buff ${b.id})`, b.icon, { simId: food?.id });
    }
  }
  for (const c of input.casts) found(c.id, c.icon);
  // The chili's buff isn't in the log (nor its first bites, before the pull): its fire is.
  const chili = BY_ID.get(DRAGONBREATH_CHILI);
  if (chili && input.damage?.includes(chili.name)) add('Chili', chili.name, chili.i, { simId: chili.id });

  for (const [slot, effect] of [
    ['Weapon (MH)', input.mhTempEnchant],
    ['Weapon (OH)', input.ohTempEnchant],
  ] as const) {
    if (!effect || WINDFURY_TOTEM_ENCHANTS.has(effect) || SHAMAN_IMBUES[effect]) continue;
    const imbue = BY_TEMP_ENCHANT.get(effect);
    const poison = imbue && POISON_BY_NAME.has(imbue.name);
    add(poison ? (slot === 'Weapon (MH)' ? 'Poison (MH)' : 'Poison (OH)') : slot, imbue?.name ?? `Unknown (enchant ${effect})`, imbue?.i, { simId: imbue?.id });
  }
  const has = (slot: string) => out.list.some((c) => c.category === slot);
  for (const [slot, poison] of poisonsFromDamage(input.damage ?? [], { mh: has('Poison (MH)'), oh: has('Poison (OH)') })) add(slot, poison.name, poison.i, { simId: poison.id });
  return out;
}

/** Rogue poisons by name: the log's poison damage carries the poison's own name. */
const POISON_BY_NAME = new Map(consumables.filter((c) => c.type === T.WeaponImbue && /Poison/.test(c.name)).map((c) => [c.name, c]));

/**
 * Poisons on the weapons, from the damage done. In WoW Forever a poison sits beside a stone or oil, and the log's
 * temporary enchant shows only the stone. The log doesn't say which hand had which poison: with two, Instant goes
 * on the main hand and Deadly on the off-hand, the usual split; with one, both hands.
 */
function poisonsFromDamage(damage: string[], has: { mh: boolean; oh: boolean }) {
  const found = [...new Set(damage)].map((n) => POISON_BY_NAME.get(n)).filter((c): c is Consumable => !!c);
  found.sort((a, b) => Number(b.name.startsWith('Instant')) - Number(a.name.startsWith('Instant')));
  if (!found.length) return [];
  const [mh, oh = mh] = found;
  return [...(has.mh ? [] : [['Poison (MH)', mh] as const]), ...(has.oh ? [] : [['Poison (OH)', oh] as const])];
}

/** The WoWSims consumable for an item ID (types, potion classes, groups). */
export const consumableById = (id: number) => BY_ID.get(id);

/** Rumsey Rum: stamina beside the food. */
export const isRum = (id: number) => consumableById(id)?.g === 'Rum';

/** Whether a temporary enchant is a weapon imbue (firestone, poison), not a stone or oil: a field of its own. */
export const isWeaponImbue = (id: number) => consumableById(id)?.type === T.WeaponImbue;

export const tempEnchantName = (effect: number) =>
  WINDFURY_TOTEM_ENCHANTS.has(effect) ? 'Windfury Totem' : (BY_TEMP_ENCHANT.get(effect)?.name ?? SHAMAN_IMBUES[effect]?.name);
