// When in a kill each ability's damage comes, from the logs. A player who died is held against the sim of the time they
// were alive, and a plain share of the kill isn't that: a warrior's Execute and most adds come late, so a Fury warrior
// has done under 40% of their damage halfway through Bandalar.
import type { WclEvent } from '../wcl/types.ts';

/** Per ability (named as in outcomesOf: "Melee", "Pet: Bite"), its damage in each of PARTS equal parts of the kill. */
export type DamagePace = Record<string, number[]>;

const PARTS = 20;
/** Fewer players than this say too little about the pace. */
const MIN_PLAYERS = 3;

/** `damageEvents`: the player's and their pets'. `aliases`: the spec's names for log abilities (spec.outcomeAliases). */
export function damagePace(damageEvents: WclEvent[], opts: { source: number; start: number; end: number; aliases?: Record<string, string> }): DamagePace {
  const { source, start, end, aliases = {} } = opts;
  const pace: DamagePace = {};
  for (const e of damageEvents) {
    if (e.type !== 'damage' || !e.ability || e.targetIsFriendly || e.timestamp < start || e.timestamp > end) continue;
    const base = e.ability.guid === 1 ? 'Melee' : e.ability.name;
    const name = e.sourceID === source ? (aliases[base] ?? base) : `Pet: ${base}`;
    const part = Math.min(PARTS - 1, Math.floor(((e.timestamp - start) / (end - start)) * PARTS));
    (pace[name] ??= Array<number>(PARTS).fill(0))[part] += Number(e.amount ?? 0) + Number(e.absorbed ?? 0);
  }
  return pace;
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

/** The share of some damage that came between two points of the kill (0-1). */
function shareBetween(parts: number[], from: number, to: number): number {
  const inside = parts.map((dmg, i) => dmg * Math.max(0, Math.min(to * PARTS, i + 1) - Math.max(from * PARTS, i)));
  return sum(inside) / sum(parts);
}

/**
 * The share of an ability's damage (or of all damage, without a name) that comes between two points of the kill (0-1):
 * the average of the players who used it, each counting the same. Too few of them, and it's their pace over all
 * damage; too few players at all, and it's the share of the time.
 */
export function paceShare(players: DamagePace[], from: number, to: number, ability?: string): number {
  const all = (p: DamagePace) => Object.values(p).reduce((s, parts) => s.map((x, i) => x + parts[i]), Array<number>(PARTS).fill(0));
  const used = players.map((p) => (ability === undefined ? all(p) : p[ability])).filter((parts) => parts && sum(parts) > 0);
  if (used.length >= MIN_PLAYERS) return sum(used.map((parts) => shareBetween(parts, from, to))) / used.length;
  return ability === undefined ? to - from : paceShare(players, from, to);
}
