// Boss debuffs as a player's sims need them: how much of the time the player was on the boss each one was up on it.
import { coveredLength } from './auraSlots.ts';

type Band = [number, number];

/** Longer than this without a hit on the boss (DoTs and pets count) is time away from it: adds, or a boss out of reach. */
const AWAY_SEC = 8;
/** On the boss for less of the kill than this, the hits say too little: the whole kill counts. */
const MIN_ON_BOSS = 0.2;

/** When the player was on the boss, from the times of their hits on it (seconds from the pull). */
export function onBossBands(hits: number[], durationSec: number): Band[] {
  const bands: Band[] = [];
  for (const t of [...hits].sort((a, b) => a - b)) {
    const last = bands.at(-1);
    if (last && t - last[1] <= AWAY_SEC) last[1] = t;
    else bands.push([t, t]);
  }
  // The run in at the pull and the last cast aren't time away.
  if (bands.length && bands[0][0] <= AWAY_SEC) bands[0][0] = 0;
  if (bands.length && durationSec - bands.at(-1)![1] <= AWAY_SEC) bands.at(-1)![1] = durationSec;
  return coveredLength(bands) >= MIN_ON_BOSS * durationSec ? bands : [[0, durationSec]];
}

/**
 * A debuff's bands with the time away from the boss cut out and the rest stretched over the whole kill, which the sim
 * spends on the boss. Debuffs keep their place next to each other, so what was up together stays together.
 */
export function onBossTime(bands: Band[], onBoss: Band[], durationSec: number): Band[] {
  const total = coveredLength(onBoss);
  if (!total) return [];
  const at = (t: number) => (onBoss.reduce((s, [a, b]) => s + Math.min(Math.max(t - a, 0), b - a), 0) / total) * durationSec;
  return bands.map(([a, b]): Band => [at(a), at(b)]).filter(([a, b]) => b > a);
}
