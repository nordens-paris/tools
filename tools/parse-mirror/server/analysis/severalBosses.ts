// Fights with several bosses (Khalith and Broodweaver Arrax, the Time-Lost Battalion, the Council of Thorns). The sim's
// boss is whichever of them the player did the most damage to of those they were hitting at the moment, and it gets a second
// target while they hit two at once, a third while they hit three. Cleaves and DoTs then do in the sim what they did in the
// kill. Each has the armor and the raid's debuffs of the boss it stands for, which often differ: on the Council some raids put
// Sunder Armor on every boss, others on one.
import type { DamageWindow } from '../../shared/types.ts';
import type { SimAdd } from './adds.ts';
import type { WclEvent } from '../wcl/types.ts';
import { coveredLength, joinBands } from './auraSlots.ts';

type Band = [number, number];

/** Without a hit on a boss for longer than this, the player was away from it. */
const GAP_MS = 20_000;
/** A boss with less of the player's damage on the bosses than this wasn't one they fought. */
const MIN_BOSS_SHARE = 0.03;
/** Two bosses at once for a shorter time than this aren't worth a target in the sim. */
const MIN_TOGETHER_MS = 5000;
/** A last hit this close to the fight's end means the boss was still up then. */
const AT_END_MS = 3000;
/** A debuff on a second boss for this share of the time the player hit it counts as up, and below it as not: as minUptime in sim/environment.ts. */
const MIN_UP = 0.4;
/** Armor over armor plus this is what it takes off a level 60's physical damage. */
const ARMOR_K = 5500;

/** A stretch of the kill (ms) and the bosses the player was hitting in it, the one with most of their damage first. */
export interface BossTurn {
  from: number;
  to: number;
  /** By actor and instance ("12.0"). */
  bosses: string[];
}

const keyOf = (e: WclEvent) => `${e.targetID}.${Number(e.targetInstance ?? 0)}`;
const amountOf = (e: WclEvent) => Number(e.amount ?? 0) + Number(e.absorbed ?? 0);
const actorOf = (key: string) => Number(key.split('.')[0]);
const hitsOnBosses = (events: WclEvent[], bosses: Set<number>) => events.filter((e) => e.type === 'damage' && e.targetID !== undefined && bosses.has(e.targetID) && !e.targetIsFriendly);

export function bossTurns(opts: { damageEvents: WclEvent[]; bosses: Set<number>; start: number; end: number }): BossTurn[] {
  const { start, end } = opts;
  const byBoss = new Map<string, { hits: number[]; damage: number }>();
  for (const e of hitsOnBosses(opts.damageEvents, opts.bosses)) {
    const row = byBoss.get(keyOf(e)) ?? { hits: [], damage: 0 };
    byBoss.set(keyOf(e), row);
    row.hits.push(e.timestamp);
    row.damage += amountOf(e);
  }
  const total = [...byBoss.values()].reduce((s, b) => s + b.damage, 0);
  const fought = [...byBoss].filter(([, b]) => b.damage >= MIN_BOSS_SHARE * total).sort((a, b) => b[1].damage - a[1].damage);
  const stretches = fought.map(([key, { hits }]) => {
    const bands: Band[] = [];
    for (const t of hits.sort((a, b) => a - b)) {
      const last = bands.at(-1);
      if (last && t - last[1] <= GAP_MS) last[1] = t;
      else bands.push([t, t]);
    }
    if (bands.length && bands.at(-1)![1] >= end - AT_END_MS) bands.at(-1)![1] = end;
    return { key, bands };
  });
  const cuts = [...new Set(stretches.flatMap((s) => s.bands.flat()))].map((t) => Math.max(start, t)).sort((a, b) => a - b);
  return cuts.slice(1).flatMap((to, i) => {
    const from = cuts[i];
    const up = stretches.filter((s) => s.bands.some(([a, b]) => a <= from && b >= to)).map((s) => s.key);
    return up.length && to > from ? [{ from, to, bosses: up }] : [];
  });
}

/** Hits on an immune boss do 1 damage, a crit 2. */
const IMMUNE_HIT = 2;
/** How long the other boss stays after the player's last hit on it. */
const AFTER_LAST_HIT_MS = 1000;

/**
 * The turns where two bosses can't be damaged at the same time (Gharalis and Kathris): the sim's boss is `main` all kill, and the
 * other is there as well while `main` can't be damaged (`windows`), from the player's first hit on it to their last.
 */
export function phaseTurns(opts: { damageEvents: WclEvent[]; main: Set<number>; others: Set<number>; windows: DamageWindow[]; start: number; end: number }): BossTurn[] {
  const { start, end } = opts;
  const first = hitsOnBosses(opts.damageEvents, opts.main)[0];
  if (!first) return [];
  const main = keyOf(first);
  const hits = hitsOnBosses(opts.damageEvents, opts.others).filter((e) => amountOf(e) > IMMUNE_HIT);
  const out: BossTurn[] = [];
  let at = start;
  const until = (to: number, bosses: string[]) => {
    if (to > at) out.push({ from: at, to, bosses });
    at = Math.max(at, to);
  };
  for (const w of opts.windows.filter((x) => x.multiplier === 0)) {
    const [from, to] = [start + w.from * 1000, Math.min(end, start + w.to * 1000)];
    const on = hits.filter((e) => e.timestamp >= from && e.timestamp <= to).sort((a, b) => a.timestamp - b.timestamp);
    if (!on.length) continue;
    const last = on.at(-1)!.timestamp;
    until(on[0].timestamp, [main]);
    until(last >= to - AT_END_MS ? to : last + AFTER_LAST_HIT_MS, [main, keyOf(on[0])]);
  }
  until(end, [main]);
  return out;
}

/** When the raid's debuffs were on each boss (ms), by actor and spell ID, from their applied and removed events. */
export function debuffsPerBoss(events: WclEvent[], start: number, end: number): Map<number, Map<number, Band[]>> {
  const out = new Map<number, Map<number, Band[]>>();
  for (const e of [...events].sort((a, b) => a.timestamp - b.timestamp)) {
    if (e.targetID === undefined || !e.ability || (e.type !== 'applydebuff' && e.type !== 'removedebuff')) continue;
    const boss = out.get(e.targetID) ?? new Map<number, Band[]>();
    out.set(e.targetID, boss);
    const bands = boss.get(e.ability.guid) ?? [];
    boss.set(e.ability.guid, bands);
    const last = bands.at(-1);
    if (e.type === 'applydebuff') bands.push([e.timestamp, end]);
    // Gone without having come: it was on before the pull.
    else if (last) last[1] = Math.min(last[1], e.timestamp);
    else bands.push([start, e.timestamp]);
  }
  return out;
}

const cut = (bands: Band[], from: number, to: number) => bands.map(([a, b]): Band => [Math.max(a, from), Math.min(b, to)]).filter(([a, b]) => b > a);

/**
 * When each debuff was on the boss the sim's boss stands for (ms), by spell ID. Between two bosses it's still the last
 * one, and before the first hit the first.
 */
export function mainBossDebuffs(turns: BossTurn[], perBoss: Map<number, Map<number, Band[]>>, start: number, end: number): Map<number, Band[]> {
  const out = new Map<number, Band[]>();
  for (const id of new Set([...perBoss.values()].flatMap((m) => [...m.keys()])))
    out.set(
      id,
      joinBands(turns.flatMap((t, i) => cut(perBoss.get(actorOf(t.bosses[0]))?.get(id) ?? [], i ? t.from : start, turns[i + 1]?.from ?? end))),
    );
  return out;
}

/** The armor of the boss the sim's boss stands for, before debuffs: the bosses' own, by how long each was it. */
export function mainBossArmor(turns: BossTurn[], armorOf: (actor: number) => number): number | undefined {
  const time = turns.reduce((s, t) => s + t.to - t.from, 0);
  return time ? Math.round(turns.reduce((s, t) => s + armorOf(actorOf(t.bosses[0])) * (t.to - t.from), 0) / time) : undefined;
}

const sec = (ms: number) => Math.round(ms / 100) / 10;

/**
 * The bosses after the first, as more targets for the sim. `perBoss`: the raid's debuffs on each (debuffsPerBoss). The
 * armor is measured: every hit in the log has what its target had at that moment, debuffs taken off.
 */
export function secondBosses(opts: { damageEvents: WclEvent[]; bosses: Set<number>; start: number; end: number; turns?: BossTurn[]; perBoss?: Map<number, Map<number, Band[]>> }): SimAdd[] {
  const { start, end } = opts;
  const turns = opts.turns ?? bossTurns(opts);
  const hits = hitsOnBosses(opts.damageEvents, opts.bosses).filter((e) => e.resourceActor === 2 && typeof e.armor === 'number');
  const out: SimAdd[] = [];
  const most = Math.max(0, ...turns.map((t) => t.bosses.length));
  for (let place = 1; place < most; place++) {
    const runs: BossTurn[][] = [];
    for (const t of turns) {
      if (t.bosses.length <= place) continue;
      const last = runs.at(-1);
      if (last && last.at(-1)!.to === t.from) last.push(t);
      else runs.push([t]);
    }
    const kept = runs.filter((run) => run.at(-1)!.to - run[0].from >= MIN_TOGETHER_MS);
    // One target in the sim for all of them, so one armor and one set of debuffs.
    const all = kept.flat();
    const time = all.reduce((s, t) => s + t.to - t.from, 0);
    // What gets through on average, back to one armor.
    const through = hits.filter((e) => all.some((t) => e.timestamp >= t.from && e.timestamp <= t.to && t.bosses[place] === keyOf(e))).map((e) => ARMOR_K / (ARMOR_K + Math.max(0, Number(e.armor))));
    const armor = through.length ? Math.round((ARMOR_K * through.length) / through.reduce((s, x) => s + x, 0) - ARMOR_K) : undefined;
    const up = new Map<number, number>();
    for (const t of all)
      for (const [id, bands] of opts.perBoss?.get(actorOf(t.bosses[place])) ?? []) up.set(id, (up.get(id) ?? 0) + coveredLength(cut(bands, t.from, t.to)));
    const debuffs = [...up].filter(([, ms]) => ms >= MIN_UP * time).map(([id]) => id).sort((a, b) => a - b);
    for (const run of kept) {
      const [from, to] = [run[0].from, run.at(-1)!.to];
      out.push({
        name: `Boss ${place + 1}`,
        boss: true,
        spawnSec: sec(Math.max(0, from - start)),
        ...(to < end ? { diesSec: sec(to - start) } : {}),
        ...(armor !== undefined ? { armor } : {}),
        ...(debuffs.length ? { debuffs } : {}),
      });
    }
  }
  return out.sort((a, b) => a.spawnSec - b.spawnSec);
}
