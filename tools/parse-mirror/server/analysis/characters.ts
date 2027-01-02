// Finding a character's ranked kills. Logs don't say which region a character is from, so regions
// are tried until one has the character.
import { reportZones } from '../wcl/forever.ts';
import { unlessOutage, type WclReader } from '../wcl/reader.ts';
import type { WclClient } from '../wcl/client.ts';
import type { WclActor, WclFight, WclFightsResponse, WclParse } from '../wcl/types.ts';
import type { ReportPercentile } from '../wcl/v2.ts';

const REGIONS = ['EU', 'US', 'KR', 'TW', 'CN'];
/** Parse specs that rank healing. */
export const HEALER_PARSE_SPECS = ['Holy', 'Discipline', 'Restoration'];
/** And a tank's: Warcraft Logs ranks their damage too, but it says nothing about a DPS player. */
export const TANK_PARSE_SPECS = ['Protection', 'Guardian'];
/** Whether a parse is from a kill played as DPS. */
export const isDpsParse = (p: Pick<WclParse, 'spec'>) => !HEALER_PARSE_SPECS.includes(p.spec) && !TANK_PARSE_SPECS.includes(p.spec);
/** Region each character was found in, for lookups without a report. */
const regionOf = new Map<string, string>();
/** The last region a server name was found in: a first guess only, as WoW Forever's "Normal" and "PvP" exist in every region. */
const serverRegion = new Map<string, string>();
/** Everyone in a report is from one region: once a character is found, the others only need one try. */
const reportRegion = new Map<string, string>();
const REPORTS_KEPT = 1000;

/**
 * All ranked kills of a character in one or more raid zones (default: the current one), and their region. `report`: a
 * report the character is in (Warcraft Logs' v2 API finds WoW Forever's characters only through one).
 */
export async function parsesFor(
  client: Pick<WclReader, 'parses'>,
  name: string,
  server: string | undefined,
  zone?: number | number[],
  metric: 'dps' | 'hps' = 'dps',
  report?: string,
): Promise<{ parses: WclParse[]; region?: string }> {
  if (!Array.isArray(zone)) return parsesIn(client, name, server, zone, metric, report);
  // One zone after the other: the first finds the region, and the rest ask only there.
  const out: { parses: WclParse[]; region?: string } = { parses: [] };
  for (const z of zone.length ? zone : [undefined]) {
    const r = await parsesIn(client, name, server, z, metric, report);
    out.parses.push(...r.parses);
    out.region ??= r.region;
  }
  return out;
}

async function parsesIn(client: Pick<WclReader, 'parses'>, name: string, server: string | undefined, zone: number | undefined, metric: 'dps' | 'hps', report?: string): Promise<{ parses: WclParse[]; region?: string }> {
  if (!server) return { parses: [] };
  const id = `${name}-${server}`;
  const guess = regionOf.get(id) ?? serverRegion.get(server);
  const known = report ? reportRegion.get(report) : guess;
  for (const region of known ? [known] : guess ? [guess, ...REGIONS.filter((r) => r !== guess)] : REGIONS) {
    // An error here is the character not being in this region.
    const parses = await client.parses(name, server, region, zone, metric, report).catch(unlessOutage([] as WclParse[]));
    if (parses.length) {
      regionOf.set(id, region);
      serverRegion.set(server, region);
      if (report) {
        reportRegion.set(report, region);
        if (reportRegion.size > REPORTS_KEPT) reportRegion.delete(reportRegion.keys().next().value!);
      }
      return { parses, region };
    }
  }
  return { parses: [] };
}

const leftOut = (why: string) => `Warcraft Logs couldn’t be asked for parses (${why}), so they’re left out. The rest of the page is from the log.`;
const reasonOf = (err: unknown) => (err as Error).message.replace(/\.$/, '');

/**
 * Parses for a page that works without them (raid): a rate limit or outage leaves them
 * out and says why in `failed`, instead of failing the page. One failure skips the remaining lookups.
 */
export function optionalParses() {
  let failed: string | undefined;
  return {
    get failed() {
      return failed && leftOut(failed);
    },
    async of(...args: Parameters<typeof parsesFor>): Promise<WclParse[]> {
      if (failed) return [];
      return parsesFor(...args).then(
        (r) => r.parses,
        (err: Error) => {
          failed ??= reasonOf(err);
          return [];
        },
      );
    },
  };
}

/** Warcraft Logs hasn't worked out the parse's percentile yet: 0 % out of no parses (also in answers cached before `pending`). */
export const isPending = (p: WclParse) => !!p.pending || (!p.outOf && p.percentile === 0);
/** A parse's percentile, unless Warcraft Logs hasn't worked it out yet. */
export const percentileOf = (p: WclParse | undefined) => (p && !isPending(p) ? p.percentile : undefined);

/**
 * The parse for one kill. When several people log the same raid, Warcraft Logs ranks only one of
 * the reports, so match on boss and pull time rather than on report code.
 */
export function parseOf(parses: WclParse[], fights: WclFightsResponse, fight: WclFight): WclParse | undefined {
  const pulled = (fights.start ?? 0) + fight.start_time;
  return parses.find((p) => p.encounterID === fight.boss && Math.abs(p.startTime - pulled) < 120_000);
}

/**
 * Percentiles per kill for the whole-raid page, in one request for everyone. A log's percentiles come later there than
 * in the characters' own parses, so the `players` still without one on a kill they were in are looked up one by one.
 * The page works without them: a rate limit or outage leaves them out and says why in `failed`.
 */
export async function raidPercentiles(
  client: Pick<WclClient, 'reportPercentiles'> & WclReader,
  report: string,
  fights: WclFightsResponse,
  kills: WclFight[],
  players: () => Promise<WclActor[]>,
): Promise<{ failed?: string; of: (player: WclActor, kill: WclFight) => number | undefined }> {
  const key = (fight: number, name: string, server = '') => `${fight}/${name}/${server}`.toLowerCase();
  let failed: string | undefined;
  const ids = kills.map((f) => f.id);
  const rows = await (ids.length ? client.reportPercentiles(report, ids) : Promise.resolve([] as ReportPercentile[]))
    .catch(unlessOutage([] as ReportPercentile[]))
    .catch((err: unknown) => {
      failed = leftOut(reasonOf(err));
      return [] as ReportPercentile[];
    });
  const byKill = new Map(rows.map((r) => [key(r.fight, r.name, r.server), r.percentile]));
  const inReport = (p: WclActor, f: WclFight) => byKill.get(key(f.id, p.name, p.server));

  const missing = failed ? [] : (await players()).filter((p) => kills.some((k) => p.fights.some((f) => f.id === k.id) && inReport(p, k) === undefined));
  const lookups = optionalParses();
  const lookup = async (p: WclActor) => [p.id, await lookups.of(client, p.name, p.server, reportZones(fights), 'dps', report)] as const;
  // One player first: once their server's region is known, everyone else on it needs only one request.
  const first = missing.length ? [await lookup(missing[0])] : [];
  const own = new Map([...first, ...(await Promise.all(missing.slice(1).map(lookup)))]);
  return {
    failed: failed ?? lookups.failed,
    of: (player, kill) => inReport(player, kill) ?? percentileOf(parseOf(own.get(player.id) ?? [], fights, kill)),
  };
}
