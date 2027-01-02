// The raid nights behind a character's parses, so every boss on the progress page shares one row of dates.
import { median } from '../../server/analysis/stats.ts';
import type { ProgressSummary } from '../../shared/types.ts';

type Kill = ProgressSummary['bosses'][number]['kills'][number];
/** Kills further apart than this are from two nights. */
const SAME_NIGHT_MS = 12 * 60 * 60_000;

export interface RaidNight {
  /** The night's first kill, epoch ms. */
  startTime: number;
  kills: Kill[];
  /** The median of the night's parses. */
  median: number;
}

/** Every night with a ranked kill, oldest first. */
export function raidNights(bosses: ProgressSummary['bosses']): RaidNight[] {
  const nights: Kill[][] = [];
  for (const k of bosses.flatMap((b) => b.kills).sort((a, b) => a.startTime - b.startTime)) {
    const last = nights.at(-1);
    if (last && k.startTime - last.at(-1)!.startTime < SAME_NIGHT_MS) last.push(k);
    else nights.push([k]);
  }
  return nights.map((kills) => ({ startTime: kills[0].startTime, kills, median: median(kills.map((k) => k.percentile)) }));
}

/** Which nights get their date written when `fit` dates have room: evenly spread, and always the latest. */
export const datedNights = (count: number, fit: number) => {
  const every = Math.max(1, Math.ceil(count / Math.max(1, fit)));
  return Array.from({ length: count }, (_, i) => i).filter((i) => (count - 1 - i) % every === 0);
};
