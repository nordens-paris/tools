// What the hits a rage class took gave them: rage, and a warrior's Enrage. Nothing attacks the player in a DPS sim, so
// their sims get both from the log, at the same times (wowsims-patches/logged-hits.patch).
import type { WclEvent } from '../wcl/types.ts';

/** One entry of WoWSims' Player.loggedHits: rage from a hit, or an Enrage that started. */
export interface LoggedHit {
  atSec: number;
  rage?: number;
  /** How long an Enrage that started here was up, and whether a crit started it (a stronger one). */
  enrageSec?: number;
  enrageCrit?: boolean;
}

/** Damage for 2.5 rage from a level 63 attacker (sim/core/rage.go, rageConversion(63)). */
const RAGE_CONVERSION_63 = 243.6;
/** What the game takes off for armor, whatever the player's own is (rage.go, damageTakenRageArmorReduction(63)). */
const ASSUMED_ARMOR = 0.4;
const MELEE = 1;
const CRIT = 2;
/** An Enrage's hit is in the log just before it, or in the same moment a little later. */
const ENRAGE_HIT_MS = [-600, 150] as const;

/**
 * Rage from one hit taken, by the sim's rules (sim/core/rage.go): a melee swing counts its damage before armor, and
 * everything else (Thorns, spells, special attacks) twice what it did. Rage bars in the logs agree: a Thorns hit gave
 * 1.25 times the plain 2.5 per 243.6 (median of 114 on Bandalar), with Berserker Rage up too, where the rule says 1.2.
 */
export function rageFromHit(e: WclEvent): number {
  const taken = Number(e.amount ?? 0) + Number(e.absorbed ?? 0) + Number(e.overkill ?? 0);
  if (taken <= 0) return 0;
  const counted = e.ability?.guid === MELEE ? Math.max(taken, Number(e.unmitigatedAmount ?? 0)) : 2 * taken;
  return (2.5 * (1 - ASSUMED_ARMOR) * counted) / RAGE_CONVERSION_63;
}

/** The hits the player took in the fight. */
export const hitsOn = (events: WclEvent[], source: number, start: number, end: number) =>
  events.filter((e) => e.type === 'damage' && e.targetID === source && e.ability && e.timestamp >= start && e.timestamp <= end);

/** Rage from hits taken, in all, and what gave the most of it. */
export function rageFromHits(hits: WclEvent[]): { total: number; main?: string } {
  const by = new Map<string, number>();
  for (const e of hits) by.set(e.ability!.name, (by.get(e.ability!.name) ?? 0) + rageFromHit(e));
  return { total: [...by.values()].reduce((s, x) => s + x, 0), main: [...by].sort((a, b) => b[1] - a[1])[0]?.[0] };
}

/**
 * The hits as the sim replays them, in order of time. Damage the player did to themselves is left out: the sim's own
 * sapper charge gives its rage there, and such damage starts no Enrage. `enrage`: when Enrage was up, from the log's buffs.
 */
export function loggedHits(hits: WclEvent[], enrage: { startTime: number; endTime: number }[], opts: { source: number; start: number }): LoggedHit[] {
  const sec = (ms: number) => Math.max(0, ms - opts.start) / 1000;
  const fromOthers = hits.filter((e) => e.sourceID !== opts.source);
  const rage = fromOthers.map((e) => ({ atSec: sec(e.timestamp), rage: Math.round(rageFromHit(e) * 100) / 100 }));
  const enrages = enrage.map((b) => ({
    atSec: sec(b.startTime),
    enrageSec: (b.endTime - Math.max(b.startTime, opts.start)) / 1000,
    ...(fromOthers.some((e) => e.hitType === CRIT && e.timestamp - b.startTime >= ENRAGE_HIT_MS[0] && e.timestamp - b.startTime <= ENRAGE_HIT_MS[1]) ? { enrageCrit: true } : {}),
  }));
  return [...rage.filter((h) => h.rage > 0), ...enrages.filter((h) => h.enrageSec > 0)].sort((a, b) => a.atSec - b.atSec);
}
