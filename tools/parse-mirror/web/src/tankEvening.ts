// What a tank's kills of one raid have in common, from the comparisons already on this page: a habit shows over an
// evening, not on one kill.
import { median } from '../../server/analysis/stats.ts';
import { MIN_PEERS } from '../../shared/tankPeers.ts';
import type { TankAnalysis, TankMetrics } from '../../shared/types.ts';

export interface Habit {
  key: string;
  label: string;
  /** The bosses it showed on, of the kills where it could be compared. */
  on: string[];
  of: number;
}
export interface Evening {
  opened: number;
  habits: Habit[];
}

/** A share this far behind the peers' median counts, as in the findings (server/analysis/tank/compare.ts SHARE_GAP). */
const SHARE_GAP = 0.15;

/** Undefined with fewer than two compared kills: one is no pattern. */
export function eveningOf(analyses: TankAnalysis[]): Evening | undefined {
  // Each boss once, in the order they were killed.
  const kills = [...new Map(analyses.map((a) => [a.fight, a])).values()].sort((a, b) => a.fight - b.fight);
  if (kills.length < 2) return undefined;
  const mitigation = kills[0].you.mitigation[0]?.name ?? kills.find((a) => a.you.mitigation[0])?.you.mitigation[0].name ?? 'Mitigation';
  // Whether it showed on a kill; undefined when that kill can't tell.
  const against = (a: TankAnalysis, get: (t: TankMetrics) => number | undefined, behind: (you: number, peers: number) => boolean) => {
    const you = get(a.you);
    const peers = a.peers.filter((p) => !p.peer.otherTarget).flatMap((p) => get(p) ?? []);
    return you === undefined || peers.length < MIN_PEERS ? undefined : behind(you, median(peers));
  };
  const checks: { key: string; label: string; on: (a: TankAnalysis) => boolean | undefined }[] = [
    { key: 'coverage', label: `${mitigation} below your peers`, on: (a) => against(a, (t) => t.mitigation[0]?.swingsCovered, (y, p) => y < p - SHARE_GAP) },
    { key: 'ready', label: `${mitigation} down though ready, more than your peers`, on: (a) => against(a, (t) => t.mitigation[0]?.ready, (y, p) => y > p + SHARE_GAP) },
    { key: 'execute', label: 'Execute never cast, though the peers did', on: (a) => against(a, (t) => (t.className === 'Warrior' && t.casts ? (t.casts.find((c) => c.name === 'Execute')?.perMin ?? 0) : undefined), (y, p) => y === 0 && p >= 1) },
    { key: 'gcds', label: 'Fewer global cooldowns used than the peers', on: (a) => against(a, (t) => t.gcdShare, (y, p) => y < p - 0.1) },
    { key: 'threat', label: 'Threat on your target under 75% of the peers’', on: (a) => against(a, (t) => t.threat.onTanked, (y, p) => y < p * 0.75) },
    // As the findings do: not when the boss came to them late as an off-tank.
    { key: 'opener', label: 'Two or more fewer global cooldowns in the opener', on: (a) => (a.you.role === 'off' ? undefined : against(a, (t) => t.opener.gcds, (y, p) => y <= p - 2)) },
  ];
  const habits = checks
    .map(({ key, label, on }) => {
      const told = kills.map((a) => ({ boss: a.encounter.name, on: on(a) })).filter((x) => x.on !== undefined);
      return { key, label, on: told.filter((x) => x.on).map((x) => x.boss), of: told.length };
    })
    .filter((h) => h.on.length >= 2)
    .sort((a, b) => b.on.length / b.of - a.on.length / a.of || b.on.length - a.on.length);
  return { opened: kills.length, habits };
}
