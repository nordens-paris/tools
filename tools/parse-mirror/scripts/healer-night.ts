// One raid night's kills for the healer score's pool, in far fewer requests than the app's own healer page: every event
// a kill needs comes from one view, over a run of kills at a time (a request returns up to 10,000 events, and the app's
// separate views come back mostly empty), and the deaths and the spec icons once for the whole night. About 4 requests a
// night and 1-2 per kill, against 6-7 per kill. The result is the same HealerFightData the app builds
// (server/analysis/healer/data.ts), so the metrics are the app's own.
import { FIELDS, gameNames, petsOf, type ActorTableEntry, type HealerFightData } from '../server/analysis/healer/data.ts';
import { specNameFor } from '../server/specs/trees.ts';
import { normalizeCombatantInfo } from '../server/wcl/forever.ts';
import type { WclReader } from '../server/wcl/reader.ts';
import { isPlayer, type WclEvent, type WclFight, type WclFightsResponse } from '../server/wcl/types.ts';

const HEALING = ['heal', 'absorbed'];
const CASTS = ['cast', 'begincast'];
const BUFFS = ['applybuff', 'applybuffstack', 'refreshbuff', 'removebuff', 'removebuffstack'];
const TYPES = [...HEALING, ...CASTS, ...BUFFS, 'damage', 'resourcechange', 'combatantinfo'];

/**
 * Kills fetched together: in a row, with no wipe on one of their bosses in between (its events would come along, since
 * the filter knows the boss but not the pull).
 */
export function runsOf(kills: WclFight[], fights: WclFight[]): WclFight[][] {
  const bosses = new Set(kills.map((k) => k.boss));
  const ids = new Set(kills.map((k) => k.id));
  const runs: WclFight[][] = [];
  for (const k of [...kills].sort((a, b) => a.start_time - b.start_time)) {
    const last = runs.at(-1)?.at(-1);
    const between = last && fights.some((f) => !ids.has(f.id) && bosses.has(f.boss) && f.start_time >= last.end_time && f.end_time <= k.start_time);
    if (last && !between) runs.at(-1)!.push(k);
    else runs.push([k]);
  }
  return runs;
}

export async function fetchHealerNight(client: WclReader, report: string, kills: WclFight[], fl: WclFightsResponse): Promise<HealerFightData[]> {
  if (!kills.length) return [];
  const start = Math.min(...kills.map((k) => k.start_time));
  const end = Math.max(...kills.map((k) => k.end_time));
  // The filter goes by the game's encounter ID; Warcraft Logs adds a round number to an old boss's in a new version of
  // the game (Onyxia is 1084 in the filter and 251084 in the fight list).
  const on = (ks: WclFight[]) => `encounterID in (${[...new Set(ks.map((k) => k.boss % 10_000))].join(', ')})`;
  const types = `type in (${TYPES.map((t) => `"${t}"`).join(', ')})`;
  const fields = [...FIELDS, 'targetIsFriendly'];
  const events: WclEvent[] = [];
  // Damage on enemies is over a third of a kill's events, and a healer's numbers don't use it.
  for (const run of runsOf(kills, fl.fights)) {
    for (const e of await client.events('summary', report, run[0].start_time, run.at(-1)!.end_time, { filter: `${on(run)} and ${types} and not (type = "damage" and target.disposition = "enemy")` }, fields)) events.push(e);
  }
  const range = { start, end };
  const [deaths, healingDone, melee] = await Promise.all([
    client.events('deaths', report, start, end, { filter: on(kills) }, FIELDS),
    client.table<{ entries: ActorTableEntry[] }>('healing', report, range),
    client.table<{ entries: ActorTableEntry[] }>('damage-taken', report, { ...range, abilityid: 1 }),
  ]);
  const log = gameNames(fl, events);
  const died = gameNames(fl, deaths);
  const icons = new Map(melee.entries.map((e) => [e.id, e]));
  if (!log.length) throw new Error('no events for these kills');
  return kills.map((fight) => {
    const inFight = (e: WclEvent) => e.timestamp >= fight.start_time && e.timestamp <= fight.end_time;
    const mine = log.filter(inFight);
    const players = fl.friendlies.filter((a) => isPlayer(a) && a.fights.some((f) => f.id === fight.id));
    const ids = new Set(players.map((p) => p.id));
    const damage = mine.filter((e) => e.type === 'damage' && e.targetIsFriendly !== false);
    // The night's tables only give the spec icons; the melee each player took is counted per kill.
    const taken = new Map<number, number>();
    for (const e of damage) if (e.ability?.guid === 1 && !e.sourceIsFriendly && ids.has(e.targetID!)) taken.set(e.targetID!, (taken.get(e.targetID!) ?? 0) + Number(e.amount ?? 0) + Number(e.absorbed ?? 0));
    const combatants = (mine.filter((e) => e.type === 'combatantinfo' && e.timestamp <= fight.start_time + 1000) as unknown as HealerFightData['combatants']).map(normalizeCombatantInfo);
    // A player who changed spec during the night has only a class in the night's tables: their talents at the pull say which.
    const specIcon = (id: number, icon: string) => {
      const t = !icon.includes('-') && combatants.find((c) => c.sourceID === id)?.talents;
      const spec = t && t.length ? specNameFor(icon, [t[0]?.id ?? 0, t[1]?.id ?? 0, t[2]?.id ?? 0]) : undefined;
      return spec ? `${icon}-${spec}` : icon;
    };
    return {
      report,
      fight,
      players,
      pets: petsOf(fl),
      healing: mine.filter((e) => HEALING.includes(e.type)),
      damage,
      casts: mine.filter((e) => CASTS.includes(e.type) && ids.has(e.sourceID!) && e.ability?.guid !== 1),
      buffs: mine.filter((e) => BUFFS.includes(e.type) && e.targetIsFriendly !== false),
      deaths: died.filter(inFight),
      resources: mine.filter((e) => e.type === 'resourcechange'),
      combatants,
      healingDone: healingDone.entries.filter((e) => ids.has(e.id)),
      meleeTaken: [...taken].map(([id, total]) => {
        const row = icons.get(id);
        const p = players.find((x) => x.id === id)!;
        return { id, name: p.name, icon: specIcon(id, row?.icon ?? p.icon), type: row?.type ?? p.type, total };
      }),
      debuffs: {},
    };
  });
}
