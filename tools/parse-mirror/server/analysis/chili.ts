// Dragonbreath Chili before its hotfix: its fire most likely took the eater's spell power. On a paladin or an Enhancement shaman a
// breath did 450-770 a target until 20 December 2026 (21 kills), and 64-75 from the 23rd on (8 kills), as on everyone else.
import type { WclEvent } from '../wcl/types.ts';
import { median } from './stats.ts';

const CHILI_FIRE = 15851;
/** A breath's plain hit now, and the least that can only be the old one: melee without spell power did up to about 120 even then. */
const HIT_NOW = 70;
const OLD_HIT = 150;

/** The damage of a player's Chili that it wouldn't do any more. Read from its own hits, so no date is needed. */
export function oldChiliDamage(damageEvents: WclEvent[], source: number): number {
  const hits = damageEvents.filter((e) => e.type === 'damage' && e.ability?.guid === CHILI_FIRE && e.sourceID === source && !e.targetIsFriendly);
  const plain = hits.filter((e) => (e.hitType ?? 1) === 1 && !e.resisted).map((e) => Number(e.amount ?? 0) + Number(e.absorbed ?? 0));
  const hit = median(plain) ?? 0;
  if (hit < OLD_HIT) return 0;
  return hits.reduce((sum, e) => sum + Number(e.amount ?? 0) + Number(e.absorbed ?? 0), 0) * (1 - HIT_NOW / hit);
}
