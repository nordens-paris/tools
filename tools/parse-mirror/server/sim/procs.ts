// Proc luck: trinkets, weapon enchants and set bonuses that proc on hit or cast were up more or
// less in the log than the sim expects. Their stats, weighted by the uptime difference, go back
// into a sim to see what that luck was worth.
import { aliveSec } from '../../shared/death.ts';
import type { LuckSummary } from '../../shared/types.ts';
import type { PlayerFightRaw } from '../analysis/collect.ts';
import { loadJson, spellName } from '../data/db.ts';
import type { SimPlayerMetrics } from './runner.ts';

type Stats = Record<string, number>;

// Item and enchant procs (Crusader included) come from the WoWSims database (scripts/extract-wowsims-data.mjs),
// with WoW Forever stat indexes. Set bonus procs aren't in it; none are known for Forever yet.
const EXTRA: Record<number, { item: string; stats: Stats }> = {};

let table: Record<number, { item: string; stats: Stats }> | undefined;
function procTable() {
  table ??= { ...loadJson<Record<number, { item: string; stats: Stats }>>('procs.json'), ...EXTRA };
  return table;
}

export interface ProcLuck {
  procs: LuckSummary['procs'];
  /** Stats to add to the sim (WoWSims index -> value) to give it the player's proc luck. */
  bonusStats: Record<number, number>;
}

/** Proc uptimes in the log vs the sim, for procs both of them track. The log's are of the time the player was alive. */
export function procLuck(raw: PlayerFightRaw, sim: SimPlayerMetrics): ProcLuck {
  const known = procTable();
  const dur = raw.fight.durationSec;
  const alive = aliveSec(raw.fight);
  // Two copies of a proc (Mongoose on both weapons) are separate auras in the sim but merge into
  // one buff in the log in a way we can't undo, so those are left out.
  const simUptimes = new Map<number, number[]>();
  for (const a of sim.auras) {
    const id = a.id.spellId;
    if (!id || !known[id] || !a.uptimeSecondsAvg) continue;
    simUptimes.set(id, [...(simUptimes.get(id) ?? []), Math.min(1, a.uptimeSecondsAvg / dur)]);
  }
  const procs: LuckSummary['procs'] = [];
  const bonusStats: Record<number, number> = {};
  for (const [id, ups] of simUptimes) {
    const logged = raw.fight.buffs.find((b) => b.id === id);
    if (!logged || ups.length !== 1) continue;
    const expected = ups[0] * 100;
    const uptimePct = alive > 0 ? Math.min(100, (logged.uptimePct * dur) / alive) : 0;
    const diff = uptimePct - expected;
    procs.push({ name: spellName(id, logged.name), item: known[id].item, uptimePct, expectedUptimePct: expected });
    for (const [stat, value] of Object.entries(known[id].stats)) {
      bonusStats[Number(stat)] = (bonusStats[Number(stat)] ?? 0) + (value * diff) / 100;
    }
  }
  return { procs: procs.sort((a, b) => Math.abs(b.uptimePct - b.expectedUptimePct) - Math.abs(a.uptimePct - a.expectedUptimePct)), bonusStats };
}
