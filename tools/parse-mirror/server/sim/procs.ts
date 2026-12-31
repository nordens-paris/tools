// Proc luck: trinkets, weapon enchants and set bonuses that proc on hit or cast were up more or
// less in the log than the sim expects. Their stats, weighted by the uptime difference, go back
// into a sim to see what that luck was worth.
import { aliveSec } from '../../shared/death.ts';
import type { LuckSummary } from '../../shared/types.ts';
import type { PlayerFightRaw } from '../analysis/collect.ts';
import { loadJson, spellName } from '../data/db.ts';
import { talentRank } from '../data/talents.ts';
import type { SpecConfig } from '../specs/types.ts';
import { mergeByName, simRatesByName } from './luck.ts';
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

/** Fewer procs than this too many or too few aren't worth a sim. */
const MIN_PROCS_OFF = 1;

/**
 * Casts that are down to luck: the procs over or under what's expected. Extra procs count only as far as they were cast, as one that came
 * while the last was still up is lost.
 */
const castsFromLuck = (use: { casts: number }, got: number, expected: number) => Math.min(got - expected, Math.max(0, use.casts - expected));

export interface SpellProcLuck {
  rows: NonNullable<LuckSummary['spellProcs']>;
  /** The talent whose procs came more or less often than the sim expects by `share` of all it gives: the sim without it says what that is worth. */
  talent?: { name: string; share: number; row: number };
}

/**
 * Procs a spell is cast on (spec.procSpells), in the log and as many as the sim gives for the same ticks or hits: casting less of what
 * feeds them isn't bad luck. A mage's Heating Up comes from crits, whose luck is counted already, so it only gets the numbers.
 */
export function spellProcLuck(raw: PlayerFightRaw, spec: Pick<SpecConfig, 'className' | 'procSpells'>, sim: SimPlayerMetrics, iterations: number): SpellProcLuck {
  const rates = simRatesByName(sim);
  const outcomes = new Map(mergeByName(raw.outcomes).map((o) => [o.name, o]));
  const out: SpellProcLuck = { rows: [] };
  const casts = (name: string) => rates.get(name)?.casts ?? 0;
  for (const p of spec.procSpells ?? []) {
    const use = raw.fight.procs?.find((x) => x.spell === p.spell);
    if (!use) continue;
    const row = { name: p.name, spell: p.spell };
    const instead = [...p.instead].sort((a, b) => casts(b) - casts(a)).find((name) => casts(name) > 0);
    const luckyCasts = (got: number, expected: number) => (use.only && instead ? { casts: castsFromLuck(use, got, expected), instead } : {});
    if (p.ticks && talentRank(spec.className, raw.fight.talents, p.ticks.talent)) {
      const simTicks = p.fedBy.reduce((s, name) => s + (rates.get(name)?.ticks ?? 0), 0) / iterations;
      const simProcs = sim.auras.find((a) => a.id.spellId === p.aura)?.procsAvg ?? 0;
      if (!simTicks || !simProcs || !use.rolls) continue;
      const expected = (use.rolls * simProcs) / simTicks;
      const off = (use.got ?? 0) - expected;
      out.rows.push({ ...row, got: use.got ?? 0, expected, dps: 0, ...luckyCasts(use.got ?? 0, expected) });
      if (Math.abs(off) >= MIN_PROCS_OFF) out.talent = { name: p.ticks.talent, share: off / simProcs, row: out.rows.length - 1 };
    } else if (p.crits && use.only) {
      let [got, expected] = [0, 0];
      for (const name of p.fedBy) {
        const [o, r] = [outcomes.get(name), rates.get(name)];
        if (!o?.landed) continue;
        const sure = name === p.crits.sure ? o.landed : 0;
        got += o.crits + sure;
        // One the sim never casts: no luck either way.
        expected += (r?.landed ? (o.landed * r.crits) / r.landed : o.crits) + sure;
      }
      [got, expected] = [got / p.crits.stacks, expected / p.crits.stacks];
      if (got) out.rows.push({ ...row, got, expected, ...luckyCasts(got, expected) });
    }
  }
  return out;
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
