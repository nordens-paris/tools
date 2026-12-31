// When a boss takes more damage than usual, or none: from its own buffs in the log and from the player's hits on it.
// The sims fight the boss with the same windows (wowsims-patches/damage-windows.patch).
import type { DamageWindow, IdleGap } from '../../shared/types.ts';
import { BOSS_BREAKS, BOSS_FEARS, BOSS_PHASES } from '../game.ts';
import type { WclAura, WclEvent } from '../wcl/types.ts';
import type { SimAdd } from './adds.ts';
import type { BossHpPoint } from './gaps.ts';

/** The boss counts as out of reach for at least this long, else it's a slow swing or a cast. */
const MIN_AWAY_SEC = 4;
/** An out of reach phase isn't longer than this before a buff that ends it: a player who had stopped hitting the boss says nothing about it. */
const MAX_AWAY_SEC = 45;

/** Hits on an immune boss do 1 damage, a crit 2. */
const IMMUNE_HIT = 2;

const round = (sec: number) => Math.round(sec * 10) / 10;

/**
 * The boss's damage windows in a kill, in order of time, in seconds from the pull. `auras`: the enemies' own buffs with
 * their times. `hits`: the player's (and their pets') damage events, on everything. `bosses`: the one with the phases (BossPhases.npc),
 * or all of them.
 */
export function damageWindows(encounterId: number, auras: Pick<WclAura, 'guid' | 'bands'>[], hits: WclEvent[], bosses: Set<number>, start: number, end: number): DamageWindow[] {
  const phases = BOSS_PHASES[encounterId];
  if (!phases) return [];
  const sec = (ts: number) => round(Math.min(Math.max(0, ts - start), end - start) / 1000);
  const out: DamageWindow[] = phases.buffs.flatMap((b) =>
    auras
      .filter((a) => a.guid === b.id)
      .flatMap((a) => a.bands ?? [])
      .map((band) => ({ name: b.name, from: sec(band.startTime), to: sec(band.endTime), multiplier: b.multiplier, ...(b.speed ? { speed: b.speed } : {}) }))
      .filter((w) => w.to > w.from),
  );
  if (phases.awayUntil !== undefined) {
    // Hits on the boss do 1 damage, and the player goes for an add: from their last real hit to the buff that ends the
    // phase, or to the end of the kill.
    const back = auras.filter((a) => a.guid === phases.awayUntil!.buff).flatMap((a) => a.bands ?? []).map((b) => b.startTime).sort((a, b) => a - b);
    const damage = hits.filter((e) => e.type === 'damage' && !e.targetIsFriendly && e.targetID !== undefined).sort((a, b) => a.timestamp - b.timestamp);
    const real = damage.filter((e) => bosses.has(e.targetID!) && Number(e.amount ?? 0) + Number(e.absorbed ?? 0) > IMMUNE_HIT);
    let from = start;
    for (const until of [...back, end]) {
      const last = real.filter((e) => e.timestamp >= from && e.timestamp < until).at(-1)?.timestamp;
      const after = last === undefined ? [] : damage.filter((e) => e.timestamp > last && e.timestamp < until);
      if (last !== undefined && after.length >= 2 && until - last >= MIN_AWAY_SEC * 1000 && until - last <= MAX_AWAY_SEC * 1000)
        out.push({ name: phases.awayUntil.name, from: sec(last), to: sec(until), multiplier: 0 });
      from = until;
    }
    // Out of reach goes before anything else the boss has then.
    const away = out.filter((w) => w.multiplier === 0);
    for (const w of out) for (const a of away) if (w !== a && w.from < a.from && w.to > a.from && w.to <= a.to) w.to = a.from;
  }
  return out.sort((a, b) => a.from - b.from);
}

/** A time the player couldn't act, in seconds from the pull. */
export interface LostControl {
  /** The boss held everyone, pets too (BOSS_BREAKS), and nothing that stops a fear helps. */
  all?: true;
  from: number;
  to: number;
}

/** When a boss had the player feared (BOSS_FEARS), from the debuff's events on them. One a dispel or Tremor Totem ended is that short here too. */
export function lostControl(encounterId: number, events: WclEvent[], source: number, start: number, end: number): LostControl[] {
  const fears = BOSS_FEARS[encounterId];
  if (!fears) return [];
  const out: LostControl[] = [];
  let from: number | undefined;
  const close = (ts: number) => {
    if (from !== undefined && ts > from) out.push({ from: (from - start) / 1000, to: (ts - start) / 1000 });
    from = undefined;
  };
  for (const e of [...events].sort((a, b) => a.timestamp - b.timestamp)) {
    if (e.targetID !== source || e.timestamp < start || e.timestamp > end) continue;
    if (e.type === 'death') close(e.timestamp);
    if (!fears.includes(e.ability?.guid ?? 0)) continue;
    if (e.type === 'applydebuff') from ??= e.timestamp;
    else if (e.type === 'removedebuff') close(e.timestamp);
  }
  close(end);
  return out;
}

/**
 * When a boss kept the player from acting with nothing in the log to say so (BOSS_BREAKS): their own idle time in its breaks,
 * for as long as at least half of the players compared with were idle there too (`gaps`, once markSharedGaps has been over
 * them). Someone who kept casting loses nothing in their sim, and a break taken longer than the others' stays their own.
 */
export function bossBreaks(encounterId: number, gaps: Pick<IdleGap, 'start' | 'duration' | 'sharedSec'>[], bossHp: BossHpPoint[], durationSec: number): LostControl[] {
  const breaks = BOSS_BREAKS[encounterId];
  if (!breaks) return [];
  const from = [...(breaks.atSec ?? []), ...(breaks.atHp ?? []).flatMap((pct) => bossHp.find((p) => p.pct <= pct)?.t ?? [])];
  const spans = from.map((t) => ({ from: t, to: t + breaks.sec }));
  const isLast = (g: { start: number; duration: number }) => breaks.closingSec !== undefined && g.start >= durationSec - breaks.closingSec && g.start + g.duration >= durationSec - 1;
  return gaps
    .flatMap((g): LostControl[] => {
      const shared = Math.min(g.duration, g.sharedSec ?? 0);
      const inSpan = spans.find((s) => g.start < s.to && g.start + g.duration > s.from);
      if (shared <= 0 || !(inSpan || isLast(g))) return [];
      return [{ from: g.start, to: round(g.start + shared) }];
    })
    .sort((a, b) => a.from - b.from);
}

/** How long before the last hit on a boss who goes out of reach the player can have been on the add already. */
const ADD_LEAD_SEC = 1;

/**
 * An add that takes over while the boss can't be damaged stands in reach of an area hit the rest
 * of the kill too. With her up all that time a Fury sim cleaved, which none of the players did: so it's only there while
 * the boss isn't. Adds that came and went with the boss there stay as they are.
 */
export function addsInPhases(adds: SimAdd[], windows: DamageWindow[], durationSec: number): SimAdd[] {
  const away = windows.filter((w) => w.multiplier === 0);
  return adds
    .flatMap((add) => {
      const dies = add.diesSec ?? durationSec;
      const visits = away.map((w) => ({ from: Math.max(add.spawnSec, w.from - ADD_LEAD_SEC), to: Math.min(dies, w.to) })).filter((v) => v.to > v.from);
      if (!visits.length) return [add];
      return visits.map(({ from, to }): SimAdd => ({ name: add.name, ...(add.npc ? { npc: add.npc } : {}), spawnSec: round(from), ...(to < durationSec ? { diesSec: round(to) } : {}) }));
    })
    .sort((a, b) => a.spawnSec - b.spawnSec);
}

/** Below this health a target can be Executed. */
const EXECUTE_PCT = 20;
/** The time a health reading stands for, at most: a longer pause is time away from the target. */
const READING_SEC = 5;

/**
 * The share of the kill the player had a target under 20% health in front of them, for a fight where the first Execute
 * says nothing about the rest: the boss healed up again, or couldn't be damaged for a while (`addHp`, the adds' health,
 * counts then). The sim has its execute phase at the end of the kill, for as long. Undefined when the boss's health only
 * went down.
 */
export function executeShare(bossHp: BossHpPoint[], addHp: BossHpPoint[], windows: DamageWindow[], durationSec: number): number | undefined {
  if (!bossHp.length || !durationSec) return undefined;
  const away = windows.filter((w) => w.multiplier === 0);
  const isAway = (t: number) => away.some((w) => t >= w.from && t < w.to);
  const points = [...bossHp.filter((p) => !isAway(p.t)), ...addHp.filter((p) => isAway(p.t))].sort((a, b) => a.t - b.t);
  let low = 0;
  let highAfter = 0;
  points.forEach((p, i) => {
    const sec = Math.min(READING_SEC, (points[i + 1]?.t ?? durationSec) - p.t);
    if (p.pct < EXECUTE_PCT) low += sec;
    else if (low) highAfter += sec;
  });
  return highAfter < READING_SEC && !away.length ? undefined : low / durationSec;
}
