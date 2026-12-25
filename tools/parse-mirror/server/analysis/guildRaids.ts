// The guild's newest raids, for the front page: from Warcraft Logs with the server's v2 credentials, else (none, or no
// answer) from the logs that came with this version. Several people log the same raid: it's listed once.
import type { GuildRaid } from '../../shared/types.ts';
import { game, raidOf } from '../game.ts';
import { cachePath, readCache } from '../wcl/client.ts';
import { shippedReports } from '../wcl/shippedLogs.ts';
import type { WclFightsResponse } from '../wcl/types.ts';
import type { WclV2 } from '../wcl/v2.ts';
import { SAME_KILL_MS } from './characterRaids.ts';

/** Logs read to find the raids: some are second copies, dungeon runs or empty. */
const LOGS_READ = 10;

export interface RaidLog {
  report: string;
  title: string;
  start: number;
  /** `start` counts from the log's own. */
  kills: { encounterId: number; start: number }[];
}

/** The newest raids of these logs, each kill in one log: the one with most kills. */
export function newestRaids(logs: RaidLog[], count: number): GuildRaid[] {
  const read = logs
    // Raid bosses only: a dungeon run is a kill too on Warcraft Logs.
    .map((l) => ({ ...l, kills: l.kills.filter((k) => raidOf(k.encounterId)).map((k) => ({ encounterId: k.encounterId, at: l.start + k.start })) }))
    .sort((a, b) => b.kills.length - a.kills.length);
  const listed: { encounterId: number; at: number }[] = [];
  const raids: GuildRaid[] = [];
  for (const { report, title, kills } of read) {
    // A log with any kill of its own is a raid of its own: someone may have stopped logging halfway through another.
    if (kills.every((k) => listed.some((l) => l.encounterId === k.encounterId && Math.abs(l.at - k.at) < SAME_KILL_MS))) continue;
    listed.push(...kills);
    raids.push({ report, title, startTime: Math.min(...kills.map((k) => k.at)), zones: [...new Set(kills.map((k) => raidOf(k.encounterId)!))], kills: kills.length });
  }
  return raids.sort((a, b) => b.startTime - a.startTime).slice(0, count);
}

async function fromWarcraftLogs(v2: Pick<WclV2, 'guildReportsById' | 'reportKills'>, guildId: number): Promise<RaidLog[]> {
  const reports = await v2.guildReportsById(guildId, LOGS_READ);
  const read = await Promise.allSettled(reports.map((r) => v2.reportKills(r.code)));
  return read.flatMap((r, i) => (r.status === 'fulfilled' && r.value ? [{ report: reports[i].code, title: r.value.title, start: r.value.start, kills: r.value.kills }] : []));
}

async function fromShipped(): Promise<RaidLog[]> {
  const read = await Promise.all(
    shippedReports().map(async (report) => {
      const list = (await readCache<WclFightsResponse>(cachePath(`${game.reportHost}/v1/report/fights/${report}?`)))?.data;
      return list && { report, title: list.title, start: list.start ?? 0, kills: list.fights.filter((f) => f.boss && f.kill).map((f) => ({ encounterId: f.boss, start: f.start_time })) };
    }),
  );
  return read.filter((l) => !!l);
}

export async function guildRaids(v2: Pick<WclV2, 'guildReportsById' | 'reportKills'>, guildId: number, count: number): Promise<GuildRaid[]> {
  const raids = newestRaids(await fromWarcraftLogs(v2, guildId).catch(() => []), count);
  return raids.length ? raids : newestRaids(await fromShipped(), count);
}
