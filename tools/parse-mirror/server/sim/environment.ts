// Translates the buffs a player had and the debuffs on the boss (from the log) into WoW Forever WoWSims raid,
// party and individual buffs and debuffs. The sim's party/raid split is only how its settings are grouped: in
// WoW Forever buffs and totems reach the whole raid, and each player's own buff table says what they had.
// Field names and spell IDs follow the sim's buff manifest
// (tools/database/buffmanifest/buffs.go in the sim source); auras match by spell ID first, then by name.
import type { AuraUptime } from '../../shared/types.ts';
import type { Debuffs, IndividualBuffs, PartyBuffs, RaidBuffs } from './proto/wowsims.ts';
import { BUFF_SLOTS, DEBUFF_SLOTS, coveredLength, joinBands, type AuraSlot } from '../analysis/auraSlots.ts';

export interface SimEnvironment {
  raidBuffs: RaidBuffs & Record<string, unknown>;
  partyBuffs: PartyBuffs & Record<string, unknown>;
  individualBuffs: IndividualBuffs & Record<string, unknown>;
  debuffs: Debuffs & Record<string, unknown>;
  /** Boss debuffs up for part of the kill (PARTIAL), by sim field: when, as shares of the kill (0-1). Sims split their iterations by them (debuffSplit.ts). */
  partialDebuffs?: Record<string, PartialDebuff>;
  /** The same for the raid's totems (Windfury, Strength of Earth, Grace of Air), by raid buff field. */
  partialBuffs?: Record<string, PartialDebuff>;
  /** Stats from buffs WoWSims has no option for (world buffs), averaged by uptime; keyed by WoWSims stat index. */
  bonusStats: Record<number, number>;
  /** The player's strength and agility at the pull, for world buffs that add a share of them. */
  baseStats?: { strength: number; agility: number };
  /** Human readable list of what was detected, for the UI. */
  detected: string[];
}

export interface PartialDebuff {
  label: string;
  /** The sim's value for it while it's up. */
  value: unknown;
  /** Joined, in order. */
  bands: [number, number][];
}

// WoWSims stat indexes (proto Stat enum, WoW Forever).
export const STAT = { strength: 0, agility: 1, stamina: 2, intellect: 3, spellDamage: 5, spirit: 13, attackPower: 14, rangedAttackPower: 15, hitRating: 17, critRating: 18, hasteRating: 19, mp5: 31 } as const;
type StatName = keyof typeof STAT;
/** Level 60 combat ratings (sim/core/base_stats_auto_gen.go): rating per 1%. */
export const RATING_PER_PCT = { hit: 10, crit: 14, haste: 10 } as const;

// World buffs: WoWSims has no option for them, so their stats go in as bonus stats, scaled by uptime (a buff up
// half the kill adds half). They follow the player, like consumables: the consumes what-if uses the top players'.
// Percent buffs (Spirit of Zandalar) take their share of the player's strength and agility at the pull, which
// already includes them (combatant info), so the share is of the stats without the buff.
interface StatBuff {
  name: string;
  stats?: Partial<Record<StatName, number>>;
  /** Percent more strength and agility. */
  pct?: number;
  consumable: boolean;
}
const crit = (pct: number) => pct * RATING_PER_PCT.crit;
const RALLYING_CRY: StatBuff = { name: 'Rallying Cry of the Dragonslayer', stats: { attackPower: 140, rangedAttackPower: 140, critRating: crit(5) }, consumable: true };
// WoW Forever's Warchief's Blessing and the Alliance's Might of Stormwind are the same buff: 15% attack speed and 15%
// spell haste (and 300 health, 10 mana per 5 s). Haste rating speeds up both in the sim (sim/core/unit.go). Each
// shows in the log under two IDs: the visible aura and a hidden one with the effects.
const HASTE_BUFF = (name: string): StatBuff => ({ name, stats: { hasteRating: 15 * RATING_PER_PCT.haste }, consumable: true });
const SPIRIT_OF_ZANDALAR: StatBuff = { name: 'Spirit of Zandalar', pct: 15, consumable: true };
export const WORLD_BUFFS: Record<number, StatBuff> = {
  22888: RALLYING_CRY,
  355363: RALLYING_CRY,
  15366: { name: 'Songflower Serenade', stats: { strength: 15, agility: 15, stamina: 15, intellect: 15, spirit: 15, critRating: crit(5) }, consumable: true },
  16609: HASTE_BUFF("Warchief's Blessing"),
  1304594: HASTE_BUFF("Warchief's Blessing"),
  355366: HASTE_BUFF("Warchief's Blessing"),
  460939: HASTE_BUFF('Might of Stormwind'),
  1304678: HASTE_BUFF('Might of Stormwind'),
  460940: HASTE_BUFF('Might of Stormwind'),
  24425: SPIRIT_OF_ZANDALAR,
  355365: SPIRIT_OF_ZANDALAR,
  22817: { name: "Fengus' Ferocity", stats: { attackPower: 200, rangedAttackPower: 200 }, consumable: true },
  // Spell crit only (ratings are shared with melee in Forever, so it can't go in as rating) and stamina: listed,
  // not simmed, as nothing a DPS sim measures changes.
  22820: { name: "Slip'kik's Savvy", consumable: true },
  22818: { name: "Mol'dar's Moxie", consumable: true },
};
export const WORLD_BUFF_IDS = new Set(Object.keys(WORLD_BUFFS).map(Number));
/** Kept for older callers; every stat buff here is a world buff. */
export const STAT_BUFF_IDS = WORLD_BUFF_IDS;

function addStatBuff(env: SimEnvironment, sb: StatBuff, uptimePct: number, suffix = '') {
  const share = uptimePct / 100;
  for (const [stat, value] of Object.entries(sb.stats ?? {})) {
    const idx = STAT[stat as StatName];
    env.bonusStats[idx] = (env.bonusStats[idx] ?? 0) + value * share;
  }
  if (sb.pct && env.baseStats) {
    const f = sb.pct / (100 + sb.pct);
    env.bonusStats[STAT.strength] = (env.bonusStats[STAT.strength] ?? 0) + env.baseStats.strength * f * share;
    env.bonusStats[STAT.agility] = (env.bonusStats[STAT.agility] ?? 0) + env.baseStats.agility * f * share;
  }
  const simmed = !!(sb.stats || (sb.pct && env.baseStats));
  env.detected.push(`${sb.name} (${Math.round(uptimePct)}%${simmed ? '' : ', not simmed'})${suffix}`);
}

/** Your environment with the world buffs most of the group had, for the group's consumes scenario. */
export function withConsumablesFrom(env: SimEnvironment, others: { buffs: AuraUptime[]; durationSec: number }[], durationSec: number): SimEnvironment {
  const out = structuredClone(env);
  if (!others.length) return out;
  const half = others.length / 2;
  const seen = new Set<string>();
  for (const [idStr, sb] of Object.entries(WORLD_BUFFS)) {
    if (!sb.consumable || seen.has(sb.name)) continue;
    seen.add(sb.name);
    const ids = Object.entries(WORLD_BUFFS)
      .filter(([, b]) => b.name === sb.name)
      .map(([id]) => Number(id));
    // Seconds of buff per fight, rescaled to this fight's length: at its best uptime where it shows under two IDs.
    const seconds = others
      .map((o) => (Math.max(0, ...o.buffs.filter((b) => ids.includes(b.id)).map((b) => b.uptimePct)) / 100) * o.durationSec)
      .filter((s) => s > 0);
    if (seconds.length < half || out.detected.some((d) => d.startsWith(sb.name))) continue;
    const uptime = Math.min(100, (seconds.reduce((s, v) => s + v, 0) / seconds.length / durationSec) * 100);
    addStatBuff(out, WORLD_BUFFS[Number(idStr)], uptime, ' (group)');
  }
  return out;
}

type Rule = {
  ids?: number[];
  names: string[];
  minUptime: number;
  field: string;
  /** A fixed value, or one per spell ID (ranked fields: 1 = the first rank in the manifest, 2 = the next). */
  value: unknown;
  byId?: Record<number, unknown>;
  label: string;
};

const REGULAR = 'TristateEffectRegular';

// Buffs that are up most of the fight count from 50% uptime.
const RAID: Rule[] = [
  { ids: [10157, 23028], names: ['Arcane Intellect', 'Arcane Brilliance'], minUptime: 50, field: 'arcaneIntellect', value: true, label: 'Arcane Intellect' },
  { ids: [10938, 21564], names: ['Power Word: Fortitude', 'Prayer of Fortitude'], minUptime: 50, field: 'powerWordFortitude', value: true, label: 'Fortitude' },
  { ids: [9885, 21850], names: ['Mark of the Wild', 'Gift of the Wild'], minUptime: 50, field: 'markOfTheWild', value: true, label: 'Mark of the Wild' },
  { ids: [27681, 27841], names: ['Prayer of Spirit', 'Divine Spirit'], minUptime: 50, field: 'prayerOfSpirit', value: true, label: 'Divine Spirit' },
  { ids: [10958, 27683], names: ['Shadow Protection', 'Prayer of Shadow Protection'], minUptime: 50, field: 'shadowProtection', value: true, label: 'Shadow Protection' },
  { ids: [10441, 25362], names: ['Strength of Earth'], minUptime: 30, field: 'strengthOfEarthTotem', value: 1, byId: { 25362: 2 }, label: 'Strength of Earth Totem' },
  { ids: [10626, 25360], names: ['Grace of Air'], minUptime: 30, field: 'graceOfAirTotem', value: 1, byId: { 25360: 2 }, label: 'Grace of Air Totem' },
  // 1: rank 6 (the trainer's), 2: rank 7 (Manual of Battle Shout VII). 3 (rank 7 plus a warrior's 3-piece
  // Battlegear of Wrath) can't be told from the log.
  { ids: [11551, 25289], names: ['Battle Shout'], minUptime: 50, field: 'battleShout', value: 1, byId: { 25289: 2 }, label: 'Battle Shout' },
  { ids: [20906, 19506], names: ['Trueshot Aura'], minUptime: 50, field: 'trueshotAura', value: true, label: 'Trueshot Aura' },
  { ids: [24932], names: ['Leader of the Pack'], minUptime: 50, field: 'leaderOfThePack', value: true, label: 'Leader of the Pack' },
  { ids: [24907], names: ['Moonkin Aura'], minUptime: 50, field: 'moonkinAura', value: true, label: 'Moonkin Aura' },
  { ids: [20190], names: ['Aspect of the Wild'], minUptime: 50, field: 'aspectOfTheWild', value: true, label: 'Aspect of the Wild' },
  { ids: [24597], names: ['Furious Howl'], minUptime: 0, field: 'furiousHowl', value: true, label: 'Furious Howl' },
];
const PARTY: Rule[] = [
  { ids: [11767], names: ['Blood Pact'], minUptime: 50, field: 'bloodPact', value: true, label: 'Blood Pact' },
  { ids: [10293], names: ['Devotion Aura'], minUptime: 50, field: 'devotionAura', value: true, label: 'Devotion Aura' },
  { ids: [10301], names: ['Retribution Aura'], minUptime: 50, field: 'retributionAura', value: true, label: 'Retribution Aura' },
  { ids: [19746], names: ['Concentration Aura'], minUptime: 50, field: 'concentrationAura', value: true, label: 'Concentration Aura' },
  { ids: [10494], names: ['Mana Spring'], minUptime: 30, field: 'manaSpringTotem', value: REGULAR, label: 'Mana Spring Totem' },
  { ids: [10405], names: ['Stoneskin'], minUptime: 30, field: 'stoneskinTotem', value: REGULAR, label: 'Stoneskin Totem' },
  { ids: [16939], names: ['Darkspear'], minUptime: 50, field: 'darkspear', value: true, label: 'Darkspear' },
  { ids: [18264], names: ["Headmaster's Charge"], minUptime: 50, field: 'headmastersCharge', value: true, label: "Headmaster's Charge" },
];
const INDIVIDUAL: Rule[] = [
  { ids: [25898, 20217], names: ['Greater Blessing of Kings', 'Blessing of Kings'], minUptime: 50, field: 'greaterBlessingOfKings', value: true, label: 'Blessing of Kings' },
  // The normal blessing's top ranks give what the greater blessing's do.
  { ids: [25782, 25916, 19838, 25291], names: ['Greater Blessing of Might', 'Blessing of Might'], minUptime: 50, field: 'greaterBlessingOfMight', value: 1, byId: { 25916: 2, 25291: 2 }, label: 'Blessing of Might' },
  { ids: [25894, 25918, 19854, 25290], names: ['Greater Blessing of Wisdom', 'Blessing of Wisdom'], minUptime: 50, field: 'greaterBlessingOfWisdom', value: 1, byId: { 25918: 2, 25290: 2 }, label: 'Blessing of Wisdom' },
  { ids: [9910], names: ['Thorns'], minUptime: 50, field: 'thorns', value: true, label: 'Thorns' },
];
// Boss debuffs up 40% of the fight or more count for all of it when they don't change what the sim measures, or when the
// log has no times for them; the sims use the times of the others up for part of it (partialDebuffs). Debuffs that share a slot count as one
// (slotAuras).
const DEBUFFS: Rule[] = [
  { ids: [11597], names: ['Sunder Armor'], minUptime: 40, field: 'sunderArmor', value: true, label: 'Sunder Armor' },
  { ids: [11198], names: ['Expose Armor'], minUptime: 40, field: 'exposeArmor', value: true, label: 'Expose Armor' },
  { ids: [9907, 17392], names: ['Faerie Fire', 'Faerie Fire (Feral)'], minUptime: 40, field: 'faerieFire', value: true, label: 'Faerie Fire' },
  { ids: [11717], names: ['Curse of Recklessness'], minUptime: 40, field: 'curseOfRecklessness', value: true, label: 'Curse of Recklessness' },
  { ids: [1311680, 11722], names: ['Curse of the Elements'], minUptime: 40, field: 'curseOfElements', value: true, label: 'Curse of the Elements' },
  { ids: [14325], names: ["Hunter's Mark"], minUptime: 40, field: 'huntersMark', value: true, label: "Hunter's Mark" },
  { ids: [20303], names: ['Judgement of the Crusader'], minUptime: 40, field: 'judgementOfTheCrusader', value: REGULAR, label: 'Judgement of the Crusader' },
  { ids: [20346], names: ['Judgement of Light'], minUptime: 40, field: 'judgementOfLight', value: true, label: 'Judgement of Light' },
  { ids: [20355], names: ['Judgement of Wisdom'], minUptime: 40, field: 'judgementOfWisdom', value: true, label: 'Judgement of Wisdom' },
  { ids: [11374], names: ['Gift of Arthas'], minUptime: 40, field: 'giftOfArthas', value: true, label: 'Gift of Arthas' },
  { ids: [16928], names: ['Armor Shatter'], minUptime: 40, field: 'armorShatter', value: true, label: 'Armor Shatter (Annihilator)' },
  { ids: [21992], names: ['Thunderfury'], minUptime: 40, field: 'thunderfury', value: true, label: 'Thunderfury' },
  { ids: [11556], names: ['Demoralizing Shout'], minUptime: 40, field: 'demoralizingShout', value: true, label: 'Demoralizing Shout' },
  { ids: [9898], names: ['Demoralizing Roar'], minUptime: 40, field: 'demoralizingRoar', value: true, label: 'Demoralizing Roar' },
  // The rest of the Demoralizing slot: a priest's Hex of Weakness, a bat's Demoralizing Screech, a paladin's Vindication.
  { ids: [19285], names: ['Hex of Weakness'], minUptime: 40, field: 'hexOfWeakness', value: true, label: 'Hex of Weakness' },
  { ids: [24579], names: ['Demoralizing Screech'], minUptime: 40, field: 'demoralizingScreech', value: true, label: 'Demoralizing Screech' },
  { ids: [440667], names: ['Vindication'], minUptime: 40, field: 'vindication', value: true, label: 'Vindication' },
  { ids: [11581], names: ['Thunder Clap'], minUptime: 40, field: 'thunderClap', value: true, label: 'Thunder Clap' },
];
/**
 * Flame Buffet, which an Arcanite Dragonling stacks on the boss: 80 more fire damage taken a stack. By ID, as several bosses have a Flame Buffet of their
 * own. The sim takes how many other raiders brought one and has them all summoned at the pull, so the count is the log's and the stacks are the sim's.
 */
export const DRAGONLING_BUFFET = 9658;
/** The spell IDs of the debuffs the sims know, for what each boss had in a fight with several. */
export const SIM_DEBUFF_IDS = DEBUFFS.flatMap((r) => r.ids ?? []);
/** Those that lower armor: a second boss's armor is measured with them taken off already. */
const ARMOR_DEBUFFS = ['sunderArmor', 'exposeArmor', 'faerieFire', 'curseOfRecklessness', 'armorShatter'];

/** A second boss's debuffs, as the sim takes them. */
export function debuffsOnSecond(ids: number[]): SimEnvironment['debuffs'] {
  return Object.fromEntries(DEBUFFS.filter((r) => !ARMOR_DEBUFFS.includes(r.field) && r.ids?.some((id) => ids.includes(id))).map((r) => [r.field, r.value]));
}

/**
 * The auras that share a slot (DEBUFF_SLOTS, BUFF_SLOTS) as one: the one up longest, with the slot's uptime, the time
 * any of them was up (and those times). Faerie Fire up a third of the kill and Curse of Recklessness another third count as up. Only
 * that one goes to the sim, which would use only the strongest of them anyway.
 */
export function slotAuras(auras: AuraUptime[], slots: AuraSlot[], durationSec?: number): AuraUptime[] {
  let out = auras;
  for (const slot of slots) {
    const members = out.filter((d) => slot.members.includes(d.name));
    if (members.length < 2) continue;
    const longest = members.reduce((a, b) => (b.uptimePct > a.uptimePct ? b : a));
    const bands = members.every((d) => d.bands) ? joinBands(members.flatMap((d) => d.bands!)) : undefined;
    const covered = durationSec && bands ? (coveredLength(bands) / durationSec) * 100 : 0;
    const merged = { ...longest, ...(bands ? { bands } : {}), uptimePct: Math.min(100, Math.max(covered, longest.uptimePct)), uses: members.reduce((s, d) => s + d.uses, 0) };
    out = [...out.filter((d) => !members.includes(d)), merged];
  }
  return out;
}

function apply(rules: Rule[], auras: AuraUptime[], target: Record<string, unknown>, detected: string[]) {
  for (const rule of rules) {
    if (target[rule.field] !== undefined) continue;
    const matches = auras.filter((a) => (rule.ids?.includes(a.id) || rule.names.includes(a.name)) && a.uptimePct >= rule.minUptime && (a.uptimePct > 0 || a.uses > 0));
    if (!matches.length) continue;
    // The highest rank seen wins.
    const values = matches.map((a) => rule.byId?.[a.id] ?? rule.value);
    target[rule.field] = typeof rule.value === 'number' ? Math.max(...(values as number[])) : rule.value;
    detected.push(rule.label + (typeof rule.value === 'number' && rule.byId ? ` (rank ${target[rule.field]})` : ''));
  }
}

/** A debuff up for a share of the kill in here is simmed for that share; above it counts as up all fight, below it as not up. */
const PARTIAL = { from: 0.1, to: 0.9 };

/** The auras up for part of the kill, by sim field. Needs the log's times for them. */
function partialAuras(rules: Pick<Rule, 'ids' | 'names' | 'field' | 'value' | 'byId' | 'label'>[], auras: AuraUptime[], durationSec: number): Record<string, PartialDebuff> {
  const out: Record<string, PartialDebuff> = {};
  for (const rule of rules) {
    const matches = auras.filter((a) => rule.ids?.includes(a.id) || rule.names.includes(a.name));
    if (!matches.length || matches.some((a) => !a.bands)) continue;
    const share = (sec: number) => Math.min(1, Math.max(0, sec / durationSec));
    const bands = joinBands(matches.flatMap((a) => a.bands!.map(([from, to]): [number, number] => [share(from), share(to)]))).filter(([from, to]) => to > from);
    const up = coveredLength(bands);
    if (up >= PARTIAL.from && up < PARTIAL.to) out[rule.field] = { label: rule.label, value: rule.byId?.[matches[0].id] ?? rule.value, bands };
  }
  return out;
}

/** Every aura name this module turns into a sim setting (for the audit script). */
export const HANDLED_AURA_NAMES = new Set([
  ...[...RAID, ...PARTY, ...INDIVIDUAL, ...DEBUFFS].flatMap((r) => r.names),
  ...Object.values(WORLD_BUFFS).map((b) => b.name),
  'Windfury Totem',
  'Flametongue Totem',
  'Power Infusion',
  'Innervate',
  'Mana Tide',
]);

/** Windfury Totem's row in the buffs comes from its hits (analysis/totems.ts). Up 40% of the kill counts as up where the time it was isn't simmed (tanks). */
const WINDFURY: Rule = { names: ['Windfury Totem'], minUptime: 40, field: 'windfuryTotem', value: true, label: 'Windfury Totem' };
/** The raid buffs whose times are known when they come from a shaman's totem. */
const TIMED_TOTEMS = [WINDFURY, ...RAID.filter((r) => r.field === 'strengthOfEarthTotem' || r.field === 'graceOfAirTotem')];

/** Windfury and Flametongue Totem hits the player did, and their melee swings (hits and misses). */
export interface WeaponTotemHits {
  windfury: number;
  flametongue: number;
  swings: number;
}

/**
 * Whether a weapon totem was up: a few hits (a single one can come from a shaman's group briefly), and enough of
 * them per swing for the totem to have been up at least 40% of the fight, the rule for other buffs. Windfury
 * Totem procs on about one main-hand hit in five, Flametongue Totem on every one.
 */
export function weaponTotemUp(hits: number, swings: number, perSwing: number) {
  return hits >= 3 && (!swings || hits / swings / perSwing >= 0.4);
}
export const WINDFURY_PER_SWING = 0.2;
const FLAMETONGUE_PER_SWING = 1;

export interface EnvironmentOptions {
  /** Whose world buffs to use; defaults to `buffs`. */
  consumableBuffs?: AuraUptime[];
  /** The fight's length in seconds. */
  durationSec?: number;
  /** Weapon totems' hits the player did, and their melee swings: the totems have no buff in the log, only hits. */
  weaponTotems?: WeaponTotemHits;
  /** Strength and agility at the pull (combatant info), for percent world buffs. */
  baseStats?: { strength: number; agility: number };
  /** Mana a boss mechanic paid for (Power Overwhelming), as MP5 over the fight. */
  freeMana?: { name: string; uptimePct: number; mp5: number; hastePct?: number };
  /** Other raiders' Arcanite Dragonlings in the fight, if they got Flame Buffet on the boss. */
  dragonlings?: number;
}

export function buildEnvironment(buffs: AuraUptime[], bossDebuffs: AuraUptime[], opts: EnvironmentOptions = {}): SimEnvironment {
  const env: SimEnvironment = { raidBuffs: {}, partyBuffs: {}, individualBuffs: {}, debuffs: {}, bonusStats: {}, detected: [], baseStats: opts.baseStats };
  apply(RAID, slotAuras(buffs, BUFF_SLOTS, opts.durationSec), env.raidBuffs, env.detected);
  apply(PARTY, buffs, env.partyBuffs, env.detected);
  const totems = opts.weaponTotems;
  if (buffs.some((b) => WINDFURY.names.includes(b.name))) apply([WINDFURY], buffs, env.raidBuffs, env.detected);
  // Analyses stored before v0.9.30 have the hits only.
  else if (totems && weaponTotemUp(totems.windfury, totems.swings, WINDFURY_PER_SWING)) {
    env.raidBuffs.windfuryTotem = true;
    env.detected.push('Windfury Totem');
  }
  if (totems && weaponTotemUp(totems.flametongue, totems.swings, FLAMETONGUE_PER_SWING)) {
    env.raidBuffs.flametongueTotem = true;
    env.detected.push('Flametongue Totem');
  }
  // Each world buff once, at its best uptime: one buff can show under two IDs (see WORLD_BUFFS).
  const worldBuffs = new Map<string, { sb: StatBuff; uptimePct: number }>();
  for (const b of [...buffs, ...(opts.consumableBuffs ?? [])]) {
    const sb = WORLD_BUFFS[b.id];
    if (!sb || b.uptimePct <= 0) continue;
    const fromConsumableList = opts.consumableBuffs?.includes(b) ?? false;
    if (opts.consumableBuffs && sb.consumable !== fromConsumableList) continue;
    if ((worldBuffs.get(sb.name)?.uptimePct ?? 0) < b.uptimePct) worldBuffs.set(sb.name, { sb, uptimePct: b.uptimePct });
  }
  for (const { sb, uptimePct } of worldBuffs.values()) addStatBuff(env, sb, uptimePct);
  apply(INDIVIDUAL, buffs, env.individualBuffs, env.detected);
  const debuffs = slotAuras(bossDebuffs, DEBUFF_SLOTS, opts.durationSec);
  apply(DEBUFFS, debuffs, env.debuffs, env.detected);
  if (opts.dragonlings) {
    env.debuffs.arcaniteDragonlings = opts.dragonlings;
    env.detected.push(`${LABELS.arcaniteDragonlings} ×${opts.dragonlings} (from other raiders)`);
  }
  if (opts.durationSec) {
    env.partialDebuffs = partialAuras(DEBUFFS, debuffs, opts.durationSec);
    env.partialBuffs = partialAuras(TIMED_TOTEMS, buffs.filter((b) => b.fromShaman), opts.durationSec);
  }
  // A boss mechanic that made casts free: the sim has no such thing, so the mana it paid for comes as MP5.
  if (opts.freeMana) {
    const { name, uptimePct, mp5, hastePct = 0 } = opts.freeMana;
    if (mp5 > 0) env.bonusStats[STAT.mp5] = (env.bonusStats[STAT.mp5] ?? 0) + mp5;
    // Its stacking haste, as haste rating at the fight's average (melee, ranged and spells alike in WoW Forever).
    if (hastePct > 0) env.bonusStats[STAT.hasteRating] = (env.bonusStats[STAT.hasteRating] ?? 0) + hastePct * RATING_PER_PCT.haste;
    const parts = [mp5 > 0 ? `free casts, as ${Math.round(mp5)} MP5` : '', hastePct > 0 ? `${hastePct.toFixed(1)}% haste on average from its stacks` : ''].filter(Boolean);
    env.detected.push(`${name} (up ${Math.round(uptimePct)}% of the kill: ${parts.join('; ')})`);
  }
  const pi = buffs.find((b) => b.id === 10060 || b.name === 'Power Infusion');
  if (pi && pi.uses > 0) {
    env.individualBuffs.powerInfusions = pi.uses;
    env.detected.push(`Power Infusion ×${pi.uses}`);
  }
  const innervate = buffs.find((b) => b.id === 29166 || b.name === 'Innervate');
  if (innervate && innervate.uses > 0) {
    env.individualBuffs.innervates = innervate.uses;
    env.detected.push(`Innervate ×${innervate.uses}`);
  }
  const tide = buffs.find((b) => b.id === 1325257 || b.name === 'Mana Tide' || b.name === 'Mana Tide Totem');
  if (tide && tide.uses > 0) {
    env.partyBuffs.manaTideTotems = tide.uses;
    env.detected.push(`Mana Tide Totem ×${tide.uses}`);
  }
  return env;
}

/** The environment with the debuffs that were up for part of the kill up for all of it, and which those were, for the UI. */
export function withDebuffsUp(base: SimEnvironment): { env: SimEnvironment; added: string[] } {
  const partial = Object.entries(base.partialDebuffs ?? {});
  return {
    env: { ...base, debuffs: { ...base.debuffs, ...Object.fromEntries(partial.map(([field, d]) => [field, d.value])) }, partialDebuffs: {} },
    added: partial.map(([, d]) => `${d.label} (${Math.round(coveredLength(d.bands) * 100)}% → 100% of the kill)`),
  };
}

/** How much of the kill Windfury Totem was up in an environment (0-1). */
export const windfuryShare = (env: SimEnvironment) => (env.partialBuffs?.windfuryTotem ? coveredLength(env.partialBuffs.windfuryTotem.bands) : env.raidBuffs.windfuryTotem ? 1 : 0);

/** The environment with Windfury Totem up all fight. */
export function withWindfuryUp(base: SimEnvironment): SimEnvironment {
  const { windfuryTotem: _w, ...partialBuffs } = base.partialBuffs ?? {};
  return { ...base, raidBuffs: { ...base.raidBuffs, windfuryTotem: true }, partialBuffs };
}

/** The environment without Windfury Totem. */
export function withoutWindfury(base: SimEnvironment): SimEnvironment {
  const { windfuryTotem: _p, ...partialBuffs } = base.partialBuffs ?? {};
  const { windfuryTotem: _r, ...raidBuffs } = base.raidBuffs;
  return { ...base, raidBuffs, partialBuffs };
}

const LABELS: Record<string, string> = {
  ...Object.fromEntries([...RAID, ...PARTY, ...INDIVIDUAL, ...DEBUFFS].reverse().map((r) => [r.field, r.label])),
  windfuryTotem: 'Windfury Totem',
  flametongueTotem: 'Flametongue Totem',
  powerInfusions: 'Power Infusion',
  innervates: 'Innervate',
  manaTideTotems: 'Mana Tide Totem',
  arcaniteDragonlings: 'Arcanite Dragonling',
};

/** The sim's fields of each shared slot, and the settings they're in. */
const SLOT_FIELDS = [
  ...BUFF_SLOTS.map((slot) => ({ slot, rules: RAID, up: 'raidBuffs', partly: 'partialBuffs' }) as const),
  ...DEBUFF_SLOTS.map((slot) => ({ slot, rules: DEBUFFS, up: 'debuffs', partly: 'partialDebuffs' }) as const),
].map(({ slot, rules, up, partly }) => ({ up, partly, fields: rules.filter((r) => r.names.some((n) => slot.members.includes(n))).map((r) => r.field) }));

/**
 * The others with each shared slot filled by the aura you have in it (or most of them, when you have none): Moonkin Aura is no gain
 * over your Leader of the Pack, and those with either one count together.
 */
function inYourSlots(base: SimEnvironment, others: SimEnvironment[]): SimEnvironment[] {
  const out = structuredClone(others);
  for (const { up, partly, fields } of SLOT_FIELDS) {
    const has = (e: SimEnvironment, field: string) => (e[up] as Record<string, unknown>)[field] !== undefined || e[partly]?.[field] !== undefined;
    const count = (field: string) => others.filter((e) => has(e, field)).length;
    const pick = fields.find((f) => has(base, f)) ?? [...fields].sort((a, b) => count(b) - count(a))[0];
    for (const e of out) {
      const theirs = fields.find((f) => has(e, f));
      if (!theirs || theirs === pick || has(e, pick)) continue;
      for (const values of [e[up], e[partly]] as (Record<string, unknown> | undefined)[]) {
        if (values?.[theirs] === undefined) continue;
        values[pick] = values[theirs];
        delete values[theirs];
      }
    }
  }
  return out;
}

/**
 * Your raid buffs and boss debuffs, topped up with what most of the top players had. Nothing you had is taken
 * away (logs miss buffs now and then), and ranks and counts only go up. Returns what was added, for the UI.
 */
export function withTopRaidBuffs(base: SimEnvironment, theirs: SimEnvironment[]): { env: SimEnvironment; added: string[] } {
  const others = inYourSlots(base, theirs);
  const env = structuredClone(base);
  const added: string[] = [];
  if (!others.length) return { env, added };
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  // By how much of the kill they were up: where the group's median is clearly higher, theirs, with its times.
  const topUp = (up: 'debuffs' | 'raidBuffs', partly: 'partialDebuffs' | 'partialBuffs', keys: string[]) => {
    const uptime = (e: SimEnvironment, key: string) => (e[partly]?.[key] ? coveredLength(e[partly][key].bands) : (e[up] as Record<string, unknown>)[key] !== undefined ? 1 : 0);
    for (const key of new Set(keys)) {
      const theirs = [...others].sort((a, b) => uptime(a, key) - uptime(b, key))[Math.floor(others.length / 2)];
      const [from, to] = [uptime(base, key), uptime(theirs, key)];
      if (to < from + 0.05) continue;
      const partial = theirs[partly]?.[key];
      (env[up] as Record<string, unknown>)[key] = partial?.value ?? (theirs[up] as Record<string, unknown>)[key];
      if (partial) env[partly] = { ...env[partly], [key]: partial };
      else delete env[partly]?.[key];
      const pct = (x: number) => `${Math.round(x * 100)}%`;
      added.push(`${LABELS[key] ?? key}${from > 0 || to < 1 ? ` (${pct(from)} → ${pct(to)} of the kill)` : ''}`);
    }
  };
  topUp('debuffs', 'partialDebuffs', others.flatMap((o) => [...Object.keys(o.debuffs), ...Object.keys(o.partialDebuffs ?? {})]));
  // Totems too, once anyone had one for part of their kill; the rest of the buffs are had or not.
  const timed = [base, ...others].flatMap((o) => Object.keys(o.partialBuffs ?? {}));
  topUp('raidBuffs', 'partialBuffs', timed);
  for (const section of ['raidBuffs', 'partyBuffs', 'individualBuffs'] as const) {
    const target = env[section] as Record<string, unknown>;
    const keys = new Set(others.flatMap((o) => Object.keys(o[section])));
    for (const key of keys) {
      if (section === 'raidBuffs' && timed.includes(key)) continue;
      const values = others.map((o) => (o[section] as Record<string, unknown>)[key]).filter((v) => v !== undefined);
      if (values.length < others.length / 2) continue;
      if (values.every((v) => typeof v === 'number')) {
        // Ranks and counts: the median of those who had it, if more than yours.
        const theirs = median(values as number[]);
        if (theirs > Number(target[key] ?? 0)) {
          target[key] = theirs;
          added.push(LABELS[key] ?? key);
        }
        continue;
      }
      if (target[key] !== undefined) continue;
      const counts = new Map<string, number>();
      for (const v of values) counts.set(JSON.stringify(v), (counts.get(JSON.stringify(v)) ?? 0) + 1);
      target[key] = JSON.parse([...counts].sort((a, b) => b[1] - a[1])[0][0]);
      added.push(LABELS[key] ?? key);
    }
  }
  // World buffs are in the consumes what-if (withConsumablesFrom), not here: bonus stats stay yours.
  env.detected.push(...added.map((a) => `${a} (group)`));
  return { env, added };
}
