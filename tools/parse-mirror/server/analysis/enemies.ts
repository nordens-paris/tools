// Which enemy a hit landed on. The log numbers the enemies of one kind, but on the Council of Thorns two living Treants can
// have the same number: one Consecration tick hits "Treant 2" twice, yards apart, at 33,417 and at 33,639 health. On 22
// Council kills that was up to 28% of the hits on them, on Onyxia and Bandalar none.
import type { WclEvent } from '../wcl/types.ts';

/** Further apart than this (hundredths of a yard) at one instant is two enemies. */
const APART = 50;
/** More health than at the last hit by up to this share of its maximum is still the same enemy: hits of one instant aren't in order. */
const HEALED = 0.02;
/** A killing blow and its death event come within this. */
const SAME_DEATH_MS = 500;

/** The number the log gives an enemy. */
export const enemyNumber = (e: WclEvent) => `${e.targetID}.${Number(e.targetInstance ?? 0)}`;

interface Seen {
  n: number;
  hp: number;
  last: WclEvent;
}

/** One spell hitting one number twice at one instant, in two places: two enemies. */
const isOther = (a: WclEvent, b: WclEvent) =>
  a.timestamp === b.timestamp && a.ability?.guid === b.ability?.guid && a.x !== undefined && b.x !== undefined && Math.hypot(Number(a.x) - Number(b.x), Number(a.y) - Number(b.y)) > APART;

/**
 * Each damage event's enemy: its number, with "#2" and so on for others that had the same one. Two are known to be there
 * once a spell hits both at one instant; from then on their health tells them apart. A jump back to full health alone
 * isn't another enemy: Treants get healed. A death ends the one with the least health, so what stands up again under its
 * number (Treants do, 1 to 6 seconds later) is another too.
 */
export function enemiesHit(damageEvents: WclEvent[], deaths: WclEvent[] = []): Map<WclEvent, string> {
  const out = new Map<WclEvent, string>();
  const byNumber = new Map<string, { of: number; alive: Seen[]; killedAt: number }>();
  const isDeath = (e: WclEvent) => e.type === 'death';
  const lowest = (of: Seen[]) => of.reduce((a, b) => (b.hp < a.hp ? b : a));
  // A death after the hits of its moment.
  const events = [...damageEvents.filter((e) => e.type === 'damage'), ...deaths.filter(isDeath)].sort((a, b) => a.timestamp - b.timestamp || Number(isDeath(a)) - Number(isDeath(b)));
  for (const e of events) {
    if (e.targetID === undefined) continue;
    const number = enemyNumber(e);
    let same = byNumber.get(number);
    if (!same) byNumber.set(number, (same = { of: 0, alive: [], killedAt: -Infinity }));
    const { alive } = same;
    if (isDeath(e)) {
      if (e.timestamp - same.killedAt > SAME_DEATH_MS && alive.length) alive.splice(alive.indexOf(lowest(alive)), 1);
      continue;
    }
    // The health and place are the target's when resourceActor is 2.
    const hp = e.resourceActor === 2 && typeof e.hitPoints === 'number' ? e.hitPoints : undefined;
    const could = hp === undefined ? alive : alive.filter((s) => !isOther(s.last, e));
    let one: Seen | undefined;
    if (could.length) {
      // The one whose health was just above it, or else the one that was healed the least.
      const above = hp === undefined ? could : could.filter((s) => s.hp >= hp - HEALED * Number(e.maxHitPoints ?? 0));
      one = above.length ? lowest(above) : could.reduce((a, b) => (b.hp > a.hp ? b : a));
    }
    if (!one) alive.push((one = { n: ++same.of, hp: Infinity, last: e }));
    one.hp = hp ?? one.hp;
    one.last = e;
    out.set(e, one.n > 1 ? `${number}#${one.n}` : number);
    if (hp === 0) {
      alive.splice(alive.indexOf(one), 1);
      same.killedAt = e.timestamp;
    }
  }
  return out;
}
