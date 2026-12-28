// What each of a player's abilities did in a kill, straight from their damage events: for "What the top 10 do
// differently" (shared/abilityCompare.ts), which needs no sim.
import type { AbilityDamage } from '../../shared/types.ts';
import type { WclEvent } from '../wcl/types.ts';
import { damageName, type DamageNames } from './abilityNames.ts';
import { enemiesHit } from './enemies.ts';

/** Hits of one cast or tick land this close together. */
const SAME_MOMENT_MS = 150;

/**
 * `damageEvents`: the player's and their pets', in the kill. Adds are every enemy but `bosses`; without a boss in the log,
 * none are. `channels`: the spells they channel, whose every hit is a tick (Arcane Missiles' aren't logged as ticks).
 */
export function abilityDamage(damageEvents: WclEvent[], opts: DamageNames & { bosses: Set<number>; channels?: Set<string> }): AbilityDamage[] {
  const { bosses, channels } = opts;
  const enemyOf = enemiesHit(damageEvents);
  const rows = new Map<string, AbilityDamage & { dotTicks: number; moments: number; hitTargets: number; from: number; targetsNow: Set<string> }>();
  for (const e of [...damageEvents].sort((a, b) => a.timestamp - b.timestamp)) {
    if (e.type !== 'damage' || e.targetIsFriendly || e.targetID === undefined) continue;
    const name = damageName(e, opts);
    if (!name) continue;
    let row = rows.get(name);
    if (!row) rows.set(name, (row = { name, damage: 0, addDamage: 0, hits: 0, targets: 1, dotTicks: 0, moments: 0, hitTargets: 0, from: -Infinity, targetsNow: new Set() }));
    if (!row.icon && e.ability?.abilityIcon) row.icon = e.ability.abilityIcon;
    const amount = Number(e.amount ?? 0) + Number(e.absorbed ?? 0);
    row.damage += amount;
    if (bosses.size && !bosses.has(e.targetID)) row.addDamage += amount;
    row.hits++;
    if (e.tick) row.dotTicks++;
    if (e.timestamp - row.from > SAME_MOMENT_MS) {
      row.moments++;
      row.from = e.timestamp;
      row.targetsNow = new Set();
    }
    const target = enemyOf.get(e)!;
    if (!row.targetsNow.has(target)) {
      row.targetsNow.add(target);
      row.hitTargets++;
    }
  }
  return [...rows.values()]
    .filter((r) => r.damage > 0)
    .sort((a, b) => b.damage - a.damage)
    .map(({ dotTicks, moments, hitTargets, from: _from, targetsNow: _now, ...r }) => {
      const channel = channels?.has(r.name.replace(/ Effect$/, ''));
      return { ...r, targets: Math.round((hitTargets / moments) * 100) / 100, ...(channel ? { ticks: moments, channel: true as const } : dotTicks ? { ticks: dotTicks } : {}) };
    });
}
