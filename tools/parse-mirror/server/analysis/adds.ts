import type { AddDamage } from '../../shared/types.ts';
import type { WclActor, WclEvent } from '../wcl/types.ts';

/**
 * Adds in a kill, as the sim fights them: each add the player hit, from their first hit on it to its death (or to
 * their last hit when the log has no death, or the fight's end when that hit came at the end). Warcraft Logs ranks
 * the damage on adds, so the sim gets the same adds: its rotation switches to its AoE spells while three or more
 * targets are up (WoWSims' APLs), and its single-target spells stay on the boss. See wowsims-patches/timed-adds.patch.
 */
export interface SimAdd {
  name: string;
  spawnSec: number;
  /** Left out: the add lived to the fight's end. */
  diesSec?: number;
}

/** Below this share of the player's damage, adds stay out of the sim: a stray hit doesn't make an add fight. */
export const MIN_ADD_SHARE = 0.03;
/** Most adds a sim gets, the ones the player did the most damage to. */
export const MAX_SIM_ADDS = 40;

/** One ability's damage on adds in the log, under the names the luck analysis uses ("Melee", "Pet: Firebolt"). */
export interface AbilityOnAdds {
  damage: number;
  /** Direct hits, misses included. */
  hits: number;
  ticks: number;
}
/** A last hit this close to the fight's end means the add was still up when the boss died. */
const AT_END_MS = 3000;
/** How long an add without a death lives after the player's last hit on it. */
const AFTER_LAST_HIT_MS = 1000;

const sec = (ms: number) => Math.round(ms / 100) / 10;

/** "Treant" → "Treants" for a name that came several times: an add's name in the log is singular. */
export const addNames = (adds: { names: string[]; count: number }, max = 2) =>
  adds.names
    .slice(0, max)
    .map((n) => (adds.count > adds.names.length && !/s$/.test(n) ? `${n}s` : n))
    .join(' and ');

export function addsOf(opts: {
  /** The player's and their pets' damage events in the fight. */
  damageEvents: WclEvent[];
  /** Death events of enemies in the fight. */
  deaths: WclEvent[];
  bosses: Set<number>;
  enemies: WclActor[];
  source: number;
  start: number;
  end: number;
  totalDamage: number;
  /** The spec's names for log abilities (spec.outcomeAliases). */
  aliases?: Record<string, string>;
  /** Damage the sim can't do (spec.sim.unmodeledDamage), left out of `byAbility`: the abilities' names, and the summons' actor IDs. */
  unmodeled?: { names: string[]; actors: (number | undefined)[] };
}): { adds: SimAdd[]; damage?: AddDamage; byAbility?: Record<string, AbilityOnAdds> } {
  const { damageEvents, deaths, bosses, enemies, source, start, end, totalDamage, aliases = {}, unmodeled } = opts;
  // Without the boss in the log's enemies, every hit would look like one on an add.
  if (!bosses.size) return { adds: [] };
  const names = new Map(enemies.map((e) => [e.id, e.name]));
  const key = (e: WclEvent) => `${e.targetID}.${Number(e.targetInstance ?? 0)}`;
  const instances = new Map<string, { name: string; first: number; last: number; damage: number }>();
  const byAbility = new Map<string, number>();
  const onAdds: Record<string, AbilityOnAdds> = {};
  let addDamage = 0;
  for (const e of damageEvents) {
    if (e.type !== 'damage' || e.targetID === undefined || bosses.has(e.targetID) || e.targetIsFriendly) continue;
    const amount = Number(e.amount ?? 0) + Number(e.absorbed ?? 0);
    const k = key(e);
    const row = instances.get(k) ?? { name: names.get(e.targetID) ?? 'Add', first: e.timestamp, last: e.timestamp, damage: 0 };
    instances.set(k, row);
    row.first = Math.min(row.first, e.timestamp);
    row.last = Math.max(row.last, e.timestamp);
    row.damage += amount;
    addDamage += amount;
    const ability = e.sourceID === source ? e.ability?.name : 'Pet';
    if (ability) byAbility.set(ability, (byAbility.get(ability) ?? 0) + amount);
    const base = e.ability?.guid === 1 ? 'Melee' : e.ability?.name;
    if (base && !unmodeled?.names.includes(base) && !unmodeled?.actors.includes(e.sourceID)) {
      const name = e.sourceID === source ? (aliases[base] ?? base) : `Pet: ${base}`;
      const row = (onAdds[name] ??= { damage: 0, hits: 0, ticks: 0 });
      row.damage += amount;
      if (e.tick) row.ticks++;
      else row.hits++;
    }
  }
  if (!addDamage || !totalDamage) return { adds: [] };

  const diedAt = new Map<string, number>();
  for (const d of deaths) if (d.type === 'death' && d.timestamp >= start && !diedAt.has(key(d))) diedAt.set(key(d), d.timestamp);
  const damagePct = Math.min(100, (addDamage / totalDamage) * 100);
  const durationSec = (end - start) / 1000;
  const damage: AddDamage = {
    damagePct,
    dps: durationSec ? addDamage / durationSec : 0,
    count: instances.size,
    names: [...new Set([...instances.values()].sort((a, b) => b.damage - a.damage).map((i) => i.name))],
    abilities: [...byAbility]
      .map(([name, dmg]) => ({ name, damage: dmg }))
      .sort((a, b) => b.damage - a.damage)
      .slice(0, 8),
  };
  if (damagePct < MIN_ADD_SHARE * 100) return { adds: [], damage };

  const adds = [...instances]
    .sort((a, b) => b[1].damage - a[1].damage)
    .slice(0, MAX_SIM_ADDS)
    .map(([k, i]): SimAdd => {
      const died = diedAt.get(k);
      const until = died !== undefined && died >= i.first ? Math.min(died, end) : i.last >= end - AT_END_MS ? undefined : Math.min(end, i.last + AFTER_LAST_HIT_MS);
      return { name: i.name, spawnSec: sec(Math.max(0, i.first - start)), ...(until !== undefined && until < end ? { diesSec: sec(until - start) } : {}) };
    })
    .sort((a, b) => a.spawnSec - b.spawnSec);
  return { adds, damage, byAbility: onAdds };
}
