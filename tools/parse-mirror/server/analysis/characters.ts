// Finding a character's ranked kills. Logs don't say which region a character is from, so regions
// are tried until one has the character.
import { unlessOutage, type WclReader } from '../wcl/reader.ts';
import type { WclFight, WclFightsResponse, WclParse } from '../wcl/types.ts';

const REGIONS = ['EU', 'US', 'KR', 'TW', 'CN'];
/** Parse specs that rank healing. */
export const HEALER_PARSE_SPECS = ['Holy', 'Discipline', 'Restoration'];
/** Region each character was found in, so later lookups ask once. */
const regionOf = new Map<string, string>();
/** A server is in one region; once known, its other characters only need one try. */
const serverRegion = new Map<string, string>();

/**
 * All ranked kills of a character in one or more raid zones (default: the current one), and their region. `report`: a
 * report the character is in (Warcraft Logs' v2 API finds WoW Forever's characters only through one).
 */
export async function parsesFor(
  client: WclReader,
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

async function parsesIn(client: WclReader, name: string, server: string | undefined, zone: number | undefined, metric: 'dps' | 'hps', report?: string): Promise<{ parses: WclParse[]; region?: string }> {
  if (!server) return { parses: [] };
  const id = `${name}-${server}`;
  const known = regionOf.get(id) ?? serverRegion.get(server);
  for (const region of known ? [known] : REGIONS) {
    // An error here is the character not being in this region.
    const parses = await client.parses(name, server, region, zone, metric, report).catch(unlessOutage([] as WclParse[]));
    if (parses.length) {
      regionOf.set(id, region);
      serverRegion.set(server, region);
      return { parses, region };
    }
  }
  return { parses: [] };
}

/**
 * The parse for one kill. When several people log the same raid, Warcraft Logs ranks only one of
 * the reports, so match on boss and pull time rather than on report code.
 */
/**
 * Parses for a page that works without them (raid, whole raid): a rate limit or outage leaves them
 * out and says why in `failed`, instead of failing the page. One failure skips the remaining lookups.
 */
export function optionalParses() {
  let failed: string | undefined;
  return {
    get failed() {
      return failed && `Warcraft Logs couldn’t be asked for parses (${failed}), so they’re left out. The rest of the page is from the log.`;
    },
    async of(...args: Parameters<typeof parsesFor>): Promise<WclParse[]> {
      if (failed) return [];
      return parsesFor(...args).then(
        (r) => r.parses,
        (err: Error) => {
          failed ??= err.message.replace(/\.$/, '');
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

export function parseOf(parses: WclParse[], fights: WclFightsResponse, fight: WclFight): WclParse | undefined {
  const pulled = (fights.start ?? 0) + fight.start_time;
  return parses.find((p) => p.encounterID === fight.boss && Math.abs(p.startTime - pulled) < 120_000);
}
