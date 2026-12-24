// Battle Shout on one kill, player by player: when they had it, and how much of the rest a shout didn't reach them for.
//
// It's cast by hand and reaches only players near the warrior, so unlike the auras its gaps have a cause worth telling
// apart: nobody shouted, or someone did and a player was too far away. The log has no positions, but every shout gives
// each player it reaches an apply or a refresh, the warrior included, so a player alive without one was missed.
import type { WclActor, WclEvent, WclFight } from '../wcl/types.ts';
import { auraBands, merged } from './auraEvents.ts';

export const BATTLE_SHOUT_IDS = [11551, 25289];
/** How long a shout lasts in WoW Forever: 6 minutes, in the guild's logs. */
const SHOUT_MS = 360_000;
/** Events of one shout, and a buff and its owner's death, come this close together. */
const SAME_SHOUT_MS = 300;
const AT_DEATH_MS = 1500;

export interface ShoutsOnKill {
  /** How long each player had it, ms, by player id. */
  up: Map<number, number>;
  /** How long each player lacked it, alive, after a shout that missed them, ms. */
  outOfRange: Map<number, number>;
  /** The shouts that missed someone who then lacked it: when, and how many of the living players it reached. */
  missed: { atSec: number; reached: number; of: number }[];
}

/** `log`: the whole raid log's events (fetchRaidLog). `players`: who to count. `brought`: a warrior was on the kill. */
export function battleShoutOn(log: WclEvent[], f: WclFight, players: WclActor[], brought: boolean): ShoutsOnKill {
  const events = log.filter((e) => e.ability && BATTLE_SHOUT_IDS.includes(e.ability.guid) && e.targetID !== undefined).sort((a, b) => a.timestamp - b.timestamp);
  const onKill = (e: WclEvent) => e.timestamp >= f.start_time && e.timestamp <= f.end_time;
  const during = events.filter(onKill);
  const deaths = log.filter((e) => e.type === 'death' && !e.feign && onKill(e));
  const diedNear = (id: number, at: number) => deaths.some((d) => d.targetID === id && Math.abs(d.timestamp - at) <= AT_DEATH_MS);

  const shouts: { at: number; by?: number; reached: Set<number> }[] = [];
  for (const e of during) {
    if (e.type === 'removebuff') continue;
    const same = shouts.find((s) => s.by === e.sourceID && e.timestamp - s.at <= SAME_SHOUT_MS);
    if (same) same.reached.add(e.targetID!);
    else shouts.push({ at: e.timestamp, by: e.sourceID, reached: new Set([e.targetID!]) });
  }
  const ranOut = during.some((e) => e.type === 'removebuff' && !diedNear(e.targetID!, e.timestamp));

  /**
   * Whether a player without an event on the kill had it. Someone who had it at the pull and kept it logs nothing, so
   * they're taken to have had it, unless the rest of the log says otherwise.
   */
  const hadSilently = (id: number) => {
    if (!brought) return false;
    // A death takes it off, and the log shows that.
    if (deaths.some((d) => d.targetID === id)) return false;
    // Others got it or lost it on the kill, so this player's silence means something.
    if (!shouts.length && !ranOut) return true;
    const own = events.filter((e) => e.targetID === id);
    const last = own.filter((e) => e.timestamp < f.start_time).at(-1);
    if (last && last.type !== 'removebuff' && f.start_time - last.timestamp < SHOUT_MS) return true;
    // Shouts between fights aren't always logged, but a refresh or removal soon after shows it was still on.
    const next = own.find((e) => e.timestamp > f.end_time);
    return !!next && next.type !== 'applybuff' && next.timestamp - f.end_time < SHOUT_MS;
  };

  const up = new Map<number, number>();
  const outOfRange = new Map<number, number>();
  const missed = new Set<(typeof shouts)[number]>();
  for (const { id } of players) {
    const own = during.filter((e) => e.targetID === id);
    const bands = own.length ? merged(auraBands(own, f.start_time, f.end_time)) : hadSilently(id) ? [[f.start_time, f.end_time] as [number, number]] : [];
    up.set(id, bands.reduce((s, [from, to]) => s + to - from, 0));
    let lost = 0;
    // Every stretch without it, up to the player's death.
    const edges = [f.start_time, ...bands.flat(), f.end_time];
    for (let i = 0; i < edges.length; i += 2) {
      const [from, to] = [edges[i], edges[i + 1]];
      const died = deaths.find((d) => d.targetID === id && d.timestamp >= from - AT_DEATH_MS && d.timestamp <= to);
      const until = died ? Math.max(from, Math.min(to, died.timestamp)) : to;
      const shout = shouts.find((s) => !s.reached.has(id) && s.at < until && s.at + SHOUT_MS > from);
      if (!shout || until <= from) continue;
      // Lost at the death itself: the shout isn't to blame.
      if (diedNear(id, from) && from > f.start_time) continue;
      const ms = until - Math.max(from, shout.at);
      if (ms <= SAME_SHOUT_MS) continue;
      lost += ms;
      missed.add(shout);
    }
    if (lost) outOfRange.set(id, lost);
  }

  const alive = (id: number, at: number) => {
    const died = deaths.findLast((d) => d.targetID === id && d.timestamp < at);
    return !died || during.some((e) => e.targetID === id && e.type !== 'removebuff' && e.timestamp > died.timestamp && e.timestamp <= at + SAME_SHOUT_MS);
  };
  return {
    up,
    outOfRange,
    missed: shouts
      .filter((s) => missed.has(s))
      .map((s) => {
        const there = players.filter((p) => s.reached.has(p.id) || alive(p.id, s.at));
        return { atSec: (s.at - f.start_time) / 1000, reached: there.filter((p) => s.reached.has(p.id)).length, of: there.length };
      }),
  };
}
