export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** A count from a kill of `sec` as it would be on one of `yourSec`, in whole ones. */
export const forLength = (count: number, sec: number, yourSec: number) => (sec ? Math.round((count * yourSec) / sec) : count);

/** Something counted over a number of tries: swings avoided, drops answered. */
export interface Tries {
  hits: number;
  of: number;
}

/** Fewer tries than this say nothing as a share: one drop is 0% or 100%. */
const MIN_TRIES = 3;

/**
 * Your share next to the peers', all their tries together: on a short kill each of them has only a few, and the median
 * of 0%, 100% and 33% says nothing. `luck`: how far apart luck alone puts two such shares, 9 times of 10 (1.64 standard
 * errors, from the share over everyone's tries).
 */
export function shareAgainst(you: Tries, peers: Tries[]): { you: number | null; peers: (number | null)[]; pooled: number | null; luck: number } {
  const hits = peers.reduce((s, p) => s + p.hits, 0);
  const of = peers.reduce((s, p) => s + p.of, 0);
  const p = you.of + of ? (you.hits + hits) / (you.of + of) : 0;
  return {
    you: you.of ? you.hits / you.of : null,
    peers: peers.map((x) => (x.of >= MIN_TRIES ? x.hits / x.of : null)),
    pooled: of ? hits / of : null,
    luck: you.of && of ? 1.64 * Math.sqrt(p * (1 - p) * (1 / you.of + 1 / of)) : 0,
  };
}

export function mostCommon<T>(values: T[], key: (v: T) => string = String): T | undefined {
  const counts = new Map<string, { value: T; count: number }>();
  for (const v of values) {
    const k = key(v);
    const entry = counts.get(k);
    if (entry) entry.count++;
    else counts.set(k, { value: v, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0]?.value;
}

/** Seconds as "1:27". */
export const fmtClock = (sec: number) => {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
