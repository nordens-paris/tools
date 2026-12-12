// Melee hit in WoW Forever: the miss chance depends on each hand's weapon skill above the level-based maximum
// (sim/core/target.go, newAttackTableHand). Against a boss 3 levels up the skill gap is 15 minus the bonus skill;
// a gap over 10 costs 0.2% per point, otherwise 0.1%: 8% at no bonus, 6% at +5. White hits while dual
// wielding miss 19% more (spell_outcome.go). Bonus skill comes from gear only: Forever's racials give none.
import { itemInfo, type ItemInfo } from '../data/db.ts';

/** WoWSims WeaponSkill enum. */
export const WeaponSkill = { Axes: 1, TwoHandedAxes: 2, Maces: 3, TwoHandedMaces: 4, Swords: 5, TwoHandedSwords: 6, Polearms: 7, Staves: 8, Daggers: 9, Fist: 10 } as const;
// WoWSims WeaponType (items.json w) -> skill, by hand (character_constants.go).
const ONE_HAND: Record<number, number> = { 1: WeaponSkill.Axes, 2: WeaponSkill.Daggers, 3: WeaponSkill.Fist, 4: WeaponSkill.Maces, 9: WeaponSkill.Swords };
const TWO_HAND: Record<number, number> = { 1: WeaponSkill.TwoHandedAxes, 4: WeaponSkill.TwoHandedMaces, 6: WeaponSkill.Polearms, 8: WeaponSkill.Staves, 9: WeaponSkill.TwoHandedSwords };

/** Gear slots in combatant info. */
export const GEAR_SLOT = { mainHand: 15, offHand: 16 } as const;
/** WoWSims stat index of hit rating. */
const HIT_RATING = 17;

export const skillOf = (item?: ItemInfo) => (item?.w === undefined ? undefined : item.h === 4 ? TWO_HAND[item.w] : ONE_HAND[item.w]);
/** A weapon (not a shield or held-in-off-hand item) in the off hand. */
export const dualWields = (gear: ({ id: number } | undefined)[]) => {
  const oh = itemInfo(gear[GEAR_SLOT.offHand]?.id ?? 0);
  return !!oh && oh.t === 13 && oh.w !== 5 && oh.w !== 7;
};

/** Bonus weapon skill for the weapon in a slot, from every equipped item's weapon skill bonuses. */
export function bonusSkill(gear: ({ id: number } | undefined)[], slot: number): number {
  const skill = skillOf(itemInfo(gear[slot]?.id ?? 0));
  if (skill === undefined) return 0;
  let bonus = 0;
  for (const g of gear) for (const [s, v] of itemInfo(g?.id ?? 0)?.ws ?? []) if (s === skill) bonus += v;
  return bonus;
}

/**
 * Spells' miss chance in % against a boss `levelDiff` levels up, before hit: 4% plus 1% a level, 17% from three up, with
 * no 1% floor (sim/core/target.go spellMissChance). A dungeon boss (62) is 6%, a raid boss (63) 17%.
 */
export const spellMissPct = (levelDiff = 3): number => (levelDiff >= 3 ? 17 : Math.max(0, 4 + levelDiff));

/** The boss's dodge in % against a boss `levelDiff` levels up, at no bonus weapon skill: 6.5% at 63, 6% at 62. */
export const bossDodgePct = (levelDiff = 3): number => 5 + levelDiff * 5 * 0.1;

/** Special attacks' miss chance in % against a boss `levelDiff` levels up, before hit. */
export function specialMissPct(bonus: number, levelDiff = 3): number {
  const gap = levelDiff * 5 - bonus;
  return Math.max(0, 5 + gap * (gap > 10 ? 0.2 : 0.1));
}

/** Hit rating on the gear and its permanent enchants. */
export function gearHitRating(gear: ({ id: number; permanentEnchant?: number } | undefined)[], enchantStats: (id: number) => Record<string, number> | undefined): number {
  let rating = 0;
  for (const g of gear) {
    if (!g?.id) continue;
    rating += itemInfo(g.id)?.st?.[HIT_RATING] ?? 0;
    if (g.permanentEnchant) rating += enchantStats(g.permanentEnchant)?.[HIT_RATING] ?? 0;
  }
  return rating;
}
