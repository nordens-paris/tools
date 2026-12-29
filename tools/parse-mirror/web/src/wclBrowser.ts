// Warcraft Logs v1 straight from the browser, on the visitor's own key. The log site allows it
// (CORS), so healer and tank pages skip the server: on the hosted site it has a tenth of a CPU core,
// and unpacking and analysing one kill took it 2-3 s, against well under 0.1 s here.
// What the healer and tank analyses need (server/wcl/reader.ts). Fight lists and rankings are kept
// in memory for this page load; report data is also kept between visits (wclStore.ts), as a report's
// fights don't change, so reopening a kill doesn't spend the visitor's key again.
// Where the game's rankings are only on Warcraft Logs' v2 API (WoW Forever), which a v1 key can't
// read, rankings and parses come from the server instead (/api/wcl/*, on its own v2 credentials).
import type { WclReader } from '../../server/wcl/reader.ts';
import type { WclEvent, WclFightsResponse, WclParse, WclRaidRankingsResponse, WclRankingsResponse, WclTableAuras } from '../../server/wcl/types.ts';
import { Limiter, WclOutage, allPages, debuffsOnFilter, fetchJson, reportOfEndpoint, slimEvent } from '../../server/wcl/fetchCore.ts';
import { pullInfos, raidBossesOnly } from '../../server/wcl/forever.ts';
import { game } from './game.ts';
import { readStored, writeStored } from './wclStore.ts';

/** Requests at once. The key's per-minute window (about 800) still applies. */
const MAX_CONCURRENT = 6;
/** Responses kept in memory (oldest go first): a tank page or raid page asks for some twice. */
const KEPT_MAX = 400;
/** Rankings lookups through the server (which may itself wait on Warcraft Logs). */
const SERVER_TIMEOUT_MS = 90_000;
/** A report this recent may still be logging (as on the server). */
const LIVE_REPORT_MS = 12 * 60 * 60 * 1000;
/** Its fight list is asked for again after this, so new kills show without reloading the page (as on the server). */
const LIVE_FIGHTS_TTL_MS = 5 * 60 * 1000;

/** Whether a report is too old to still be logging. */
const finished = (list: WclFightsResponse) => !!list.end && Date.now() - list.end > LIVE_REPORT_MS;

export class BrowserWcl implements WclReader {
  private fightLists = new Map<string, { until: number; list: Promise<WclFightsResponse> }>();
  /** Report data, rankings and parses: report data never changes, rankings rarely in a visit. */
  private keptData = new Map<string, Promise<unknown>>();
  private limiter = new Limiter(MAX_CONCURRENT);

  constructor(
    private apiKey: string,
    private host = game.reportHost,
  ) {}

  private async get<T>(endpoint: string, params: Record<string, string | number> = {}): Promise<T> {
    // Non-English logs: English ability names, as on the server (server/wcl/client.ts).
    const report = reportOfEndpoint(endpoint);
    const all = report && (await this.fights(report)).lang !== 'en' ? { ...params, translate: 'true' } : params;
    const query = new URLSearchParams(Object.entries(all).map(([k, v]) => [k, String(v)]));
    query.set('api_key', this.apiKey);
    const url = `https://${this.host}/v1/${endpoint}?${query}`;
    // The same tries, waits and timeout as the server's client (server/wcl/fetchCore.ts). Errors never quote the
    // URL: it holds the key.
    return (await fetchJson(url, this.limiter, {
      tooLong: (ms) => new WclOutage(`Warcraft Logs is rate limiting your key for another ${Math.ceil(ms / 60_000)} min.`),
      refused: (said) => new Error(`Warcraft Logs refused the request${said ? ` (${said.replaceAll(this.apiKey, '…')})` : ''}. Your key must be a v1 client key, and the report must be public.`),
      ipBlocked: () => new WclOutage('Warcraft Logs is blocking your IP address after too many requests, whatever the API key. It can take up to an hour.'),
      failed: (status) => new (status === 429 ? WclOutage : Error)(`Warcraft Logs ${endpoint.split('/').slice(0, 2).join('/')} failed (${status}).`),
    })) as T;
  }

  fights(report: string) {
    const kept = this.fightLists.get(report);
    if (kept && Date.now() < kept.until) return kept.list;
    // Stored raw (as Warcraft Logs sent it); dungeons leave the boss lists after.
    const entry = {
      until: Date.now() + LIVE_FIGHTS_TTL_MS,
      list: this.finishedFights(report).then((raw) => {
        if (finished(raw)) entry.until = Infinity;
        return raidBossesOnly(raw);
      }),
    };
    entry.list.catch(() => this.fightLists.get(report) === entry && this.fightLists.delete(report));
    this.fightLists.set(report, entry);
    return entry.list;
  }

  /** A fight list is kept between visits once the report is too old to still be logging. */
  private async finishedFights(report: string) {
    const key = `${this.host}/report/fights/${report}`;
    const hit = await readStored<WclFightsResponse>(key);
    if (hit && finished(hit)) return hit;
    const list = await this.get<WclFightsResponse>(`report/fights/${report}`);
    if (finished(list)) void writeStored(key, list);
    return list;
  }

  private remember<T>(key: string, fetch: () => Promise<T>): Promise<T> {
    if (!this.keptData.has(key)) {
      const p = fetch();
      p.catch(() => this.keptData.delete(key));
      this.keptData.set(key, p);
      if (this.keptData.size > KEPT_MAX) this.keptData.delete(this.keptData.keys().next().value!);
    }
    return this.keptData.get(key) as Promise<T>;
  }

  /** Report data: also kept between visits. */
  private stored<T>(key: string, fetch: () => Promise<T>): Promise<T> {
    return this.remember(key, async () => {
      const full = `${this.host}/${key}`;
      const hit = await readStored<T>(full);
      if (hit !== undefined) return hit;
      const value = await fetch();
      void writeStored(full, value);
      return value;
    });
  }

  private kept<T>(endpoint: string, params: Record<string, string | number>): Promise<T> {
    const key = `${endpoint}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;
    return this.remember(key, () => this.get<T>(endpoint, params));
  }

  table<T>(view: string, report: string, params: Record<string, string | number>) {
    const endpoint = `report/tables/${view}/${report}`;
    return this.stored<T>(`${endpoint}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`, () => this.get<T>(endpoint, params));
  }

  buffs(report: string, start: number, end: number, sourceId: number) {
    return this.table<WclTableAuras>('buffs', report, { start, end, sourceid: sourceId });
  }

  /** Debuffs on enemies; with sourceName, only those that player applied (as on the server). */
  bossDebuffs(report: string, start: number, end: number, sourceName?: string) {
    const params: Record<string, string | number> = { start, end, hostility: 1 };
    if (sourceName) params.filter = `source.name="${sourceName.replace(/"/g, '\\"')}"`;
    return this.table<WclTableAuras>('debuffs', report, params);
  }

  /** Debuffs on some enemies only (as on the server): on a boss without its adds. */
  debuffsOn(report: string, start: number, end: number, npcs: number[], sourceName?: string) {
    return this.table<WclTableAuras>('debuffs', report, { start, end, hostility: 1, filter: debuffsOnFilter(npcs, sourceName) });
  }

  /** Rankings and parses from the server's v2 client; the visitor's key isn't sent. */
  private fromServer<T>(path: string, params: Record<string, string | number>): Promise<T> {
    const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    return this.remember(`server/${path}?${query}`, () =>
      this.limiter.run(async () => {
        let res: Response;
        try {
          res = await fetch(`/api/wcl/${path}?${query}`, { signal: AbortSignal.timeout(SERVER_TIMEOUT_MS) });
        } catch {
          throw new WclOutage("Couldn't reach the server.");
        }
        const body = (await res.json().catch(() => undefined)) as (T & { error?: string; outage?: boolean }) | undefined;
        if (!res.ok || !body) throw new (body?.outage ? WclOutage : Error)(body?.error ?? `Rankings lookup failed (${res.status}).`);
        return body;
      }),
    );
  }

  parses(name: string, server: string, region: string, zone?: number, metric: 'dps' | 'hps' = 'dps', report?: string) {
    if (game.rankingsViaServer) {
      return this.fromServer<WclParse[]>(`parses/${region}/${encodeURIComponent(server)}/${encodeURIComponent(name)}`, { metric, ...(zone ? { zone } : {}), ...(report ? { report } : {}) });
    }
    return this.kept<WclParse[]>(`parses/character/${encodeURIComponent(name)}/${encodeURIComponent(server)}/${region}`, { metric, ...(zone ? { zone } : {}) });
  }

  rankings(encounterId: number, classId: number, specId: number, page = 1, metric: 'dps' | 'hps' = 'dps') {
    if (game.rankingsViaServer) return this.fromServer<WclRankingsResponse>(`rankings/${encounterId}/${classId}/${specId}`, { metric, page });
    return this.kept<WclRankingsResponse>(`rankings/encounter/${encounterId}`, { metric, class: classId, spec: specId, ...(page > 1 ? { page } : {}) });
  }

  raidRankings(encounterId: number, metric: 'speed' | 'execution', page = 1) {
    if (game.rankingsViaServer) return this.fromServer<WclRaidRankingsResponse>(`raid-rankings/${encounterId}/${metric}`, { page });
    return this.kept<WclRaidRankingsResponse>(`rankings/encounter/${encounterId}`, { metric, ...(page > 1 ? { page } : {}) });
  }

  /** All events of a view, following pagination; with `fields`, only those are kept. */
  async events(view: string, report: string, start: number, end: number, params: Record<string, string | number>, fields?: readonly string[]) {
    const key = `events/${view}/${report}?${start}-${end}&${JSON.stringify(params)}&${fields?.join(',') ?? ''}`;
    // A copy, so a caller sorting or filtering in place can't change what the next one gets.
    return (await this.stored(key, () => this.allEvents(view, report, start, end, params, fields))).slice();
  }

  private async allEvents(view: string, report: string, start: number, end: number, params: Record<string, string | number>, fields?: readonly string[]) {
    return allPages<WclEvent>(
      async (from) => {
        const res = await this.get<{ events: WclEvent[]; nextPageTimestamp?: number }>(`report/events/${view}/${report}`, { start: from, end, ...params });
        return fields ? { ...res, events: res.events.map((e) => slimEvent(e, fields)) } : res;
      },
      start,
      end,
      (got, reached) => console.warn(`Warcraft Logs events/${view} for ${report} stopped after ${got} events at ${reached} of ${end}: the rest is left out.`),
    );
  }

  async combatantInfos(report: string, start: number, end: number) {
    return pullInfos((from, to) => this.events('summary', report, from, to, { filter: 'type="combatantinfo"' }), start, end);
  }
}

// One client per key for the page load, so pages share what's been fetched.
let shared: { key: string; client: BrowserWcl } | undefined;
export function browserClient(key: string): BrowserWcl {
  if (shared?.key !== key) shared = { key, client: new BrowserWcl(key) };
  return shared.client;
}
