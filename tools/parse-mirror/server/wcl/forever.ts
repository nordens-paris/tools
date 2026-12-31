// How Forever logs differ from what the rest of the code expects, fixed up in one place right after a read (the
// cache keeps Warcraft Logs' raw responses). Pure functions without file reads: the browser's reader uses them too.
//
// - Dungeons: Warcraft Logs makes a whole dungeon run one fight, with the dungeon's ID as its boss, or lists each of its
//   bosses as a fight, also in a raid's log when the group went on to a dungeon. Only raid bosses are analyzed, so both
//   leave the boss lists.
// - Talents: combatant info gives Forever talents as talentTree [{id, rank}] (game TraitNodeEntry IDs) and leaves
//   the old points-per-tree list empty. Both the talent string and that list are filled in from
//   data/wowsims/talent-entries.json.
import talentMap from '../../data/wowsims/talent-entries.json' with { type: 'json' };
import { raidOf } from '../raids.ts';
import type { WclCombatantInfo, WclFight, WclFightsResponse } from './types.ts';

/**
 * How long into a fight the combatant infos at its pull can come. Nearly always at once; Old Gloomlurker's come 2.2 s
 * after Warcraft Logs starts the fight.
 */
const PULL_INFO_MS = 5000;
/** Whether an event is a player's combatant info at this fight's pull. */
export const isPullInfo = (e: { type?: string; timestamp: number }, start: number) => e.type === 'combatantinfo' && e.timestamp >= start && e.timestamp <= start + PULL_INFO_MS;

/** Everyone's combatant info at a pull: one request, and one more for a fight whose infos come late. */
export async function pullInfos(events: (from: number, to: number) => Promise<{ type?: string; timestamp: number }[]>, start: number, end: number): Promise<(WclCombatantInfo & { sourceID: number })[]> {
  const read = async (from: number, to: number) => (await events(from, Math.min(end, to))).filter((e) => isPullInfo(e, start));
  let found = await read(start, start + 1000);
  if (!found.length && end > start + 1000) found = await read(start + 1000, start + PULL_INFO_MS);
  return (found as unknown as (WclCombatantInfo & { sourceID: number })[]).map(normalizeCombatantInfo);
}

// Warcraft Logs' ranking zone by the game's map ID in a fight: Onyxia's Lair, Hyjal Summit, Barrow Deeps.
const RANKING_ZONE_BY_MAP: Record<number, number> = { 249: 3001, 2981: 3002, 3052: 3003 };
/** The ranking zone of a fight, from its map. A log can hold two raids (Onyxia, then Hyjal); the report names one. */
export const rankingZoneOf = (fight: Pick<WclFight, 'zoneID'>) => (fight.zoneID ? RANKING_ZONE_BY_MAP[fight.zoneID] : undefined);
/** The ranking zones of a report's boss fights, the report's own first. */
export function reportZones(fights: Pick<WclFightsResponse, 'zone' | 'fights'>): number[] {
  const zones = new Set<number>(fights.zone ? [fights.zone] : []);
  for (const f of fights.fights) {
    const zone = f.boss ? rankingZoneOf(f) : undefined;
    if (zone) zones.add(zone);
  }
  return [...zones];
}

/**
 * The fight list with only raid bosses in the boss lists: a dungeon run or a dungeon's boss (any encounter not in
 * raids.ts RAID_ZONES) gets boss 0, so it is neither offered nor counted as a boss kill, also in reports that mix
 * dungeons and raid kills.
 */
export function raidBossesOnly(resp: WclFightsResponse): WclFightsResponse {
  const dungeon = (f: WclFight) => !!f.boss && !raidOf(f.boss);
  if (!resp.fights.some(dungeon)) return resp;
  return { ...resp, fights: resp.fights.map((f) => (dungeon(f) ? { ...f, boss: 0, dungeon: true } : f)) };
}

/**
 * Bosses of an encounter that Warcraft Logs types as an NPC, not a Boss, by encounter ID: NPC ID and name (tables give
 * only the name).
 */
const BOSS_NPCS: Record<number, { guid: number; name: string }[]> = {
  // Sylvestris and Stormwraith (Hyjal Summit): Sylvestris Dusksong takes a third of the raid's damage.
  3340: [{ guid: 257638, name: 'Sylvestris Dusksong' }],
  // Gharalis the Abyssal (Hyjal Summit): Kathris is out while he's immune. An NPC in nearly all logs before 28 December 2026, a Boss in newer ones.
  3345: [{ guid: 254472, name: 'Kathris' }],
  // Well of Sorrow (Barrow Deeps): the boss itself is a Boss in some reports and an NPC in others.
  3483: [{ guid: 259866, name: 'Well of Sorrow' }],
  // Khalith the Dreadspinner (Barrow Deeps): Broodweaver Arrax takes three fifths of the raid's damage and all the
  // melee on the tanks; Khalith doesn't swing.
  3489: [{ guid: 271308, name: 'Broodweaver Arrax' }],
};

/** Whether an enemy is one of the encounter's bosses: Warcraft Logs' Boss type, or an NPC in BOSS_NPCS. */
export const isBossEnemy = (enemy: { type: string; guid?: number }, encounterId: number) =>
  enemy.type === 'Boss' || (enemy.guid !== undefined && !!BOSS_NPCS[encounterId]?.some((n) => n.guid === enemy.guid));

/** The same for a source in a Warcraft Logs table, which has its type and name but no NPC ID. */
export const isBossSource = (source: { type: string; name?: string }, encounterId?: number) =>
  source.type === 'Boss' || (encounterId !== undefined && !!BOSS_NPCS[encounterId]?.some((n) => n.name === source.name));

/**
 * Boss mechanics that make the player's casts free while their debuff is up (Well of Sorrow's Power Overwhelming
 * keeps mana full). The sim has none of them: the mana they paid for goes in as MP5 (see `freeManaOf`).
 */
export const FREE_MANA_DEBUFFS: Record<number, string> = { 1293537: 'Power Overwhelming' };
/** The bosses with such a mechanic, by encounter ID: 94% of the healers there end with 90% mana or more. */
export const FREE_MANA_BOSSES = new Set([3483]);
/**
 * Haste per stack of a free-mana debuff. Power Overwhelming stacks every 3 s while the player stands in it, each stack
 * 3% attack speed and 3% spell haste, added up: a Retribution paladin's swing went from 3.6 s to 1.7 s at about 38
 * stacks (q7VbamCFgc9KL2yp fight 65).
 */
const HASTE_PER_STACK_PCT: Record<number, number> = { 1293537: 3 };

type AuraEvent = { type: string; timestamp: number; sourceID?: number; stack?: number; ability?: { guid: number }; classResources?: { type: number; cost?: number }[] };

/** A stacking debuff's stacks over the fight, averaged over its whole length (0 when it was never up). */
export function averageStacks(events: AuraEvent[], id: number, start: number, end: number) {
  let stacks = 0;
  let at = start;
  let sum = 0;
  for (const e of events.filter((x) => x.ability?.guid === id && x.timestamp >= start && x.timestamp <= end).sort((a, b) => a.timestamp - b.timestamp)) {
    sum += stacks * (e.timestamp - at);
    at = e.timestamp;
    stacks = e.type === 'removedebuff' ? 0 : e.type === 'applydebuff' ? 1 : e.type === 'applydebuffstack' || e.type === 'removedebuffstack' ? (e.stack ?? stacks) : stacks;
  }
  sum += stacks * (end - at);
  return end > start ? sum / (end - start) : 0;
}

/** One debuff's windows on the player (applied before the pull or still up at the end counts too). */
export function debuffWindows(events: AuraEvent[], id: number, start: number, end: number) {
  const out: [number, number][] = [];
  let from: number | undefined;
  for (const e of events.filter((x) => x.ability?.guid === id).sort((a, b) => a.timestamp - b.timestamp)) {
    if (e.type === 'applydebuff') from ??= Math.max(start, e.timestamp);
    else if (e.type === 'removedebuff') {
      out.push([from ?? start, Math.min(end, e.timestamp)]);
      from = undefined;
    }
  }
  if (from !== undefined) out.push([from, end]);
  return out.filter(([a, b]) => b > a);
}

/**
 * The mana a free-cast mechanic paid for: the cost of the player's casts while it was up, as MP5 over the fight
 * (`classResources[].cost` on each cast; type 0 is mana). A cast it made free can have no cost in the log: it counts as
 * what the same spell cost the player when they paid for it, usually before the debuff. One with a cast time that they never
 * paid for counts as their average paid spell.
 */
export function freeManaOf(events: AuraEvent[], source: number, start: number, end: number) {
  for (const [idStr, name] of Object.entries(FREE_MANA_DEBUFFS)) {
    const windows = debuffWindows(events, Number(idStr), start, end);
    if (!windows.length) continue;
    const inside = (t: number) => windows.some(([a, b]) => t >= a && t <= b);
    const casts = events.filter((e) => e.type === 'cast' && e.sourceID === source);
    const costOf = (e: AuraEvent) => e.classResources?.find((r) => r.type === 0)?.cost ?? 0;
    const paid = new Map<number, number>();
    for (const e of casts) if (e.ability) paid.set(e.ability.guid, Math.max(paid.get(e.ability.guid) ?? 0, costOf(e)));
    const prices = [...paid.values()].filter((c) => c > 0);
    const average = prices.length ? prices.reduce((s, c) => s + c, 0) / prices.length : 0;
    const withCastTime = new Set(events.filter((e) => e.type === 'begincast' && e.sourceID === source).map((e) => e.ability?.guid));
    const priceOf = (e: AuraEvent) => costOf(e) || paid.get(e.ability?.guid ?? 0) || (withCastTime.has(e.ability?.guid) ? average : 0);
    const mana = casts.filter((e) => inside(e.timestamp)).reduce((s, e) => s + priceOf(e), 0);
    const upMs = windows.reduce((s, [a, b]) => s + b - a, 0);
    const hastePct = averageStacks(events, Number(idStr), start, end) * (HASTE_PER_STACK_PCT[Number(idStr)] ?? 0);
    if (mana > 0 || hastePct > 0) return { name, uptimePct: (upMs / (end - start)) * 100, mana, mp5: (mana / ((end - start) / 1000)) * 5, hastePct };
  }
  return undefined;
}

type TalentMap = { build: string; entries: Record<string, [string, number, number]> };
const entries = (talentMap as unknown as TalentMap).entries;
// Talents per tree, per class (the trees' lengths), from the map itself so this file needs no tree data.
const treeSizes = new Map<string, number[]>();
for (const [cls, tree, index] of Object.values(entries)) {
  const sizes = treeSizes.get(cls) ?? [0, 0, 0];
  sizes[tree] = Math.max(sizes[tree], index + 1);
  treeSizes.set(cls, sizes);
}

/** The WoWSims talent string ("30303213032-0505...-0") for Forever talentTree entries, and any IDs not known. */
export function talentsFromTree(tree: { id: number; rank: number }[]): { talents?: string; className?: string; unknown: number[] } {
  const unknown: number[] = [];
  let cls: string | undefined;
  const digits: number[][] = [];
  for (const { id, rank } of tree) {
    const e = entries[id];
    if (!e) {
      unknown.push(id);
      continue;
    }
    cls ??= e[0];
    if (e[0] !== cls) continue;
    const sizes = treeSizes.get(cls)!;
    for (let t = 0; t < 3; t++) digits[t] ??= Array(sizes[t]).fill(0);
    digits[e[1]][e[2]] = Math.min(9, rank);
  }
  if (!cls) return { unknown };
  return { talents: digits.map((d) => d.join('')).join('-'), className: cls[0].toUpperCase() + cls.slice(1), unknown };
}

/** Talent points spent, from the talent string (one point a level from 10, so 51 at level 60); undefined without one. */
export function talentPointsOf(ci?: Pick<WclCombatantInfo, 'talentsString' | 'unknownTalents'>): number | undefined {
  // Unknown entries would count low: no answer then.
  if (!ci?.talentsString || ci.unknownTalents?.length) return undefined;
  return [...ci.talentsString].reduce((s, c) => s + (Number(c) || 0), 0);
}

/** Fills in talentsString and the points-per-tree list (talents[0..2].id) from talentTree. */
export function normalizeCombatantInfo<T extends WclCombatantInfo>(ci: T): T {
  if (ci.talentsString || !ci.talentTree?.length) return ci;
  const { talents, unknown } = talentsFromTree(ci.talentTree);
  if (!talents) return ci;
  const points = talents.split('-').map((t) => [...t].reduce((s, c) => s + Number(c), 0));
  return { ...ci, talentsString: talents, talents: points.map((id) => ({ id })), unknownTalents: unknown.length ? unknown : undefined };
}
