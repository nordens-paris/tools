// When the raid's totems were up. Totem buffs aren't in the log and most casts happen before it starts, so each is found
// from what it does: Windfury Totem from its extra attacks, Strength of Earth and Grace of Air from the stats on
// everyone's casts (totemStats.ts), Mana Spring from its ticks (collect.ts manaTicksAsBuffs). The rest only have casts.
import type { AuraUptime } from '../../shared/types.ts';
import { spellName } from '../data/db.ts';
import { isPullInfo } from '../wcl/forever.ts';
import type { WclActor, WclEvent, WclFight, WclFightsResponse } from '../wcl/types.ts';
import { coveredLength, joinBands } from './auraSlots.ts';
import { TOTEM_RANKS, playerBands, raidBands, statSamples, totemCasts, upAtPull, type Band, type StatTotem } from './totemStats.ts';

/** Windfury Totem's extra attacks, by rank. They show as damage of the player who got them. */
export const WINDFURY_HITS = [8516, 10608, 10610];
export const WINDFURY_TOTEM = 'Windfury Totem';
const WINDFURY_BUFF = { id: 10614, icon: 'spell_nature_windfury' };

/** The raid's hits stop for at least this long before the totem counts as down... */
const RAID_GAP_SEC = 10;
/** ...and for this many times their usual (median) gap, for a raid with few melee (by chance that long about once in 2,000 gaps)... */
const RAID_GAP_TIMES = 11;
/** ...while the player attacked this often: when nobody can hit the boss, the totem isn't missed. */
const GAP_ATTACKS = 8;
/**
 * This many attacks in a row without one of their own: out of the totem's range. A proc comes on 9 to 20% of the attacks
 * (off-hand swings, which can't, included), so by chance that's under 1 in 250.
 */
const OWN_GAP_ATTACKS = 60;
/** Fewer hits than this can come from another group's totem in passing. */
const MIN_HITS = 3;

/**
 * When a player had Windfury Totem, in seconds from the pull. All times are in seconds, in order. `raidHits`: Windfury
 * Totem's hits by anyone in the raid (WoW Forever's totems reach all of it). `ownHits`: the player's.
 * `attacks`: the player's melee attacks that landed.
 */
export function windfuryBands(raidHits: number[], ownHits: number[], attacks: number[], durationSec: number): Band[] {
  if (ownHits.length < MIN_HITS || !durationSec) return [];
  const between = (from: number, to: number) => attacks.filter((t) => t > from && t < to).length;
  const gapsOf = (hits: number[]): Band[] => [0, ...hits].map((t, i): Band => [t, hits[i] ?? durationSec]);
  const lengths = gapsOf(raidHits).map(([from, to]) => to - from).sort((a, b) => a - b);
  const longest = Math.max(RAID_GAP_SEC, RAID_GAP_TIMES * lengths[lengths.length >> 1]);
  const raidDown = gapsOf(raidHits).filter(([from, to]) => to - from > longest && between(from, to) >= GAP_ATTACKS);
  // Only the attacks made while the raid had it count towards being out of range.
  const inDown = ([from, to]: Band) => raidDown.reduce((s, [a, b]) => s + between(Math.max(a, from), Math.min(b, to)), 0);
  const down = joinBands([...raidDown, ...gapsOf(ownHits).filter((gap) => between(...gap) - inDown(gap) >= OWN_GAP_ATTACKS)]);
  const up: Band[] = [];
  let at = 0;
  for (const [from, to] of down) {
    if (from > at) up.push([at, from]);
    at = to;
  }
  if (at < durationSec) up.push([at, durationSec]);
  return up;
}

/** The buff row for it, for the page and the sims. Undefined for someone it never helped. */
export function windfuryUptime(bands: Band[], hits: number, durationSec: number): AuraUptime | undefined {
  if (!bands.length) return undefined;
  return { id: WINDFURY_BUFF.id, name: WINDFURY_TOTEM, icon: WINDFURY_BUFF.icon, uptimePct: Math.min(100, (100 * coveredLength(bands)) / durationSec), uses: hits, bands, fromShaman: true };
}

export type TotemElement = 'air' | 'earth' | 'water' | 'fire';
/** What each totem stands in for, and for how long it stands (WoWSims' spell data): only one per element and shaman. */
export const TOTEMS: Record<string, { element: TotemElement; sec?: number }> = {
  'Windfury Totem': { element: 'air' },
  'Grace of Air Totem': { element: 'air' },
  'Nature Resistance Totem': { element: 'air' },
  'Tranquil Air Totem': { element: 'air' },
  'Windwall Totem': { element: 'air' },
  'Sentry Totem': { element: 'air' },
  'Grounding Totem': { element: 'air', sec: 45 },
  'Strength of Earth Totem': { element: 'earth' },
  'Stoneskin Totem': { element: 'earth' },
  'Tremor Totem': { element: 'earth' },
  'Earthbind Totem': { element: 'earth', sec: 45 },
  'Stoneclaw Totem': { element: 'earth', sec: 15 },
  'Mana Spring Totem': { element: 'water' },
  'Healing Stream Totem': { element: 'water' },
  'Poison Cleansing Totem': { element: 'water' },
  'Disease Cleansing Totem': { element: 'water' },
  'Fire Resistance Totem': { element: 'water' },
  'Mana Tide Totem': { element: 'water', sec: 13 },
  'Searing Totem': { element: 'fire', sec: 55 },
  'Magma Totem': { element: 'fire', sec: 20 },
  'Fire Nova Totem': { element: 'fire', sec: 5 },
  'Flametongue Totem': { element: 'fire' },
  'Frost Resistance Totem': { element: 'fire' },
};
/** The others stand for 5 minutes. */
const TOTEM_SEC = 300;
/** Mana Tide's own Mana Spring (24854) is up for 24 s. */
const SHORT_RANKS: Record<number, number> = { 24854: 24 };
/**
 * Takes all of a shaman's totems down. Not Totemic Call (437009), which moves them: Magma Totem and Mana Spring tick on after
 * it, while Mana Spring stops at a Totemic Recall (36936).
 */
const RECALL = 'Totemic Recall';
const ELEMENTS = ['air', 'earth', 'water', 'fire'] as const;

/** A totem set down this soon after the pull belongs to it: nothing useful was standing in its place before. */
const AT_PULL_SEC = 15;

export interface TotemCasts {
  /** When each totem ("Tremor Totem") stood, by the casts in the log. */
  known: Map<string, Band[]>;
  /** How often each was cast in the fight. */
  uses: Map<string, number>;
  /** Per element, a shaman's time before their first cast in it, where the log says nothing. */
  unknown: Record<TotemElement, Band[]>;
}

/**
 * What the shamans' casts in the log say: a totem stands until the same shaman sets down another of its element, dies or
 * recalls it, or it runs out. Totems set down before the pull are never in it (103 casts in the 5 minutes before 19 kills,
 * all of them in an earlier pull), so until a shaman's first cast in an element it isn't known what stood.
 */
export function totemCastsOf(shamans: Pick<WclActor, 'id'>[], fight: Pick<WclFight, 'start_time' | 'end_time'>, events: WclEvent[]): TotemCasts {
  const durationSec = (fight.end_time - fight.start_time) / 1000;
  const inFight = ([from, to]: Band): Band => [Math.max(0, from), Math.min(durationSec, to)];
  const known = new Map<string, Band[]>();
  const uses = new Map<string, number>();
  const unknown: Record<TotemElement, Band[]> = { air: [], earth: [], water: [], fire: [] };
  const inOrder = events.filter((e) => e.timestamp >= fight.start_time && e.timestamp <= fight.end_time && (e.type === 'cast' || e.type === 'death')).sort((a, b) => a.timestamp - b.timestamp);
  for (const shaman of shamans) {
    const standing: Partial<Record<TotemElement, { totem: string; from: number; to: number }>> = {};
    const seen = new Set<TotemElement>();
    const takeDown = (element: TotemElement, at: number) => {
      const t = standing[element];
      if (t) known.set(t.totem, [...(known.get(t.totem) ?? []), inFight([t.from, Math.min(at, t.to)])]);
      delete standing[element];
    };
    for (const e of inOrder) {
      const at = (e.timestamp - fight.start_time) / 1000;
      const died = e.type === 'death' && e.targetID === shaman.id;
      const cast = e.type === 'cast' && e.sourceID === shaman.id && e.ability ? spellName(e.ability.guid, e.ability.name) : undefined;
      if (died || cast === RECALL) for (const el of ELEMENTS) takeDown(el, at);
      const info = cast ? TOTEMS[cast] : undefined;
      if (!info) continue;
      if (!seen.has(info.element)) {
        seen.add(info.element);
        if (at > AT_PULL_SEC) unknown[info.element].push([0, at]);
      }
      takeDown(info.element, at);
      standing[info.element] = { totem: cast!, from: at, to: at + (SHORT_RANKS[e.ability!.guid] ?? info.sec ?? TOTEM_SEC) };
      uses.set(cast!, (uses.get(cast!) ?? 0) + 1);
    }
    for (const el of ELEMENTS) {
      takeDown(el, durationSec);
      if (!seen.has(el)) unknown[el].push([0, durationSec]);
    }
  }
  for (const [totem, bands] of known) known.set(totem, joinBands(bands.filter(([a, b]) => b > a)));
  return { known, uses, unknown };
}

/** The strength and agility totems, and what each is when the log can't tell its rank: the trainers' best. */
export const STAT_TOTEMS: { name: StatTotem; icon: string; element: TotemElement }[] = [
  { name: 'Strength of Earth', icon: 'spell_nature_earthbindtotem', element: 'earth' },
  { name: 'Grace of Air', icon: 'spell_nature_invisibilitytotem', element: 'air' },
];

/** The totem's rank on this kill: the one cast in the log, else the trainers' best (all 57 casts on 42 kills were). */
export const totemRank = (totem: StatTotem, events: WclEvent[]) =>
  TOTEM_RANKS[totem].find((r) => events.some((e) => e.type === 'cast' && e.ability?.guid === r.cast)) ?? TOTEM_RANKS[totem][0];

/** Everyone's strength and agility at the pull, for upAtPull. */
export function pullStats(events: WclEvent[], players: WclActor[], start: number) {
  const icons = new Map(players.map((p) => [p.id, p.icon]));
  return events.filter((e) => isPullInfo(e, start) && icons.has(e.sourceID!)).map((e) => ({ icon: icons.get(e.sourceID!)!, ...(e as { strength?: number; agility?: number }) }));
}

/**
 * When Strength of Earth and Grace of Air were on the player (physical DPS only: they do nothing for a caster), from the
 * stats on their own casts and the raid's shamans', and everyone's at the pull. Where those say nothing, from the shamans'
 * casts, with the usual totem assumed until a shaman's first cast. `windfury`: when Windfury Totem was up (from its hits);
 * where no cast explains it, a shaman whose air totem isn't known had it.
 */
export function raidTotems(fights: WclFightsResponse, fight: WclFight, source: number, events: WclEvent[], windfury: Band[], wants: { physical: boolean }): AuraUptime[] {
  // A shaman's own totems are part of their own rotation (the sim drops them), not a raid buff.
  const there = fights.friendlies.filter((a) => a.fights.some((f) => f.id === fight.id));
  const shamans = there.filter((a) => a.id !== source && a.icon.startsWith('Shaman'));
  if (!shamans.length || !wants.physical) return [];
  const durationSec = (fight.end_time - fight.start_time) / 1000;
  const { known, uses, unknown } = totemCastsOf(shamans, fight, events);
  const casts = known.get(WINDFURY_TOTEM) ?? [];
  if (coveredLength([...casts, ...windfury]) - coveredLength(casts) > RAID_GAP_SEC) unknown.air.sort((a, b) => b[1] - a[1]).shift();
  const samples = new Map([...there.filter((a) => a.id === source), ...shamans].map((a) => [a, statSamples(events, a.id, fight.start_time)]));
  const pull = pullStats(events, there, fight.start_time);
  return STAT_TOTEMS.flatMap((u): AuraUptime[] => {
    const rank = totemRank(u.name, events);
    const shown = new Map([...samples].filter(([, s]) => s.length).map(([a, s]) => [a.id, totemCasts(u.name, s, a.icon, rank.stat)]));
    const raid = raidBands([...shown.values()], upAtPull(u.name, pull), durationSec);
    const own = [...samples].find(([a]) => a.id === source)?.[1] ?? [];
    const guessed = raid ? [] : unknown[u.element];
    const bands = raid ? playerBands(shown.get(source) ?? [], own, raid, durationSec) : joinBands([...(known.get(`${u.name} Totem`) ?? []), ...guessed].filter(([a, b]) => b > a));
    if (!bands.length) return [];
    return [
      {
        id: rank.buff,
        name: u.name,
        icon: u.icon,
        uptimePct: Math.min(100, durationSec ? (100 * coveredLength(bands)) / durationSec : 100),
        uses: uses.get(`${u.name} Totem`) ?? 0,
        bands,
        fromShaman: true,
        ...(guessed.length ? { assumed: true } : {}),
      },
    ];
  });
}
