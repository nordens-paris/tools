// Which elixirs a spec should have at the pull. In WoW Forever a flask and elixirs stack, and so do the elixirs, one of
// each exclusive group (a consumable's `g`: one for crit, one for strength, one for spell power...). And which flasks are
// the wrong one for a class.
import { consumableById } from '../data/consumes.ts';

const MELEE_OR_TANK = /^(Warrior|Rogue|Shaman-Enhancement|Druid-(Feral|Guardian)|Paladin-(Retribution|Protection))/;
const PHYSICAL = (icon: string) => MELEE_OR_TANK.test(icon) || icon.startsWith('Hunter');
const TANK = /^(Warrior-Protection|Druid-Guardian|Paladin-Protection)$/;
const SPELL_POWER = /^(Mage|Warlock|Priest-Shadow|Druid-Balance|Shaman-(Elemental|Enhancement)|Paladin-(Retribution|Protection))/;

const ELIXIR = { mongoose: 13452, grizzly: 250351, jujuPower: 12451 };

/**
 * Per kind: the groups of which any elixir will do, and who it's for. Only what raiders drink: in about 30,000 pulls
 * of cached logs (December 2026) nobody had Greater Cleric's, Greater Mageblood or Elixir of Holy Power, so healers
 * are only asked for the crit one. Elixir of Fire Power is left out too: 10 fire damage. Strength and Agility are
 * two buffs: Agility is the Mongoose, and Strength an elixir or Juju Power. The Grizzly has Strength and shares the Mongoose's group, so with it the
 * Agility comes from an elixir of its own (every Enhancement Shaman in the guild's logs). Hunters aren't asked for Strength: it only helps those who weave melee attacks.
 */
const KINDS: { name: string; groups: string[]; items?: number[]; or?: (items: Set<number>, groups: Set<string | undefined>) => boolean; for: (icon: string) => boolean }[] = [
  { name: 'crit elixir (Mongoose, Owl or similar)', groups: ['290/0'], for: (icon) => !PHYSICAL(icon) },
  { name: 'Agility elixir (Mongoose)', groups: [], items: [ELIXIR.mongoose], or: (items, groups) => items.has(ELIXIR.grizzly) && groups.has('29/1'), for: (icon) => PHYSICAL(icon) },
  { name: 'Strength elixir or Juju Power', groups: ['29/0'], items: [ELIXIR.grizzly, ELIXIR.jujuPower], for: (icon) => MELEE_OR_TANK.test(icon) },
  { name: 'Winterfall Firewater', groups: ['99/0'], for: (icon) => MELEE_OR_TANK.test(icon) },
  { name: 'Greater Arcane Elixir', groups: ['13/126'], for: (icon) => SPELL_POWER.test(icon) },
  // A Destruction warlock may cast mostly fire.
  { name: 'Elixir of Shadow Power', groups: ['13/32', '13/4'], for: (icon) => icon.startsWith('Warlock') },
  { name: 'Elixir of Shadow Power', groups: ['13/32'], for: (icon) => icon === 'Priest-Shadow' },
  { name: 'Elixir of Nature Power', groups: ['13/8'], for: (icon) => /^Shaman-(Elemental|Enhancement)$/.test(icon) },
  { name: 'Elixir of Frost Power', groups: ['13/16'], for: (icon) => icon === 'Mage-Frost' },
  { name: 'health elixir (Phalanx or Fortitude)', groups: ['34/0'], for: (icon) => TANK.test(icon) },
];

/** Flasks that do nothing for a class's damage, and the one to bring instead (item IDs). Resistance and health can be a choice, so those aren't here. */
const WRONG_FLASKS: { for: (icon: string) => boolean; wrong: number[]; right: number }[] = [
  // Distilled Wisdom and Supreme Power; Natural Aggression.
  { for: (icon) => icon.startsWith('Hunter'), wrong: [13511, 13512], right: 274274 },
];

/** The flask a player had, by item ID, when it's the wrong one for their class, and the right one. */
export function wrongFlask(icon: string, had: number | undefined): { had: string; right: string } | undefined {
  const rule = had !== undefined && WRONG_FLASKS.find((w) => w.for(icon) && w.wrong.includes(had));
  return rule ? { had: consumableById(had)!.name, right: consumableById(rule.right)!.name } : undefined;
}

/**
 * The kinds of elixir a player of this spec should have but didn't, given the item IDs of those (and the jujus) they had. A class icon
 * without its spec ("Druid") is only asked for what every spec of the class needs.
 */
export function missingElixirs(icon: string, had: number[]): string[] {
  const items = new Set(had);
  const groups = new Set(had.map((id) => consumableById(id)?.g));
  return KINDS.filter((k) => k.for(icon) && !k.groups.some((g) => groups.has(g)) && !k.items?.some((id) => items.has(id)) && !k.or?.(items, groups)).map((k) => k.name);
}
