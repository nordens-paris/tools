// Healer specs. Healers aren't simmed, so this is only what the healer analysis needs: how to
// recognise the spec, its Warcraft Logs ranking ids, and the spells it keeps up on others.
// WoW Forever's healers, as seen in its logs (30 healers' dungeon boss pulls, December 2026): the classic spells plus
// Forever's own, such as Penance and Holy Binding (priest), Light's Vigil and Illumination's mana (paladin), Riptide
// (shaman), and Wild Growth and Bloom (druid). Spells named here but not seen in those logs (Earth Shield, Lifebloom,
// Circle of Healing, Pain Suppression) are in WoWSims Forever's spell data and stay, in case raid healers take them.
// A bare class icon ("Priest") gets its spec from the talent trees first (model.ts), the signature only without them.
import { TANK_ICONS } from './tanks.ts';

export interface HealerSpec {
  /** Warcraft Logs actor icon, e.g. "Priest-Holy". */
  icon: string;
  className: string;
  label: string;
  wcl: { classId: number; specId: number };
  /** Heals only this spec of the class casts: tells a bare "Priest" icon's spec apart. */
  signature: string[];
  /** Buffs/HoTs kept on other players, measured as upkeep. */
  upkeep: string[];
}

export const healerSpecs: HealerSpec[] = [
  {
    icon: 'Priest-Holy',
    className: 'Priest',
    label: 'Holy Priest',
    wcl: { classId: 7, specId: 2 },
    signature: ['Circle of Healing', 'Spirit of Redemption', 'Holy Binding', 'Lightwell'],
    upkeep: ['Renew', 'Prayer of Mending'],
  },
  {
    icon: 'Priest-Discipline',
    className: 'Priest',
    label: 'Discipline Priest',
    wcl: { classId: 7, specId: 1 },
    signature: ['Pain Suppression', 'Divine Aegis', 'Power Word: Barrier'],
    upkeep: ['Power Word: Shield', 'Renew', 'Prayer of Mending'],
  },
  {
    icon: 'Paladin-Holy',
    className: 'Paladin',
    label: 'Holy Paladin',
    wcl: { classId: 6, specId: 1 },
    signature: ['Holy Shock', 'Holy Light', 'Flash of Light', "Light's Vigil"],
    upkeep: [],
  },
  {
    icon: 'Shaman-Restoration',
    className: 'Shaman',
    label: 'Restoration Shaman',
    wcl: { classId: 9, specId: 3 },
    signature: ['Earth Shield', 'Chain Heal', 'Riptide'],
    upkeep: ['Earth Shield', 'Riptide'],
  },
  {
    icon: 'Druid-Restoration',
    className: 'Druid',
    label: 'Restoration Druid',
    wcl: { classId: 2, specId: 4 },
    signature: ['Lifebloom', 'Swiftmend', 'Wild Growth'],
    upkeep: ['Lifebloom', 'Rejuvenation', 'Regrowth'],
  },
];

/** Icons of specs that never heal for real, so a big share of healing doesn't make them healers. */
const NOT_HEALER = /-(Shadow|Retribution|Protection|Elemental|Enhancement|Balance|Feral|Guardian)$/;

/**
 * The healer spec for an actor: by icon, or for a bare class icon ("Priest") by the heals they cast.
 * Table icons (healing done, damage taken) carry the spec more often than the fight list's.
 * "Druid-Dreamstate" is Warcraft Logs' Balance/Resto hybrid; healing with Resto spells, it's a Resto Druid.
 */
export function healerSpecFor(icon: string, healsCast: Iterable<string> = []): HealerSpec | undefined {
  const byIcon = healerSpecs.find((s) => s.icon === icon);
  if (byIcon || NOT_HEALER.test(icon)) return byIcon;
  const [cls, specName] = icon.split('-');
  if (specName && specName !== 'Dreamstate') return undefined;
  const cast = new Set(healsCast);
  return healerSpecs.find((s) => s.className === cls && s.signature.some((n) => cast.has(n)));
}

/** Whether a player could be a healer (bare class icons included), before looking at their heals. */
export function mayHeal(icon: string) {
  return !!healerSpecFor(icon) || ['Priest', 'Paladin', 'Shaman', 'Druid', 'Druid-Dreamstate'].includes(icon);
}

/**
 * Self- and raid cooldowns that matter for a healer's mana or throughput. TBC's Divine Illumination, Symbol of Hope
 * and Arcane Torrent aren't in WoW Forever. Dark Sacrifice is Forever's priest spell that trades health for mana.
 */
export const HEALER_COOLDOWNS: Record<string, string> = {
  'Restore Mana': 'Mana potion',
  'Dark Rune': 'Dark Rune',
  'Demonic Rune': 'Demonic Rune',
  Shadowfiend: 'Shadowfiend',
  'Mana Tide Totem': 'Mana Tide',
  Innervate: 'Innervate',
  'Inner Focus': 'Inner Focus',
  'Divine Favor': 'Divine Favor',
  "Nature's Swiftness": "Nature's Swiftness",
  'Power Infusion': 'Power Infusion',
  'Pain Suppression': 'Pain Suppression',
  'Dark Sacrifice': 'Dark Sacrifice',
};

/**
 * The cooldowns that need a talent, and where it is in the talent string (tree and place in it, both from 0): someone
 * without it can't be told to use it. Checked against data/wowsims/talents by tests/healerAdvice.test.ts.
 */
export const COOLDOWN_TALENTS: Record<string, Partial<Record<string, [tree: number, index: number]>>> = {
  Priest: { 'Inner Focus': [0, 8], 'Power Infusion': [0, 17] },
  Paladin: { 'Divine Favor': [0, 6] },
  Shaman: { 'Mana Tide': [2, 11], "Nature's Swiftness": [2, 13] },
  Druid: { "Nature's Swiftness": [2, 11] },
};

/** Where a talent's points are in a talent string like "3030-0505-0" (0 without the string's tree). */
export const talentRank = (talents: string, [tree, index]: [number, number]) => Number(talents.split('-')[tree]?.[index] ?? 0);

/**
 * Penance's mana by rank (WoWSims' spell data): the log says 0, and has a cast per bolt. Improved Healing takes 5% off per
 * point: with all three, a Penance at the top rank costs 327, which is about what the mana bars in the log lose.
 */
export const PENANCE_MANA = [150, 220, 270, 385];
export const IMPROVED_HEALING: [number, number] = [1, 9];
/** A Penance's bolts are a second apart; it can be cast again after 12. */
export const PENANCE_MS = 3000;

/**
 * Heals that fire by themselves (when damage lands, from a proc or an item, or after the cast in Light's Vigil's
 * case): not a decision, so not a reaction or a save. Holy Binding, Divine Aegis, Bloom, Light's Vigil and Libram of
 * Divinity are WoW Forever's.
 */
export const AUTO_HEALS = new Set([
  'Prayer of Mending',
  'Earth Shield',
  'Lifebloom',
  'Holy Binding',
  'Divine Aegis',
  'Bloom',
  "Light's Vigil",
  'Libram of Divinity',
  'Judgement of Light',
  'Seal of Light',
]);

export const DISPELS = new Set([
  'Cleanse',
  'Purify',
  'Dispel Magic',
  'Abolish Poison',
  'Cure Poison',
  'Abolish Disease',
  'Cure Disease',
  'Remove Curse',
  'Poison Cleansing Totem',
  'Disease Cleansing Totem',
]);

/** HoTs whose direct part (if any) isn't the point; used to find the target of the last direct heal. */
export const HOTS = new Set(['Renew', 'Rejuvenation', 'Lifebloom', 'Regrowth', 'Riptide', 'Wild Growth']);

/** Shields put on someone the healer picked. */
export const SHIELDS = new Set(['Power Word: Shield']);

/** Tank-spec icons (see tanks.ts), for working out how much of a healer's healing went to tanks. */
export const TANK_ICON = { test: (icon: string) => TANK_ICONS.has(icon) };
