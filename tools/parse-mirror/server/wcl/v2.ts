// Warcraft Logs v2 (GraphQL) client for rankings, character parses and guild reports.
//
// WoW Forever's rankings are only on the v2 API; its report data still comes through v1
// (client.ts). The adapters here return the v1 shapes (types.ts), so WclReader callers don't change.
// Forever's own site (forever.warcraftlogs.com) hands out tokens but has no /api/v2/client; the
// classic site's API serves the same database, Forever zones included, so that is the default host.
//
// Credentials (WCL_CLIENT_ID, WCL_CLIENT_SECRET) are the server's own: the token lives in memory
// only, and neither it nor the secret is ever logged. Without them every method returns an empty
// result and warns once, so a server without a v2 client still starts.
import type { CharacterRef, GuildRef } from '../../shared/types.ts';
import { game } from '../game.ts';
import { RANKINGS_TTL_MS, cachePath, readCache, writeCache } from './client.ts';
import { Limiter, MAX_RETRY_WAIT_MS, WclOutage, sleep } from './fetchCore.ts';
import { countPoints } from './meter.ts';
import type { WclParse, WclRaidRanking, WclRaidRankingsResponse, WclRanking, WclRankingsResponse } from './types.ts';

/** Empty answers ("rankings not open yet", nobody ranked) are asked again this soon. */
export const EMPTY_TTL_MS = 15 * 60 * 1000;
const POINTS_TTL_MS = 60 * 1000;
/** Roughly what requests cost of the account's 3,600 points an hour: a character's parses take about 13 over three of them. */
const POINTS = { usual: 2, bossParses: 9, reportPercentiles: 25 };
const GUILD_REPORTS_TTL_MS = 60 * 60 * 1000;
/** Every guild on a server: some 25 requests for a big one, and new guilds are rarely what's searched for. */
const SERVER_GUILDS_TTL_MS = 24 * 60 * 60 * 1000;
/** Pages of 100 Warcraft Logs gives of a list; it refuses later ones. */
const MAX_LIST_PAGES = 50;
/** A character's or guild's list of logs: short, so tonight's raid shows up soon after it's uploaded. */
const RECENT_REPORTS_TTL_MS = 5 * 60 * 1000;
/** A log that ended less than this before it was read may still be growing (as in client.ts). */
const LIVE_REPORT_MS = 12 * 60 * 60 * 1000;
const LIVE_REPORT_TTL_MS = 5 * 60 * 1000;
/** Server name -> slug lists change only when realms open. */
const SERVERS_TTL_MS = 24 * 60 * 60 * 1000;
/** A token is fetched again this long before Warcraft Logs says it expires. */
const TOKEN_MARGIN_MS = 5 * 60 * 1000;
/** A request with no answer by then is given up (and tried again): a hung connection mustn't hold a place forever. */
const REQUEST_TIMEOUT_MS = 30_000;
/** Report regions kept in memory. */
const REGIONS_KEPT = 2000;
/** Requests at once on the server's v2 client; its own places, apart from the v1 keys'. */
const MAX_CONCURRENT = Number(process.env.WCL_CONCURRENCY ?? 8);

/** Whether this game's rankings and parses come from v2 (WoW Forever has no v1 rankings). */
export const rankingsFromV2 = () => game.id === 'forever';

/**
 * Warcraft Logs class and spec names by the v1 IDs the specs use (server/specs/). The same IDs as
 * v2's gameData.classes; the slug is what characterRankings' className/specName take.
 */
const CLASSES: Record<number, { slug: string; specs: Record<number, string> }> = {
  2: { slug: 'Druid', specs: { 1: 'Balance', 2: 'Feral', 3: 'Guardian', 4: 'Restoration' } },
  3: { slug: 'Hunter', specs: { 1: 'BeastMastery', 2: 'Marksmanship', 3: 'Survival' } },
  4: { slug: 'Mage', specs: { 1: 'Arcane', 2: 'Fire', 3: 'Frost' } },
  6: { slug: 'Paladin', specs: { 1: 'Holy', 2: 'Protection', 3: 'Retribution' } },
  7: { slug: 'Priest', specs: { 1: 'Discipline', 2: 'Holy', 3: 'Shadow' } },
  8: { slug: 'Rogue', specs: { 1: 'Assassination', 2: 'Combat', 3: 'Subtlety' } },
  9: { slug: 'Shaman', specs: { 1: 'Elemental', 2: 'Enhancement', 3: 'Restoration' } },
  10: { slug: 'Warlock', specs: { 1: 'Affliction', 2: 'Demonology', 3: 'Destruction' } },
  11: { slug: 'Warrior', specs: { 1: 'Arms', 2: 'Fury', 3: 'Protection' } },
};
const squash = (s: string) => s.replace(/\s+/g, '');

/** v2 class and spec names for v1 IDs; undefined for a pair Warcraft Logs doesn't have. */
export function classSpecNames(classId: number, specId: number) {
  const c = CLASSES[classId];
  const spec = c?.specs[specId];
  return c && spec ? { className: c.slug, specName: spec } : undefined;
}

/** v1 class and spec IDs for a ranking row's names ("Hunter", "Beast Mastery" or "BeastMastery"). */
export function classSpecIds(className: string, specName: string) {
  for (const [id, c] of Object.entries(CLASSES)) {
    if (c.slug !== squash(className)) continue;
    const spec = Object.entries(c.specs).find(([, name]) => name === squash(specName));
    return { classId: Number(id), specId: spec ? Number(spec[0]) : 0 };
  }
  return { classId: 0, specId: 0 };
}

/**
 * A server's slug guessed from its name: lower case, spaces to dashes, apostrophes, dashes and
 * brackets dropped ("Ra-den" -> "raden", "Arugal (AU)" -> "arugal-au"). Names that don't follow
 * this (Russian, Korean and Taiwanese realms) are looked up in the region's server list instead.
 */
export const slugify = (server: string) =>
  server
    .trim()
    .toLowerCase()
    .replace(/['’()-]/g, '')
    .replace(/\s+/g, '-');

/** Rankings JSON from characterRankings / fightRankings; `error` when the zone isn't ranked (yet). */
interface RankingsJson<Row> {
  error?: string;
  page?: number;
  hasMorePages?: boolean;
  count?: number;
  rankings?: Row[];
}

interface ReportRef {
  code: string;
  fightID: number;
  startTime: number;
}
interface ServerRef {
  name: string;
  region: string;
}

interface CharacterRankingRow {
  name: string;
  class: string;
  spec: string;
  amount: number;
  duration: number;
  startTime: number;
  report: ReportRef;
  // Missing on an anonymous player's row (hidden).
  server?: ServerRef | null;
  guild?: { name: string | null } | null;
  bracketData?: number;
  hidden?: boolean;
}

interface FightRankingRow {
  duration: number;
  startTime: number;
  report: ReportRef;
  server?: ServerRef | null;
  guild?: { name: string | null } | null;
  damageTaken: number;
  deaths: number;
  tanks: number;
  healers: number;
  melee: number;
  ranged: number;
  size: number;
}

interface ZoneRankingsJson {
  error?: string;
  zone?: number;
  rankings?: { encounter: { id: number; name: string }; totalKills?: number }[];
}

interface EncounterRankingsJson {
  error?: string;
  ranks?: {
    rankPercent: number;
    rankTotalParses?: number;
    historicalTotalParses?: number;
    todayPercent?: number;
    todayTotalParses?: number;
    report: ReportRef;
    duration: number;
    startTime: number;
    amount: number;
    bracketData?: number;
    spec: string;
  }[];
}

/** A guild's report, in the shape of v1's reports/guild. */
export interface GuildReport {
  id: string;
  title: string;
  owner: string;
  start: number;
  end: number;
  zone: number;
}

/** A character and their latest logs, by v2 ID. */
export interface CharacterReports {
  name: string;
  className: string;
  /** Server name as logs show it. */
  server: string;
  /** Hidden on Warcraft Logs by its player. */
  hidden: boolean;
  /** Report codes, newest first. */
  reports: string[];
}

/** A report's kills (dungeon runs too) with who was in them. */
export interface ReportKills {
  title: string;
  start: number;
  end: number;
  guildId?: number;
  /** When it was read. */
  readAt: number;
  kills: { id: number; encounterId: number; name: string; start: number; end: number; players: number[] }[];
  /** Everyone in a kill. */
  players: { id: number; name: string; server: string; icon: string }[];
}

/** A player's percentile on one of a report's kills. */
export interface ReportPercentile {
  fight: number;
  name: string;
  server: string;
  /** Missing while Warcraft Logs hasn't worked it out. */
  percentile?: number;
}

/** A percentile out of `outOf` parses as a rank (1 = best). */
const rankOf = (percent: number, outOf: number) => Math.min(outOf, Math.max(1, Math.round(((100 - percent) / 100) * outOf) + 1));

const noRankings = <T,>(): { count: number; hasMorePages: boolean; rankings: T[] } => ({ count: 0, hasMorePages: false, rankings: [] });

/** A character Warcraft Logs doesn't have (or not through the log asked). Thrown, so `cached` doesn't keep it as their parses. */
class NotFound extends Error {}

export interface WclV2Options {
  host?: string;
  clientId?: string;
  clientSecret?: string;
  /** The first wait before asking for a login token again, in ms (tests make it short). */
  loginRetryMs?: number;
}

export class WclV2 {
  readonly host: string;
  private clientId: string;
  private clientSecret: string;
  private token?: { value: string; expiresAt: number };
  private tokenFetch?: Promise<string>;
  /** The first wait before asking for a token again, when Warcraft Logs doesn't say how long. */
  private loginRetryMs: number;
  private warned = false;
  private inflight = new Map<string, Promise<unknown>>();
  private limiter = new Limiter(MAX_CONCURRENT);
  /** Per region: server name (lower case) -> slug. */
  private slugs = new Map<string, { at: number; list: Promise<Map<string, string>> }>();

  constructor(opts: WclV2Options = {}) {
    this.loginRetryMs = opts.loginRetryMs ?? 5_000;
    this.host = opts.host || process.env.WCL_V2_HOST || 'classic.warcraftlogs.com';
    this.clientId = opts.clientId ?? process.env.WCL_CLIENT_ID ?? '';
    this.clientSecret = opts.clientSecret ?? process.env.WCL_CLIENT_SECRET ?? '';
  }

  configured() {
    return !!(this.clientId && this.clientSecret);
  }

  /** Without credentials: the empty answer, and one warning per process. */
  private missing<T>(empty: T): T {
    if (!this.warned) {
      this.warned = true;
      console.warn('WCL_CLIENT_ID / WCL_CLIENT_SECRET are not set: Warcraft Logs v2 rankings and parses come back empty (see .env.example).');
    }
    return empty;
  }

  /** Asks for a token. Too many logins (429) and a server that is briefly down are waited out like any other request. */
  private async login(): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let failure: Error | undefined;
      const res = await fetch(`https://${this.host}/oauth/token`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64')}`,
        },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      }).catch((err: Error) => void (failure = err));
      if (!res) {
        if (attempt >= 2) throw new WclOutage(`Couldn't reach Warcraft Logs (${failure?.name === 'TimeoutError' ? 'no answer in time' : failure?.message}).`);
        await sleep(this.loginRetryMs * 2 ** attempt);
        continue;
      }
      if (res.status !== 429 && res.status < 500) return res;
      const retryAfterMs = Number(res.headers.get('retry-after')) * 1000;
      if (res.status === 429 && (retryAfterMs > MAX_RETRY_WAIT_MS || attempt >= 2)) {
        const wait = retryAfterMs > 0 ? ` for another ${Math.ceil(retryAfterMs / 60_000)} min` : '';
        throw new WclOutage(`Warcraft Logs is rate limiting logins${wait} (too many requests, not wrong credentials).`);
      }
      if (attempt >= 2) return res;
      await sleep(retryAfterMs > 0 && retryAfterMs <= MAX_RETRY_WAIT_MS ? retryAfterMs : this.loginRetryMs * 2 ** attempt);
    }
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    this.tokenFetch ??= (async () => {
      try {
        const res = await this.login();
        // The body may echo what was sent; only the status goes into the message.
        if ([400, 401, 403].includes(res.status)) throw new Error(`Warcraft Logs refused the v2 client credentials (${res.status}). Check WCL_CLIENT_ID and WCL_CLIENT_SECRET.`);
        if (!res.ok) throw new Error(`Warcraft Logs v2 login failed (${res.status}). Try again in a few minutes.`);
        const body = (await res.json()) as { access_token?: string; expires_in?: number };
        if (!body.access_token) throw new Error('Warcraft Logs gave no v2 access token.');
        const lifetime = (body.expires_in ?? 3600) * 1000;
        this.token = { value: body.access_token, expiresAt: Date.now() + Math.max(lifetime - TOKEN_MARGIN_MS, lifetime / 2) };
        return body.access_token;
      } finally {
        this.tokenFetch = undefined;
      }
    })();
    return this.tokenFetch;
  }

  /**
   * One GraphQL request: a fresh token on 401, retries on timeouts, 429 and 5xx as in the v1 client. A place in the
   * limiter is held only while a request is in flight, not during the waits between tries.
   */
  async query<T>(query: string, variables: Record<string, unknown> = {}, points = POINTS.usual): Promise<T> {
    countPoints(points);
    let refreshed = false;
    for (let attempt = 0; ; attempt++) {
      const token = await this.accessToken();
      const outcome = await this.limiter.run(async (): Promise<{ res: Response; text: string } | { error: Error }> => {
        try {
          const res = await fetch(`https://${this.host}/api/v2/client`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json', authorization: `Bearer ${token}` },
            body: JSON.stringify({ query, variables }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
          return { res, text: await res.text() };
        } catch (err) {
          return { error: err as Error };
        }
      });
      if ('error' in outcome) {
        if (attempt < 2) {
          await sleep(2_000 * 2 ** attempt);
          continue;
        }
        const why = outcome.error.name === 'TimeoutError' ? 'no answer in time' : outcome.error.message;
        throw new WclOutage(`Couldn't reach Warcraft Logs (${why}).`);
      }
      const { res, text } = outcome;
      if (res.status === 401 && !refreshed) {
        // Expired or revoked early: one new token, then give up.
        refreshed = true;
        this.token = undefined;
        continue;
      }
      if (res.status === 429 && attempt < 4) {
        const retryAfter = Number(res.headers.get('retry-after'));
        if (retryAfter * 1000 > MAX_RETRY_WAIT_MS) {
          console.warn(`Warcraft Logs v2 rate limited for ${Math.round(retryAfter)} s`);
          throw new WclOutage(`Warcraft Logs is rate limiting rankings requests for another ${Math.ceil(retryAfter / 60)} min.`);
        }
        await sleep(retryAfter > 0 ? retryAfter * 1000 : 15_000 * 2 ** attempt);
        continue;
      }
      if (res.status >= 500 && attempt < 2) {
        await sleep(2_000 * 2 ** attempt);
        continue;
      }
      if (res.status === 401 || res.status === 403) throw new Error(`Warcraft Logs refused the v2 request (${res.status}). Check WCL_CLIENT_ID and WCL_CLIENT_SECRET.`);
      if (!res.ok) throw new (res.status === 429 ? WclOutage : Error)(`Warcraft Logs v2 failed (${res.status}): ${text.slice(0, 200)}`);
      const body = JSON.parse(text) as { data?: T; errors?: { message: string }[] };
      if (body.errors?.length) throw new Error(`Warcraft Logs v2: ${body.errors[0].message}`);
      return body.data as T;
    }
  }

  private points?: { at: number; left: Promise<number> };
  /** What is left of the account's points this hour (v1 requests with a key of the same account use them too), asked once a minute at most. */
  pointsLeft(): Promise<number> {
    if (!this.points || Date.now() - this.points.at > POINTS_TTL_MS) {
      const left = this.query<{ rateLimitData: { limitPerHour: number; pointsSpentThisHour: number } }>('{ rateLimitData { limitPerHour pointsSpentThisHour } }').then(
        ({ rateLimitData: r }) => r.limitPerHour - r.pointsSpentThisHour,
      );
      left.catch(() => {});
      this.points = { at: Date.now(), left };
    }
    return this.points.left;
  }

  /** Disk-cached (shared with v1's cache folder); `ttl` decides by the answer how long it's good. */
  private async cached<T>(key: string, ttl: (data: T) => number, fetchIt: () => Promise<T>): Promise<T> {
    const cacheKey = `${this.host}/v2/${key}`;
    const base = cachePath(cacheKey);
    const hit = await readCache<T>(base);
    if (hit && Date.now() - hit.mtimeMs < ttl(hit.data)) return hit.data;
    const pending = this.inflight.get(cacheKey);
    if (pending) return pending as Promise<T>;
    const fetching = (async () => {
      const data = await fetchIt();
      await writeCache(base, data);
      return data;
    })();
    this.inflight.set(cacheKey, fetching);
    try {
      return await fetching;
    } finally {
      this.inflight.delete(cacheKey);
    }
  }

  /** Rankings of a class and spec on a boss, 100 per page, in v1's shape. */
  async rankings(encounterId: number, classId: number, specId: number, page = 1, metric: 'dps' | 'hps' = 'dps'): Promise<WclRankingsResponse> {
    if (!this.configured()) return this.missing(noRankings<WclRanking>());
    const names = classSpecNames(classId, specId);
    if (!names) return noRankings();
    return this.cached(
      `rankings/${encounterId}/${names.className}/${names.specName}/${metric}/${page}`,
      (r) => (r.rankings.length ? RANKINGS_TTL_MS : EMPTY_TTL_MS),
      async () => {
        const data = await this.query<{ worldData: { encounter: { characterRankings: RankingsJson<CharacterRankingRow> } | null } }>(
          `query ($id: Int!, $className: String!, $specName: String!, $metric: CharacterRankingMetricType, $page: Int) {
            worldData { encounter(id: $id) { characterRankings(className: $className, specName: $specName, metric: $metric, page: $page) } }
          }`,
          { id: encounterId, ...names, metric, page },
        );
        const json = data.worldData.encounter?.characterRankings;
        if (!json?.rankings) return noRankings<WclRanking>();
        return {
          count: json.count ?? json.rankings.length,
          hasMorePages: !!json.hasMorePages,
          rankings: json.rankings.map((r): WclRanking => {
            const ids = classSpecIds(r.class, r.spec);
            return {
              name: r.name,
              class: ids.classId,
              spec: ids.specId,
              total: r.amount,
              duration: r.duration,
              reportID: r.report.code,
              fightID: r.report.fightID,
              serverName: r.server?.name,
              regionName: r.server?.region,
              guildName: r.guild?.name ?? undefined,
              itemLevel: r.bracketData,
              ...(r.hidden ? { hidden: true } : {}),
            };
          }),
        };
      },
    );
  }

  /** Whole-raid rankings: fastest kills, or cleanest (least damage taken, fewest deaths). */
  async raidRankings(encounterId: number, metric: 'speed' | 'execution', page = 1): Promise<WclRaidRankingsResponse> {
    if (!this.configured()) return this.missing(noRankings<WclRaidRanking>());
    return this.cached(
      `raid-rankings/${encounterId}/${metric}/${page}`,
      (r) => (r.rankings.length ? RANKINGS_TTL_MS : EMPTY_TTL_MS),
      async () => {
        const data = await this.query<{ worldData: { encounter: { fightRankings: RankingsJson<FightRankingRow> } | null } }>(
          `query ($id: Int!, $metric: FightRankingMetricType, $page: Int) {
            worldData { encounter(id: $id) { fightRankings(metric: $metric, page: $page) } }
          }`,
          { id: encounterId, metric, page },
        );
        const json = data.worldData.encounter?.fightRankings;
        if (!json?.rankings) return noRankings<WclRaidRanking>();
        return {
          count: json.count ?? json.rankings.length,
          hasMorePages: !!json.hasMorePages,
          rankings: json.rankings.map(
            (r): WclRaidRanking => ({
              reportID: r.report.code,
              fightID: r.report.fightID,
              startTime: r.startTime,
              reportStart: r.report.startTime,
              duration: r.duration,
              damageTaken: r.damageTaken,
              deaths: r.deaths,
              tanks: r.tanks,
              healers: r.healers,
              melee: r.melee,
              ranged: r.ranged,
              size: r.size,
              guildName: r.guild?.name ?? undefined,
              serverName: r.server?.name,
              regionName: r.server?.region,
            }),
          ),
        };
      },
    );
  }

  /** A region's server slugs by name (lower case), from Warcraft Logs' server list. */
  private regionSlugs(region: string) {
    const key = region.toUpperCase();
    const kept = this.slugs.get(key);
    // Asked again now and then: `cached` knows how long the list itself holds.
    if (!kept || Date.now() - kept.at > EMPTY_TTL_MS) {
      const list = this.cached<[string, string][]>(`servers/${key}`, (l) => (l.length ? SERVERS_TTL_MS : EMPTY_TTL_MS), async () => {
        const regions = (await this.query<{ worldData: { regions: { id: number; slug: string }[] } }>('{ worldData { regions { id slug } } }')).worldData.regions;
        const id = regions.find((r) => r.slug.toUpperCase() === key)?.id;
        const pairs: [string, string][] = [];
        for (let page = 1; id !== undefined && page <= 20; page++) {
          const servers = (
            await this.query<{ worldData: { region: { servers: { has_more_pages: boolean; data: { name: string; slug: string }[] } } | null } }>(
              `query ($id: Int!, $page: Int) { worldData { region(id: $id) { servers(limit: 100, page: $page) { has_more_pages data { name slug } } } } }`,
              { id, page },
            )
          ).worldData.region?.servers;
          for (const s of servers?.data ?? []) pairs.push([s.name.toLowerCase(), s.slug]);
          if (!servers?.has_more_pages) break;
        }
        return pairs;
      }).then((pairs) => new Map(pairs));
      // A failed lookup is tried again next time; the guess below is used meanwhile.
      list.catch(() => this.slugs.delete(key));
      this.slugs.set(key, { at: Date.now(), list });
    }
    return this.slugs.get(key)!.list;
  }

  private regions = new Map<string, Promise<string | undefined>>();

  /** The region a report was uploaded to ("us", "eu"...), once per report; undefined without credentials or on failure. */
  reportRegion(code: string): Promise<string | undefined> {
    if (!this.configured()) return Promise.resolve(undefined);
    let region = this.regions.get(code);
    if (!region) {
      region = this.query<{ reportData: { report: { region?: { slug: string } | null } | null } }>(
        'query ($code: String!) { reportData { report(code: $code) { region { slug } } } }',
        { code },
      )
        .then((d) => d.reportData.report?.region?.slug.toLowerCase())
        .catch(() => {
          // Tried again next time.
          this.regions.delete(code);
          return undefined;
        });
      this.regions.set(code, region);
      // One per report looked up: the oldest go first (Map keeps insertion order).
      if (this.regions.size > REGIONS_KEPT) this.regions.delete(this.regions.keys().next().value!);
    }
    return region;
  }

  /** A server's slug from its name as logs show it. */
  async serverSlug(server: string, region: string) {
    const known = await this.regionSlugs(region).catch(() => undefined);
    return known?.get(server.trim().toLowerCase()) ?? slugify(server);
  }

  /**
   * The characters Warcraft Logs ranked in a report, as [id, name (lower case), server slug, region (upper case)]. Cached: once the
   * report's kills are ranked the list doesn't change. Read during the raid it can lack people, so while the one `wanted`
   * isn't on it, it's asked for again soon.
   */
  private rankedCharacters(code: string, wanted: (c: [number, string, string, string]) => boolean) {
    return this.cached<[number, string, string, string][]>(`ranked-characters/${code}`, (l) => (l.some(wanted) ? RANKINGS_TTL_MS : EMPTY_TTL_MS), async () => {
      const data = await this.query<{ reportData: { report: { rankedCharacters: { id: number; name: string; server: { slug: string; region: { slug: string } | null } | null }[] | null } | null } }>(
        'query ($code: String!) { reportData { report(code: $code) { rankedCharacters { id name server { slug region { slug } } } } } }',
        { code },
      );
      return (data.reportData.report?.rankedCharacters ?? []).map((c) => [c.id, c.name.toLowerCase(), c.server?.slug ?? '', (c.server?.region?.slug ?? '').toUpperCase()]);
    });
  }

  /**
   * A character's v2 ID. WoW Forever's characters (two-part names on the "Normal" and "PvP" servers) aren't found
   * by name, server and region, only by ID, so a report they were ranked in is asked first (one request for the
   * whole raid), then the name lookup, which works for other games.
   */
  async characterId(name: string, serverSlug: string, region: string, report?: string): Promise<number | undefined> {
    if (report) {
      const lower = name.toLowerCase();
      const wanted = region.toUpperCase();
      const isThem = ([, n, s, r]: [number, string, string, string]) => n === lower && s === serverSlug && r === wanted;
      const ranked = await this.rankedCharacters(report, isThem).catch(() => undefined);
      const hit = ranked?.find(isThem);
      if (hit) return hit[0];
      // A report is from one region: asking for the character by name in another one is a wasted request.
      const elsewhere = ranked?.length ? ranked.every(([, , , r]) => r && r !== wanted) : ranked && ((await this.reportRegion(report))?.toUpperCase() ?? wanted) !== wanted;
      if (elsewhere) return undefined;
    }
    const data = await this.query<{ characterData: { character: { id: number } | null } }>(
      'query ($name: String!, $serverSlug: String!, $serverRegion: String!) { characterData { character(name: $name, serverSlug: $serverSlug, serverRegion: $serverRegion) { id } } }',
      { name, serverSlug, serverRegion: region },
    );
    return data.characterData.character?.id;
  }

  /**
   * A character's ranked kills in a zone (default: Warcraft Logs' current one), every kill of every
   * boss, in v1's shape. Empty when the character isn't on that server and region. `report`: a report
   * the character is in, where WoW Forever's characters are found (see characterId).
   */
  async parses(name: string, server: string, region: string, zone?: number, metric: 'dps' | 'hps' = 'dps', report?: string): Promise<WclParse[]> {
    if (!this.configured()) return this.missing([] as WclParse[]);
    const serverSlug = await this.serverSlug(server, region);
    const who = `${region}/${serverSlug}/${name.toLowerCase()}`;
    return this.cached(
      `parses/${who}/${zone ?? 0}/${metric}`,
      (p) => (p.length ? RANKINGS_TTL_MS : EMPTY_TTL_MS),
      async () => {
        // Not found is remembered with the log it was looked up through: another log may have them.
        const id = await this.cached(`character-id/${who}/${report ?? ''}`, (x) => (x === null ? EMPTY_TTL_MS : RANKINGS_TTL_MS), async () => (await this.characterId(name, serverSlug, region, report)) ?? null);
        if (id === null) throw new NotFound();
        // The zone's bosses and how often the character killed each; then every kill of those.
        const first = await this.query<{ characterData: { character: { zoneRankings: ZoneRankingsJson } | null } }>(
          `query ($id: Int!, $metric: CharacterPageRankingMetricType, $zone: Int) {
            characterData { character(id: $id) { zoneRankings(metric: $metric, zoneID: $zone) } }
          }`,
          { id, metric, zone: zone ?? 0 },
        );
        const bosses = (first.characterData.character?.zoneRankings?.rankings ?? []).filter((r) => (r.totalKills ?? 0) > 0).map((r) => r.encounter);
        if (!bosses.length) return [];
        const fields = bosses.map((b, i) => `e${i}: encounterRankings(encounterID: ${Math.trunc(b.id)}, metric: $metric)`).join('\n');
        const second = await this.query<{ characterData: { character: Record<string, EncounterRankingsJson> | null } }>(
          `query ($id: Int!, $metric: CharacterRankingMetricType) {
            characterData { character(id: $id) { ${fields} } }
          }`,
          { id, metric },
          POINTS.bossParses,
        );
        const character = second.characterData.character ?? {};
        return bosses.flatMap((boss, i) =>
          (character[`e${i}`]?.ranks ?? []).map((k): WclParse => {
            const outOf = k.rankTotalParses ?? k.historicalTotalParses;
            return {
              encounterID: boss.id,
              encounterName: boss.name,
              spec: k.spec,
              reportID: k.report.code,
              fightID: k.report.fightID,
              characterName: name,
              server,
              percentile: k.rankPercent,
              total: k.amount,
              duration: k.duration,
              startTime: k.startTime,
              ilvlKeyOrPatch: k.bracketData,
              // v2 gives the percentile and how many parses there are; the rank follows from them.
              ...(outOf ? { outOf, rank: rankOf(k.rankPercent, outOf) } : {}),
              ...(k.todayTotalParses && k.todayPercent !== undefined
                ? { today: { percentile: k.todayPercent, outOf: k.todayTotalParses, rank: rankOf(k.todayPercent, k.todayTotalParses) } }
                : {}),
              // Fresh rankings: the kill is listed with 0 % out of 0 parses until Warcraft Logs works them out.
              ...(outOf ? {} : { pending: true }),
            };
          }),
        );
      },
    ).catch((err: unknown) => {
      if (err instanceof NotFound) return [];
      throw err;
    });
  }

  /**
   * Everyone's DPS percentile on a report's kills, in one request (10 to 40 points, where `parses` takes about 13 per
   * player and zone). Whole numbers: `WclParse.percentile` rounded down, measured on 273 kills in 5 raids (2 January 2027: all
   * but a few the same). That takes `compare: Rankings` with `timeframe: Historical`: `Parses` counts every kill of
   * every player, a point off on average, and the default timeframe is further off still. Works for every log
   * of a raid, not only the one Warcraft Logs ranked. A new log's percentiles can take more than a day, longer than in
   * `parses`: while some of `kills` (the fights wanted) lack them, the answer is asked for again soon.
   */
  async reportPercentiles(code: string, kills: number[]): Promise<ReportPercentile[]> {
    if (!this.configured()) return this.missing([] as ReportPercentile[]);
    const complete = (rows: ReportPercentile[]) => kills.every((id) => rows.some((r) => r.fight === id)) && rows.every((r) => r.percentile !== undefined || !kills.includes(r.fight));
    return this.cached(`report-parses/${code}`, (rows) => (complete(rows) ? RANKINGS_TTL_MS : EMPTY_TTL_MS), async () => {
      type Row = { name: string; server?: { name: string } | null; rankPercent?: number | string | null; totalParses?: number };
      const data = await this.query<{
        reportData: { report: { rankings: { data?: { fightID: number; roles?: Record<string, { characters?: Row[] }> }[] } | null } | null };
      }>('query ($code: String!) { reportData { report(code: $code) { rankings(playerMetric: dps, compare: Rankings, timeframe: Historical) } } }', { code }, POINTS.reportPercentiles);
      return (data.reportData.report?.rankings?.data ?? []).flatMap((f) =>
        Object.values(f.roles ?? {})
          .flatMap((role) => role.characters ?? [])
          .map((c): ReportPercentile => ({
            fight: f.fightID,
            name: c.name,
            server: c.server?.name ?? '',
            // "-" out of no parses: not worked out yet.
            ...(typeof c.rankPercent === 'number' && c.totalParses ? { percentile: c.rankPercent } : {}),
          })),
      );
    });
  }

  /** Every guild on these servers (server ID -> name). Cached for a day per server. */
  async guildsOn(servers: Record<number, string>): Promise<GuildRef[]> {
    if (!this.configured()) return this.missing([] as GuildRef[]);
    const lists = await Promise.all(
      Object.entries(servers).map(async ([id, server]) => {
        const guilds = await this.cached<[number, string][]>(`server-guilds/${id}`, (l) => (l.length ? SERVER_GUILDS_TTL_MS : EMPTY_TTL_MS), async () => {
          const page = async (n: number) =>
            (
              await this.query<{ guildData: { guilds: { last_page: number; data: { id: number; name: string }[] } | null } }>(
                'query ($id: Int!, $page: Int) { guildData { guilds(serverID: $id, limit: 100, page: $page) { last_page data { id name } } } }',
                { id: Number(id), page: n },
              )
            ).guildData.guilds;
          const first = await page(1);
          const rest = await Promise.all(Array.from({ length: Math.min(first?.last_page ?? 1, MAX_LIST_PAGES) - 1 }, (_, i) => page(i + 2)));
          // Warcraft Logs keeps deleted guilds in the list under this name.
          return [first, ...rest].flatMap((p) => p?.data ?? []).filter((g) => g.name !== 'DELETED').map((g): [number, string] => [g.id, g.name]);
        });
        return guilds.map(([gid, name]): GuildRef => ({ id: gid, name, server }));
      }),
    );
    return lists.flat();
  }

  /** A guild's characters, by the guild's ID, without those hidden on Warcraft Logs. */
  async guildCharacters(guildId: number): Promise<CharacterRef[]> {
    if (!this.configured()) return this.missing([] as CharacterRef[]);
    return this.cached(`guild-characters/${guildId}`, (l) => (l.length ? RANKINGS_TTL_MS : EMPTY_TTL_MS), async () => {
      const out: CharacterRef[] = [];
      for (let page = 1; page <= 20; page++) {
        const list = (
          await this.query<{ characterData: { characters: { has_more_pages: boolean; data: { id: number; name: string; classID: number; hidden: boolean }[] } | null } }>(
            'query ($id: Int!, $page: Int) { characterData { characters(guildID: $id, limit: 100, page: $page) { has_more_pages data { id name classID hidden } } } }',
            { id: guildId, page },
          )
        ).characterData.characters;
        for (const c of list?.data ?? []) if (!c.hidden) out.push({ id: c.id, name: c.name, className: CLASSES[c.classID]?.slug ?? '' });
        if (!list?.has_more_pages) break;
      }
      return out;
    });
  }

  /** A character and their latest logs; undefined when there's no such character (or no credentials). */
  async characterReports(id: number, limit = 20): Promise<CharacterReports | undefined> {
    if (!this.configured()) return this.missing(undefined);
    const found = await this.cached<CharacterReports | null>(`character-reports/${id}/${limit}`, () => RECENT_REPORTS_TTL_MS, async () => {
      const c = (
        await this.query<{
          characterData: { character: { name: string; classID: number; hidden: boolean; server: { name: string }; recentReports: { data: { code: string; startTime: number }[] } | null } | null };
        }>(
          'query ($id: Int!, $limit: Int) { characterData { character(id: $id) { name classID hidden server { name } recentReports(limit: $limit) { data { code startTime } } } } }',
          { id, limit },
        )
      ).characterData.character;
      if (!c) return null;
      const reports = [...(c.recentReports?.data ?? [])].sort((a, b) => b.startTime - a.startTime).map((r) => r.code);
      return { name: c.name, className: CLASSES[c.classID]?.slug ?? '', server: c.server.name, hidden: c.hidden, reports };
    });
    return found ?? undefined;
  }

  /** A report's kills and who was in them (about 3 points). Kept for good once the report is finished. */
  async reportKills(code: string): Promise<ReportKills | undefined> {
    if (!this.configured()) return this.missing(undefined);
    const live = (r: ReportKills | null) => (!r ? EMPTY_TTL_MS : r.readAt - r.end < LIVE_REPORT_MS ? LIVE_REPORT_TTL_MS : Infinity);
    const found = await this.cached<ReportKills | null>(`report-kills/${code}`, live, async () => {
      const r = (
        await this.query<{
          reportData: {
            report: {
              title: string;
              startTime: number;
              endTime: number;
              guild: { id: number } | null;
              fights: { id: number; encounterID: number; name: string; startTime: number; endTime: number; friendlyPlayers: number[] | null }[] | null;
              masterData: { actors: { id: number; name: string; server: string | null; icon: string | null }[] | null } | null;
            } | null;
          };
        }>(
          `query ($code: String!) { reportData { report(code: $code) {
            title startTime endTime guild { id }
            fights(killType: Kills) { id encounterID name startTime endTime friendlyPlayers }
            masterData { actors(type: "Player") { id name server icon } }
          } } }`,
          { code },
        )
      ).reportData.report;
      if (!r) return null;
      const kills = (r.fights ?? []).map((f) => ({ id: f.id, encounterId: f.encounterID, name: f.name, start: f.startTime, end: f.endTime, players: f.friendlyPlayers ?? [] }));
      const inKill = new Set(kills.flatMap((k) => k.players));
      const players = (r.masterData?.actors ?? []).filter((a) => inKill.has(a.id)).map((a) => ({ id: a.id, name: a.name, server: a.server ?? '', icon: a.icon ?? '' }));
      return { title: r.title, start: r.startTime, end: r.endTime, ...(r.guild ? { guildId: r.guild.id } : {}), readAt: Date.now(), kills, players };
    });
    return found ?? undefined;
  }

  /** A guild's report codes by the guild's ID, newest first, with their end (epoch ms). Cached for 5 minutes. */
  async guildReportsById(guildId: number, limit: number): Promise<{ code: string; end: number }[]> {
    if (!this.configured()) return this.missing([] as { code: string; end: number }[]);
    return this.cached(`guild-reports-by-id/${guildId}/${limit}`, () => RECENT_REPORTS_TTL_MS, async () => {
      const data = await this.query<{ reportData: { reports: { data: { code: string; startTime: number; endTime: number }[] } | null } }>(
        'query ($id: Int!, $limit: Int) { reportData { reports(guildID: $id, limit: $limit) { data { code startTime endTime } } } }',
        { id: guildId, limit },
      );
      return [...(data.reportData.reports?.data ?? [])].sort((a, b) => b.startTime - a.startTime).map((r) => ({ code: r.code, end: r.endTime }));
    });
  }

  /** A guild's reports (newest first), optionally in one zone. Cached for an hour. */
  async guildReports(guildName: string, serverSlug: string, region: string, zoneId?: number): Promise<GuildReport[]> {
    if (!this.configured()) return this.missing([] as GuildReport[]);
    return this.cached(
      `guild-reports/${region}/${serverSlug}/${guildName.toLowerCase()}/${zoneId ?? 0}`,
      (r) => (r.length ? GUILD_REPORTS_TTL_MS : EMPTY_TTL_MS),
      async () => {
        const data = await this.query<{
          reportData: { reports: { data: { code: string; title: string; startTime: number; endTime: number; zone: { id: number } | null; owner: { name: string } | null }[] } | null };
        }>(
          `query ($guildName: String!, $serverSlug: String!, $region: String!, $zone: Int) {
            reportData { reports(guildName: $guildName, guildServerSlug: $serverSlug, guildServerRegion: $region, zoneID: $zone, limit: 100) {
              data { code title startTime endTime zone { id } owner { name } }
            } }
          }`,
          { guildName, serverSlug, region, zone: zoneId ?? 0 },
        );
        return (data.reportData.reports?.data ?? []).map((r) => ({
          id: r.code,
          title: r.title,
          owner: r.owner?.name ?? '',
          start: r.startTime,
          end: r.endTime,
          zone: r.zone?.id ?? 0,
        }));
      },
    );
  }
}

let shared: WclV2 | undefined;
/** The server's v2 client (credentials from the environment), made on first use. */
export function wclV2(): WclV2 {
  shared ??= new WclV2();
  return shared;
}
