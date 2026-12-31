import type { AddDamage } from '../../shared/types.ts';
import type { WclActor, WclEvent } from '../wcl/types.ts';
import { damageName, plainName } from './abilityNames.ts';
import { enemiesHit, enemyNumber } from './enemies.ts';

/**
 * Adds in a kill, as the sim fights them: each add the player hit, from their first hit on it to a second after their
 * last (or its death if that came sooner, or the fight's end when that hit came at the end). One the raid finished off
 * after the player had turned away is no target for them any more. One they didn't hit for 20 seconds was gone meanwhile,
 * and comes a second time (Kathris, each time Gharalis can't be damaged). Adds that share a number in the log, or stand up
 * again under it (the Council's Treants), are told apart in enemies.ts. Warcraft Logs ranks the damage on adds, so the sim
 * gets the same adds: its rotation switches to its AoE spells while three or more targets are up (WoWSims' APLs), and its
 * single-target spells stay on the boss. See wowsims-patches/timed-adds.patch.
 */
export interface SimAdd {
  name: string;
  /** Its NPC ID: the name is in the language of the log. */
  npc?: number;
  spawnSec: number;
  /** Left out: the add lived to the fight's end. */
  diesSec?: number;
  /** A second boss (severalBosses.ts): takes no part in "damage on adds". */
  boss?: true;
  /** A second boss that's only there while the first can't be damaged (Kathris on Gharalis): part of the kill, not something the player hit besides. */
  inTurn?: true;
  /** A second boss's: its armor on the player's hits, with what debuffs took off, and the raid's debuffs on it (spell IDs). */
  armor?: number;
  debuffs?: number[];
}

/** Below this share of the player's damage, adds stay out of the sim: a stray hit doesn't make an add fight. */
export const MIN_ADD_SHARE = 0.03;
/** Most targets a sim gets for the adds. Those that come after one another share one (addLanes). */
export const MAX_ADD_TARGETS = 40;

/**
 * The adds sorted onto as few targets as there were up at once: an add takes the place of one that has died. Onyxia's 60 to 130
 * whelps fit on 20 to 36 targets, the Council's 40 Treants on 10, which is what the sim's time goes by. Ones that ride keep to
 * themselves (`apart`), as do second bosses.
 */
export function addLanes(adds: SimAdd[], apart: (add: SimAdd) => string = () => ''): SimAdd[][] {
  const lanes: SimAdd[][] = [];
  const kind = (a: SimAdd) => `${a.boss ? a.name : ''}|${apart(a)}`;
  for (const add of [...adds].sort((a, b) => a.spawnSec - b.spawnSec)) {
    const free = lanes.find((lane) => (lane.at(-1)!.diesSec ?? Infinity) <= add.spawnSec && kind(lane[0]) === kind(add));
    if (free) free.push(add);
    else if (lanes.length < MAX_ADD_TARGETS) lanes.push([add]);
  }
  return lanes;
}

/** One ability's damage on adds in the log, under the names the luck analysis uses ("Melee", "Pet: Firebolt"). */
export interface AbilityOnAdds {
  damage: number;
  /** Direct hits, misses included. */
  hits: number;
  ticks: number;
}
/** A last hit this close to the fight's end means the add was still up when the boss died. */
const AT_END_MS = 3000;
/** How long an add stays after the player's last hit on it. */
const AFTER_LAST_HIT_MS = 1000;

const sec = (ms: number) => Math.round(ms / 100) / 10;

/** "Treant" → "Treants" for a name that came several times: an add's name in the log is singular. */
export const addNames = (adds: { names: string[]; count: number }, max = 2) =>
  adds.names
    .slice(0, max)
    .map((n) => (adds.count > adds.names.length && !/s$/.test(n) ? `${n}s` : n))
    .join(' and ');

/** Without a hit on an enemy for longer than this, the player was away from it (or it from them). */
const GAP_MS = 20_000;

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
  /** The player's totems by actor ID (abilityNames.ts). */
  totems?: Map<number, string>;
  /** Damage the sim can't do (spec.sim.unmodeledDamage), left out of `byAbility`: the abilities' names, and the summons' actor IDs. */
  unmodeled?: { names: string[]; actors: (number | undefined)[] };
}): { adds: SimAdd[]; damage?: AddDamage; byAbility?: Record<string, AbilityOnAdds> } {
  const { damageEvents, deaths, bosses, enemies, source, start, end, totalDamage, aliases, totems, unmodeled } = opts;
  // Without the boss in the log's enemies, every hit would look like one on an add.
  if (!bosses.size) return { adds: [] };
  const names = new Map(enemies.map((e) => [e.id, e.name]));
  const npcs = new Map(enemies.map((e) => [e.id, e.guid]));
  const kinds = new Map<number, { npc: number; name: string; damage: number; count: number }>();
  const enemyOf = enemiesHit(damageEvents, deaths);
  const instances = new Map<string, { name: string; npc?: number; damage: number; hits: number[] }>();
  const byAbility = new Map<string, number>();
  const onAdds: Record<string, AbilityOnAdds> = {};
  let addDamage = 0;
  for (const e of damageEvents) {
    if (e.type !== 'damage' || e.targetID === undefined || bosses.has(e.targetID) || e.targetIsFriendly) continue;
    const amount = Number(e.amount ?? 0) + Number(e.absorbed ?? 0);
    const k = enemyOf.get(e)!;
    const row = instances.get(k) ?? { name: names.get(e.targetID) ?? 'Add', npc: npcs.get(e.targetID), damage: 0, hits: [] };
    instances.set(k, row);
    row.hits.push(e.timestamp);
    row.damage += amount;
    addDamage += amount;
    const npc = npcs.get(e.targetID);
    if (npc) {
      const kind = kinds.get(npc) ?? { npc, name: row.name, damage: 0, count: 0 };
      kind.damage += amount;
      if (row.hits.length === 1) kind.count++;
      kinds.set(npc, kind);
    }
    const base = plainName(e);
    const ability = e.sourceID === source ? base : (totems?.get(e.sourceID!) ?? 'Pet');
    if (ability) byAbility.set(ability, (byAbility.get(ability) ?? 0) + amount);
    if (base && !unmodeled?.names.includes(base) && !unmodeled?.actors.includes(e.sourceID)) {
      const name = damageName(e, { source, aliases, totems })!;
      const row = (onAdds[name] ??= { damage: 0, hits: 0, ticks: 0 });
      row.damage += amount;
      if (e.tick) row.ticks++;
      else row.hits++;
    }
  }
  if (!addDamage || !totalDamage) return { adds: [] };

  const deathsOf = new Map<string, number[]>();
  for (const d of deaths) if (d.type === 'death' && d.timestamp >= start) deathsOf.set(enemyNumber(d), [...(deathsOf.get(enemyNumber(d)) ?? []), d.timestamp]);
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
    ...(kinds.size ? { kinds: [...kinds.values()].sort((a, b) => b.damage - a.damage).slice(0, 8) } : {}),
  };
  if (damagePct < MIN_ADD_SHARE * 100) return { adds: [], damage };

  const adds = [...instances]
    .flatMap(([k, i]): SimAdd[] => {
      const deaths = (deathsOf.get(k.split('#')[0]) ?? []).sort((a, b) => a - b);
      const visits: { first: number; last: number }[] = [];
      for (const t of i.hits.sort((a, b) => a - b)) {
        const visit = visits.at(-1);
        if (visit && t - visit.last <= GAP_MS) visit.last = t;
        else visits.push({ first: t, last: t });
      }
      return visits.map(({ first, last }, n) => {
        const final = n === visits.length - 1;
        const gone = Math.min(end, last + AFTER_LAST_HIT_MS);
        const died = deaths.find((d) => d >= last);
        const until = died !== undefined && (final || died <= gone) ? Math.max(first, Math.min(died, gone)) : final && last >= end - AT_END_MS ? undefined : gone;
        return { name: i.name, ...(i.npc ? { npc: i.npc } : {}), spawnSec: sec(Math.max(0, first - start)), ...(until !== undefined && until < end ? { diesSec: sec(until - start) } : {}) };
      });
    })
    .sort((a, b) => a.spawnSec - b.spawnSec);
  return { adds, damage, byAbility: onAdds };
}
