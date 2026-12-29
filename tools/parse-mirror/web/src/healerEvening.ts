// What a healer's kills of one raid have in common, from the advice on the comparisons already opened: a habit shows over
// an evening, not on one kill.
import type { HealerAnalysis } from '../../shared/types.ts';
import type { Evening } from './tankEvening.ts';

/** Fewer peers than this and a kill has no advice (server/analysis/healer/compare.ts MIN_PEERS). */
const MIN_PEERS = 3;

/** Undefined with fewer than two compared kills: one is no pattern. */
export function healerEveningOf(analyses: HealerAnalysis[]): Evening | undefined {
  // Each boss once, in the order they were killed.
  const kills = [...new Map(analyses.map((a) => [a.fight, a])).values()].filter((a) => a.kill && a.peers.length >= MIN_PEERS).sort((a, b) => a.fight - b.fight);
  if (kills.length < 2) return undefined;
  const on = new Map<string, string[]>();
  for (const a of kills) for (const habit of new Set(a.findings.flatMap((f) => f.habit ?? []))) on.set(habit, [...(on.get(habit) ?? []), a.encounter.name]);
  const habits = [...on]
    .filter(([, bosses]) => bosses.length >= 2)
    .sort((a, b) => b[1].length - a[1].length)
    .map(([label, bosses]) => ({ key: label, label, on: bosses, of: kills.length }));
  return { opened: kills.length, habits };
}
