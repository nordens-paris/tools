// Minimal Warcraft Logs v1 API client with an on-disk cache (gzipped JSON).
//
// Reports don't change once a fight is logged, so report data is cached forever (except the fight
// list of a report that may still be logging). Rankings change over time and are cached for a few
// hours. The cache holds public report data only and is shared by every API key.
//
// Rate limits: each response carries x-ratelimit-limit/-remaining for a short (about a minute)
// window; the client slows down before running out. Warcraft Logs also has an hourly points
// budget per key (1,000 on new keys, 3,600 on older ones) that v1 doesn't report, so requests per hour are
// counted here as an estimate.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

import { game } from '../game.ts';
import { Limiter, WclOutage, allPages, debuffsOnFilter, fetchJson, reportOfEndpoint, sleep, slimEvent } from './fetchCore.ts';
import { pullInfos, raidBossesOnly } from './forever.ts';
import { countCall } from './meter.ts';
import { shippedAnswer } from './shippedLogs.ts';
import type {
  WclCombatantInfo,
  WclEvent,
  WclFightsResponse,
  WclParse,
  WclRaidRankingsResponse,
  WclRankingsResponse,
  WclTableAuras,
  WclTableEntries,
} from './types.ts';
import { rankingsFromV2, wclV2 } from './v2.ts';

/** Where the caches live: `.cache`, or PARSE_MIRROR_CACHE (tests point it at an empty folder). */
export const CACHE_ROOT = path.resolve(process.env.PARSE_MIRROR_CACHE ?? '.cache');
const CACHE_DIR = path.join(CACHE_ROOT, 'wcl');
export const RANKINGS_TTL_MS = 6 * 60 * 60 * 1000;
/** Fight list of a report that ended less than this long ago: it may still be logging. */
const LIVE_REPORT_MS = 12 * 60 * 60 * 1000;
const LIVE_FIGHTS_TTL_MS = 5 * 60 * 1000;
/** Requests at once per API key. Each takes ~0.4 s, so this sets the speed; the per-minute window still applies. */
const MAX_CONCURRENT = Number(process.env.WCL_CONCURRENCY ?? 8);
/** Requests at once over all keys (the server's own and visitors'), so many visitors can't swamp the server. */
const MAX_CONCURRENT_ALL = MAX_CONCURRENT * 3;
/** Pause when the short window has fewer requests left than this. */
const WINDOW_RESERVE = 25;
const WINDOW_MS = 60 * 1000;

/** Rate-limit state per API key (by hash, so keys aren't kept in memory as-is). */
interface Quota {
  limit?: number;
  remaining?: number;
  updatedAt: number;
  /** Timestamps of requests sent in the last hour. */
  sent: number[];
}
const quotas = new Map<string, Quota>();
/** Kept per key at most: keys not used for an hour go first. */
const KEYS_KEPT = 1000;

/**
 * Warcraft Logs also rate limits single endpoints (character parses, after many lookups) for a quarter of an hour or
 * more. A Retry-After longer than MAX_RETRY_WAIT_MS (fetchCore.ts) isn't waited out (that left pages stuck on "Fetching
 * logs"): those calls fail fast until the time is up instead.
 * Per API key (hash) and endpoint kind ("parses/character"): rate limited until this time.
 */
const blockedUntil = new Map<string, number>();

export interface QuotaStatus {
  /** Short-window limit and what's left, as last reported by Warcraft Logs. */
  windowLimit?: number;
  windowRemaining?: number;
  requestsLastHour: number;
}

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);
export const cachePath = (key: string) => path.join(CACHE_DIR, crypto.createHash('sha1').update(key).digest('hex'));

/**
 * Answers read or written lately, parsed, in front of the disk cache: the top players of a boss come back in the next
 * analysis of it, and unzipping and parsing them again was a quarter of a cached analysis's CPU. Oldest out first, by
 * the size of their JSON (in memory they take about twice that). Callers share these objects, so they never change
 * them; the tests freeze them (PARSE_MIRROR_FREEZE_CACHE) to catch one that does.
 */
const memory = new Map<string, { data: unknown; mtimeMs: number; size: number }>();
const MEMORY_MAX_BYTES = Number(process.env.WCL_MEMORY_CACHE_MB ?? 32) * 1024 * 1024;
let memoryBytes = 0;
const FREEZE = !!process.env.PARSE_MIRROR_FREEZE_CACHE;

function deepFreeze(value: unknown) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
}

function remember(base: string, data: unknown, mtimeMs: number, size: number) {
  if (size > MEMORY_MAX_BYTES / 4) return;
  if (FREEZE) deepFreeze(data);
  forget(base);
  memory.set(base, { data, mtimeMs, size });
  memoryBytes += size;
  for (const [key, entry] of memory) {
    if (memoryBytes <= MEMORY_MAX_BYTES) break;
    memory.delete(key);
    memoryBytes -= entry.size;
  }
}

function forget(base: string) {
  const old = memory.get(base);
  if (!old) return;
  memory.delete(base);
  memoryBytes -= old.size;
}

/**
 * A cached response: from memory, else from disk, gzipped (event data shrinks about 10x) or plain JSON from older caches,
 * else from the guild's logs that came with this version (shippedLogs.ts).
 */
export async function readCache<T>(base: string): Promise<{ data: T; mtimeMs: number } | undefined> {
  const kept = memory.get(base);
  if (kept) {
    // Most recently used last.
    memory.delete(base);
    memory.set(base, kept);
    return { data: kept.data as T, mtimeMs: kept.mtimeMs };
  }
  for (const [ext, zipped] of [['.json.gz', true], ['.json', false]] as const) {
    try {
      const [stat, buf] = await Promise.all([fs.stat(base + ext), fs.readFile(base + ext)]);
      const text = (zipped ? await gunzip(buf) : buf).toString('utf8');
      const data = JSON.parse(text) as T;
      remember(base, data, stat.mtimeMs, text.length);
      return { data, mtimeMs: stat.mtimeMs };
    } catch {
      // Not there (or broken): try the next format.
    }
  }
  const shipped = await shippedAnswer(path.basename(base));
  if (shipped) {
    remember(base, shipped.data, shipped.savedAt, shipped.size);
    return { data: shipped.data as T, mtimeMs: shipped.savedAt };
  }
  return undefined;
}

let writeWarned = false;
/**
 * Writes to a temp file and renames, so a concurrent read never sees half a file. A disk that is full or can't be written
 * to costs only the copy: the answer is already here, so it's used (and warned about once).
 */
export async function writeCache(base: string, data: unknown) {
  const tmp = `${base}.${process.pid}.${crypto.randomUUID()}.tmp`;
  const text = JSON.stringify(data);
  remember(base, data, Date.now(), text.length);
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(tmp, await gzip(text));
    await fs.rename(tmp, `${base}.json.gz`);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    if (!writeWarned) console.warn(`Couldn't write to the Warcraft Logs cache: ${(err as Error).message}`);
    writeWarned = true;
  }
}

/** Oldest responses go first when the cache outgrows this. A kill's raid-wide events are a few MB. */
const CACHE_MAX_BYTES = Number(process.env.WCL_CACHE_MB ?? 2048) * 1024 * 1024;

/** Trims the disk caches (Warcraft Logs answers, armory lookups) to their size limit; run at startup and hourly. */
export async function pruneCache(dirs = [CACHE_DIR, path.join(CACHE_ROOT, 'armory')]) {
  // Oldest first across the caches. A file another request removed meanwhile is just left out.
  const lists = await Promise.all(dirs.map(async (dir) => ((await fs.readdir(dir).catch(() => [] as string[])) as string[]).map((name) => path.join(dir, name))));
  const files = (await Promise.all(lists.flat().map(async (file) => ({ file, ...(await fs.stat(file).catch(() => ({ size: 0, mtimeMs: 0 }))) })))).filter((f) => f.size);
  let total = files.reduce((sum, f) => sum + f.size, 0);
  for (const f of files.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (total <= CACHE_MAX_BYTES) break;
    await fs.rm(f.file, { force: true });
    total -= f.size;
  }
}

/**
 * Fight lists parsed in the last few minutes. Every report request checks the report's language
 * in its fight list, so a kill read it from the disk cache a dozen times: about 30 ms of CPU here,
 * and much more on the hosted site's tenth of a core.
 */
const fightLists = new Map<string, { at: number; list: WclFightsResponse }>();
/** Those still being read, per key: a refusal of one visitor's key mustn't reach another's (as `inflight`). */
const fightListsInFlight = new Map<string, Promise<WclFightsResponse>>();
const FIGHT_LISTS_KEPT = 200;

/**
 * Report data requests in flight, so identical concurrent requests share one fetch. Per key: if Warcraft Logs refuses
 * one visitor's key, another visitor asking for the same thing at the same time mustn't get that refusal.
 */
const inflight = new Map<string, Promise<unknown>>();

/** All keys together, and each key on its own: one visitor's busy or rate-limited key doesn't hold up the others. */
const allKeys = new Limiter(MAX_CONCURRENT_ALL);
const perKey = new Map<string, Limiter>();
function limiterFor(keyId: string): Pick<Limiter, 'run'> {
  let own = perKey.get(keyId);
  if (!own) {
    own = new Limiter(MAX_CONCURRENT);
    perKey.set(keyId, own);
  }
  const mine = own;
  return { run: (fn) => mine.run(() => allKeys.run(fn)) };
}

/** Forgets keys not used for an hour, once many have been seen (visitors bring their own). */
function forgetOldKeys() {
  if (quotas.size <= KEYS_KEPT) return;
  const hourAgo = Date.now() - 60 * 60 * 1000;
  for (const [keyId, q] of quotas) {
    if ((q.sent.at(-1) ?? 0) > hourAgo) continue;
    quotas.delete(keyId);
    perKey.delete(keyId);
  }
  for (const [blockKey, until] of blockedUntil) if (until < Date.now()) blockedUntil.delete(blockKey);
}


/** Warcraft Logs says this key has made too many requests: another key may still be allowed to ask. */
export class RateLimited extends WclOutage {}

/**
 * Warcraft Logs refuses this server's address, whatever the key, until this time. Every request then fails at once: asking
 * on, with the reserve or visitors' keys, is refused too and may make the block last longer.
 */
let ipBlockedUntil = 0;
/** For a block that doesn't say how long it lasts. */
const IP_BLOCK_MS = 10 * 60_000;
const ipBlocked = () => new WclOutage(`Warcraft Logs is blocking this server's address after too many requests, whatever the API key, for another ${Math.max(1, Math.ceil((ipBlockedUntil - Date.now()) / 60_000))} min.`);

/** A second key, asked only while the first is rate limited. `allowed`: whether it can spare a request (see serverKeys.ts). */
export interface ReserveKey {
  client: WclClient;
  allowed: () => Promise<boolean>;
}

export class WclClient {
  private keyId: string;
  /** Told the cache path of every report answer asked for (scripts/prefetch-guild-logs.ts collects them). */
  onReportData?: (base: string) => void;

  constructor(
    private apiKey: string,
    // Dev scripts pass process.env.WCL_HOST, which may be unset; the game profile has the default.
    private host: string = game.reportHost,
    private reserve?: ReserveKey,
  ) {
    this.host ||= game.reportHost;
    if (!apiKey) throw new Error('WCL_API_KEY is not set (see .env.example)');
    this.keyId = crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
  }

  /** How much of this key's rate limit is used. */
  quota(): QuotaStatus {
    const q = quotas.get(this.keyId);
    const hourAgo = Date.now() - 60 * 60 * 1000;
    return { windowLimit: q?.limit, windowRemaining: q?.remaining, requestsLastHour: (q?.sent.filter((t) => t > hourAgo).length ?? 0) + (this.reserve?.client.quota().requestsLastHour ?? 0) };
  }

  /** One request with this key, or with the reserve while this one is rate limited. */
  private async ask(endpoint: string, query: URLSearchParams): Promise<unknown> {
    try {
      const withKey = new URLSearchParams(query);
      withKey.set('api_key', this.apiKey);
      return await this.fetchWithQuota(`https://${this.host}/v1/${endpoint}?${withKey}`, endpoint);
    } catch (err) {
      if (!(err instanceof RateLimited) || !this.reserve || !(await this.reserve.allowed().catch(() => false))) throw err;
      // Both refused: the first key's wait is the one to give.
      return this.reserve.client.ask(endpoint, query).catch(() => Promise.reject(err));
    }
  }

  private async fetchWithQuota(url: string, endpoint: string): Promise<unknown> {
    forgetOldKeys();
    const q = quotas.get(this.keyId) ?? { updatedAt: 0, sent: [] };
    quotas.set(this.keyId, q);
    const kind = endpoint.split('/').slice(0, 2).join('/');
    const blockKey = `${this.keyId} ${kind}`;
    // Its error texts reach visitors, so one that quotes the request mustn't hold the key.
    const withoutKey = (said: string) => said.replaceAll(this.apiKey, '…');
    const rateLimited = (until: number) =>
      new RateLimited(`Warcraft Logs is rate limiting ${kind} requests for another ${Math.ceil((until - Date.now()) / 60_000)} min.`);
    return fetchJson(url, limiterFor(this.keyId), {
      before: async () => {
        if (ipBlockedUntil > Date.now()) throw ipBlocked();
        const until = blockedUntil.get(blockKey) ?? 0;
        if (until > Date.now()) throw rateLimited(until);
        // Nearly out of the short window: wait for it to refill instead of getting a 429.
        const sinceUpdate = Date.now() - q.updatedAt;
        if (q.remaining !== undefined && q.remaining < WINDOW_RESERVE && sinceUpdate < WINDOW_MS) await sleep(WINDOW_MS - sinceUpdate);
        const now = Date.now();
        q.sent = q.sent.filter((t) => t > now - 60 * 60 * 1000);
        q.sent.push(now);
        countCall();
      },
      seen: (res) => {
        const limit = Number(res.headers.get('x-ratelimit-limit'));
        const remaining = Number(res.headers.get('x-ratelimit-remaining'));
        if (limit) Object.assign(q, { limit, remaining, updatedAt: Date.now() });
      },
      tooLong: (ms) => {
        blockedUntil.set(blockKey, Date.now() + ms);
        console.warn(`Warcraft Logs rate limited ${kind} for ${Math.round(ms / 1000)} s`);
        return rateLimited(Date.now() + ms);
      },
      ipBlocked: (ms) => {
        ipBlockedUntil = Date.now() + (ms ?? IP_BLOCK_MS);
        console.warn(`Warcraft Logs blocked this address for ${Math.round((ms ?? IP_BLOCK_MS) / 1000)} s`);
        return ipBlocked();
      },
      refused: (said) =>
        new Error(`Warcraft Logs refused the request${said ? ` (${withoutKey(said)})` : ''}. The key must be a v1 client key from your Warcraft Logs profile, and the report must be public.`),
      failed: (status, body) => new (status === 429 ? RateLimited : Error)(`Warcraft Logs ${endpoint} failed (${status}): ${withoutKey(body)}`),
    });
  }

  /** `slim` trims a response before it's cached (and is part of the cache key). */
  private async get<T>(
    endpoint: string,
    params: Record<string, string | number>,
    ttlMs?: number | ((cached: T, savedAt: number) => number | undefined),
    slim?: { key: string; apply: (data: T) => T },
  ): Promise<T> {
    // translate=true makes non-English logs return English ability names. Only use it when
    // needed: it maps to modern names, which we then fix up by spell ID (see spellName()).
    const report = reportOfEndpoint(endpoint);
    const all = report && (await this.fights(report)).lang !== 'en' ? { ...params, translate: 'true' } : params;
    const query = new URLSearchParams(Object.entries(all).map(([k, v]) => [k, String(v)]));
    const cacheKey = `${this.host}/v1/${endpoint}?${query}${slim ? `#${slim.key}` : ''}`;
    const base = cachePath(cacheKey);
    if (endpoint.startsWith('report/')) this.onReportData?.(base);

    const cached = await readCache<T>(base);
    if (cached) {
      const ttl = typeof ttlMs === 'function' ? ttlMs(cached.data, cached.mtimeMs) : ttlMs;
      if (ttl === undefined || Date.now() - cached.mtimeMs < ttl) return cached.data;
    }
    // A slimmed response can be made from the full one if that's cached (report data never changes).
    const full = slim && (await readCache<T>(cachePath(cacheKey.split('#')[0])));
    if (slim && full) {
      const data = slim.apply(full.data);
      await writeCache(base, data);
      return data;
    }

    const flightKey = `${this.keyId} ${cacheKey}`;
    const pending = inflight.get(flightKey);
    if (pending) return pending as Promise<T>;
    const fetching = (async () => {
      const raw = (await this.ask(endpoint, query)) as T;
      const data = slim ? slim.apply(raw) : raw;
      await writeCache(base, data);
      return data;
    })();
    inflight.set(flightKey, fetching);
    try {
      return await fetching;
    } finally {
      inflight.delete(flightKey);
    }
  }

  fights(report: string): Promise<WclFightsResponse> {
    const key = `${this.host}/${report}`;
    const kept = fightLists.get(key);
    if (kept && Date.now() - kept.at < LIVE_FIGHTS_TTL_MS) return Promise.resolve(kept.list);
    const flightKey = `${this.keyId} ${key}`;
    const pending = fightListsInFlight.get(flightKey);
    if (pending) return pending;
    // A list saved soon after the report's last fight may be missing later ones, however long ago
    // that was now; a copy saved well after it is final.
    const list = this.get<WclFightsResponse>(`report/fights/${report}`, {}, (cached, savedAt) =>
      cached.end && savedAt - cached.end < LIVE_REPORT_MS ? LIVE_FIGHTS_TTL_MS : undefined,
    )
      .then((raw) => {
        const read = raidBossesOnly(raw);
        fightLists.delete(key);
        fightLists.set(key, { at: Date.now(), list: read });
        // Oldest first (Map keeps insertion order).
        if (fightLists.size > FIGHT_LISTS_KEPT) fightLists.delete(fightLists.keys().next().value!);
        return read;
      })
      .finally(() => fightListsInFlight.delete(flightKey));
    fightListsInFlight.set(flightKey, list);
    return list;
  }

  table<T = WclTableEntries>(
    view: 'damage-done' | 'damage-taken' | 'healing' | 'casts' | 'buffs' | 'debuffs' | 'resources',
    report: string,
    params: Record<string, string | number>,
  ) {
    return this.get<T>(`report/tables/${view}/${report}`, params);
  }

  buffs(report: string, start: number, end: number, sourceId: number) {
    return this.table<WclTableAuras>('buffs', report, { start, end, sourceid: sourceId });
  }

  /**
   * Debuffs on enemies; with sourceName, only those that player applied. (With hostility=1 a
   * `sourceid` is read as an enemy's id, and `source.id` filters don't work in tables: by name does.)
   */
  bossDebuffs(report: string, start: number, end: number, sourceName?: string) {
    const params: Record<string, string | number> = { start, end, hostility: 1 };
    if (sourceName) params.filter = `source.name="${sourceName.replace(/"/g, '\\"')}"`;
    return this.table<WclTableAuras>('debuffs', report, params);
  }

  /** Debuffs on some enemies only, by their NPC IDs: on a boss without its adds; with sourceName, only that player's. */
  debuffsOn(report: string, start: number, end: number, npcs: number[], sourceName?: string) {
    return this.table<WclTableAuras>('debuffs', report, { start, end, hostility: 1, filter: debuffsOnFilter(npcs, sourceName) });
  }

  /**
   * All events of a view (one player, or everyone without a sourceid), following pagination.
   * With `fields`, only those fields of each event are kept (and cached): raid-wide events carry
   * position, stats and more on every line, several MB per fight.
   */
  async events(
    view: 'casts' | 'summary' | 'damage-done' | 'damage-taken' | 'healing' | 'buffs' | 'debuffs' | 'deaths',
    report: string,
    start: number,
    end: number,
    params: Record<string, string | number>,
    fields?: readonly string[],
  ) {
    type Page = { events: WclEvent[]; nextPageTimestamp?: number };
    const slim = fields && {
      key: `fields=${fields.join(',')}`,
      apply: (page: Page): Page => ({
        ...page,
        // Combatant info is all fields of its own: gear, talents and stats.
        events: page.events.map((e) => slimEvent(e, fields)),
      }),
    };
    return allPages<WclEvent>(
      (from) => this.get<Page>(`report/events/${view}/${report}`, { start: from, end, ...params }, undefined, slim),
      start,
      end,
      (got, reached) => console.warn(`Warcraft Logs events/${view} for ${report} stopped after ${got} events at ${reached} of ${end}: the rest is left out.`),
    );
  }

  /** Everyone's gear, stats and auras at the pull: one call for the whole raid. */
  async combatantInfos(report: string, start: number, end: number): Promise<(WclCombatantInfo & { sourceID: number })[]> {
    return pullInfos((from, to) => this.events('summary', report, from, to, { filter: 'type="combatantinfo"' }), start, end);
  }

  /** A guild's reports (newest first), with their start and end (epoch ms). Cached for an hour. */
  guildReports(guild: string, server: string, region: string) {
    return this.get<{ id: string; title: string; owner: string; start: number; end: number; zone: number }[]>(
      `reports/guild/${encodeURIComponent(guild)}/${encodeURIComponent(server)}/${region}`,
      {},
      60 * 60 * 1000,
    );
  }

  /**
   * A character's ranked kills; without a zone, Warcraft Logs uses the current raid tier. This and
   * the two rankings lookups below go to the v2 API (v2.ts) when the game's rankings are only there.
   * `report`: a report the character is in, where v2 finds WoW Forever's characters (v1 doesn't need it).
   */
  parses(name: string, server: string, region: string, zone?: number, metric: 'dps' | 'hps' = 'dps', report?: string): Promise<WclParse[]> {
    if (rankingsFromV2()) return wclV2().parses(name, server, region, zone, metric, report);
    return this.get<WclParse[]>(
      `parses/character/${encodeURIComponent(name)}/${encodeURIComponent(server)}/${region}`,
      { metric, ...(zone ? { zone } : {}) },
      RANKINGS_TTL_MS,
    );
  }

  /** Everyone's DPS percentile on a report's kills, in one v2 request (see v2.ts). */
  reportPercentiles(report: string, kills: number[]) {
    return wclV2().reportPercentiles(report, kills);
  }

  /** Rankings, 100 per page (page 1 = ranks 1-100). */
  rankings(encounterId: number, classId: number, specId: number, page = 1, metric: 'dps' | 'hps' = 'dps'): Promise<WclRankingsResponse> {
    if (rankingsFromV2()) return wclV2().rankings(encounterId, classId, specId, page, metric);
    return this.get<WclRankingsResponse>(
      `rankings/encounter/${encounterId}`,
      { metric, class: classId, spec: specId, ...(page > 1 ? { page } : {}) },
      RANKINGS_TTL_MS,
    );
  }

  /** Whole-raid rankings: fastest kills, or cleanest (least damage taken, fewest deaths). */
  raidRankings(encounterId: number, metric: 'speed' | 'execution', page = 1): Promise<WclRaidRankingsResponse> {
    if (rankingsFromV2()) return wclV2().raidRankings(encounterId, metric, page);
    return this.get<WclRaidRankingsResponse>(
      `rankings/encounter/${encounterId}`,
      { metric, ...(page > 1 ? { page } : {}) },
      RANKINGS_TTL_MS,
    );
  }
}
