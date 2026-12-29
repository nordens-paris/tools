// The web server's routes, built from options so tests can run it with a fake Warcraft Logs client. server/index.ts
// reads the settings from the environment and starts it.
import fs from 'node:fs';
import path from 'node:path';

import express from 'express';

import { analyze, MAX_REFERENCE_REPORTS, REQUESTED_MODES, type RequestedMode } from './analysis/analyze.ts';
import { characterRaids } from './analysis/characterRaids.ts';
import { guildSummary } from './analysis/guild.ts';
import { guildRaids } from './analysis/guildRaids.ts';
import { analyzeHealer } from './analysis/healer/compare.ts';
import { healerHistory, healerKillScores } from './analysis/healer/history.ts';
import { healerRaidSummary } from './analysis/healer/raid.ts';
import { progressSummary } from './analysis/progress.ts';
import { raidSummary } from './analysis/raid.ts';
import { roleOf } from './analysis/role.ts';
import { analyzeTank, type StoredTank } from './analysis/tank/compare.ts';
import { tankRaidSummary } from './analysis/tank/raid.ts';
import { BadRequest, KeyRequired, TooManyLookups } from './errors.ts';
import { GUILD_ID, GUILD_SERVERS, publicGameConfig } from './game.ts';
import { HourlyLimit, TRUSTED_PROXIES } from './http/limits.ts';
import { localHostsOnly, securityHeaders } from './http/security.ts';
import { AnalysisStore, simRoutes } from './http/sims.ts';
import { runScenarios } from './sim/scenarios.ts';
import { runTankSims } from './sim/tank.ts';
import { mayHeal } from './specs/healers.ts';
import { mayBeDps, specForIcon } from './specs/index.ts';
import { tankSimSpecs } from './specs/tank-sim.ts';
import { mayTank } from './specs/tanks.ts';
import { WclClient } from './wcl/client.ts';
import { WclOutage } from './wcl/fetchCore.ts';
import { metered, type Meter } from './wcl/meter.ts';
import { isPlayer } from './wcl/types.ts';
import { rankingsFromV2, wclV2, type WclV2 } from './wcl/v2.ts';

export interface AppOptions {
  /** Warcraft Logs' site for this game (reports are read from it). */
  wclHost: string;
  /** The server's own Warcraft Logs client; without one, visitors must bring their own key. */
  serverClient?: WclClient;
  /** A client on a visitor's own key (tests pass a fake). */
  clientForKey?: (key: string) => WclClient;
  /** Rankings and parses from the v2 API on the server's credentials (tests pass a fake). */
  v2?: () => Pick<WclV2, 'rankings' | 'raidRankings' | 'parses' | 'guildCharacters' | 'guildsOn' | 'characterReports' | 'reportKills' | 'guildReportsById'>;
  simMode: 'browser' | 'cli';
  cliPath?: string;
  /** Iterations per sim. */
  iterations: number;
  /** Healer and tank analyses only on a visitor's own key (the hosted site). */
  rolesNeedOwnKey: boolean;
  /** Logs a visitor may fetch on the server's key in an hour; 0: no limit. */
  visitorLookupsPerHour: number;
  /** Analyses kept for their sims. */
  maxAnalyses: number;
  /** Memory for tank analyses that browsers send for sims, all together. */
  maxUploadBytes: number;
  log: (msg: string) => void;
  /** The built web UI, served from here when it exists. */
  dist?: string;
  /** A local install: only requests addressed to localhost are answered. */
  localOnly?: boolean;
  /** With localOnly: the names a proxy in front of the server is reached by. */
  publicHosts?: string[];
}

const REPORT_CODE = /^[A-Za-z0-9]{16}$/;
const API_KEY = /^[A-Za-z0-9]{32}$/;
const ANALYSIS_ID = /^[0-9a-f-]{36}$/;
const WCL_REGIONS = new Set(['US', 'EU', 'KR', 'TW', 'CN']);
/** You and your peers. */
const MAX_TANK_SIM_PLAYERS = 12;
/** Tank analyses a visitor can leave here for sims in an hour: each can be megabytes of memory. */
const TANK_UPLOADS_PER_HOUR = 30;
/** Uncached v1 requests one lookup stands for: at the default 60 lookups, 900 an hour of the 1,500 or so Warcraft Logs takes from one address. */
const CALLS_PER_LOOKUP = 15;
/**
 * Rankings and parses through /api/wcl/* and the search (v2, server credentials) per visitor an hour, in points: a
 * request counts as 1, and what isn't cached as what it costs of the account's 3,600.
 */
const RANKING_POINTS_PER_HOUR = 1200;
/** The guild's raids linked on the front page. */
const FRONT_PAGE_RAIDS = 3;
/** A tank analysis a browser sends for sims. */
const TANK_UPLOAD_LIMIT = '5mb';
/** Everything else: browser sims' results are a few hundred kB at most. */
const BODY_LIMIT = '1mb';

function reportCode(value: unknown): string {
  if (typeof value !== 'string' || !REPORT_CODE.test(value)) throw new BadRequest('That isn’t a valid Warcraft Logs report code.');
  return value;
}

function intParam(value: unknown, what: string, max = 1_000_000): number {
  const n = Number(value ?? NaN);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new BadRequest(`Expected ${what} as a whole number.`);
  return n;
}

const pageOf = (req: express.Request) => (req.query.page === undefined ? 1 : Math.max(1, intParam(req.query.page, 'a page', 50)));

/** Whether a browser's tank upload has the shape the sims need. */
function isTankUpload(stored: StoredTank | undefined): stored is StoredTank {
  const players = stored?.simInput?.players;
  return (
    typeof stored?.analysis?.id === 'string' &&
    ANALYSIS_ID.test(stored.analysis.id) &&
    typeof stored.simInput.className === 'string' &&
    Object.hasOwn(tankSimSpecs, stored.simInput.className) &&
    Array.isArray(players) &&
    players.length > 0 &&
    players.length <= MAX_TANK_SIM_PLAYERS &&
    players.every((p) => REPORT_CODE.test(p?.report) && Number.isInteger(p.fight) && typeof p.name === 'string' && p.name.length <= 32)
  );
}

export function createApp(options: AppOptions): express.Express {
  const { serverClient, simMode, iterations, rolesNeedOwnKey, visitorLookupsPerHour, log } = options;
  const clientForKey = options.clientForKey ?? ((key: string) => new WclClient(key, options.wclHost));
  const v2 = options.v2 ?? wclV2;
  const store = new AnalysisStore(options.maxAnalyses, options.maxUploadBytes);
  const lookups = new HourlyLimit(visitorLookupsPerHour);
  const rankingLookups = new HourlyLimit(RANKING_POINTS_PER_HOUR);
  const tankUploads = new HourlyLimit(TANK_UPLOADS_PER_HOUR);

  const visitor = (req: express.Request) => req.ip ?? 'unknown';

  /**
   * The visitor's own Warcraft Logs key, if they sent one. Every check goes by this: a header with only blanks is no
   * key, so it mustn't lift the limits on the server's own.
   */
  function visitorKey(req: express.Request): string | undefined {
    const key = req.get('x-wcl-key')?.trim();
    if (!key) return undefined;
    if (!API_KEY.test(key)) throw new BadRequest('That doesn’t look like a Warcraft Logs v1 client key (32 letters and digits).');
    return key;
  }

  /** Per request on the server's key: uncached Warcraft Logs requests its lookups paid for that are still left. */
  const callsPaid = new WeakMap<express.Request, number>();

  /**
   * `weight`: how many lookups a request counts as from the start (a whole-raid page or analysis fetches many logs). What
   * it needs beyond that is charged as it goes (meterFor), so a cached page stays cheap and a new one costs what it takes.
   */
  function limitVisitor(req: express.Request, weight = 1) {
    if (visitorKey(req) || !visitorLookupsPerHour) return;
    if (!lookups.spend(visitor(req), weight)) {
      throw new TooManyLookups(`You've looked up a lot of logs this hour. Wait a bit, or add your own Warcraft Logs key under “API key”.`);
    }
    callsPaid.set(req, (callsPaid.get(req) ?? 0) + weight * CALLS_PER_LOOKUP);
  }

  /** Charges the visitor for what their request fetches from Warcraft Logs. Rankings are always on the server's account. */
  const meterFor = (req: express.Request): Meter => ({
    call: () => {
      const paid = callsPaid.get(req);
      // Not limited: the visitor's own key, or no limit set.
      if (paid === undefined) return;
      if (!paid) lookups.charge(visitor(req));
      callsPaid.set(req, (paid || CALLS_PER_LOOKUP) - 1);
    },
    points: (n) => rankingLookups.charge(visitor(req), n),
  });

  /** Whether this request may run healer and tank views. */
  const rolesAllowed = (req: express.Request) => !rolesNeedOwnKey || !!visitorKey(req);
  function requireRoleKey(req: express.Request) {
    if (!rolesAllowed(req)) {
      throw new KeyRequired(
        'Healer and tank analyses fetch several other raids’ logs, so on this site they need your own Warcraft Logs key. Add it under “API key”: it stays in your browser.',
      );
    }
  }

  /**
   * A visitor's own Warcraft Logs key (X-WCL-Key header) is used for that request only: it isn't
   * stored or logged. Without one, the server's key is used.
   */
  function clientFor(req: express.Request): WclClient {
    const key = visitorKey(req);
    if (key) return clientForKey(key);
    if (!serverClient) throw new BadRequest('This server has no Warcraft Logs key. Add your own under “API key”.');
    return serverClient;
  }

  /** The client for tank and healer work: with rolesNeedOwnKey, only the visitor's own key. */
  function roleClient(req: express.Request): WclClient {
    requireRoleKey(req);
    return clientFor(req);
  }

  function fail(res: express.Response, what: string, err: unknown) {
    const message = (err as Error).message;
    if (!(err instanceof BadRequest)) log(`${what} failed: ${message}`);
    res.status(err instanceof KeyRequired ? 403 : err instanceof BadRequest ? 400 : 502).json({
      error: message,
      needsKey: err instanceof KeyRequired || undefined,
      // The browser's Warcraft Logs reader (web/src/wclBrowser.ts) stops its search on this.
      outage: err instanceof WclOutage || err instanceof TooManyLookups || undefined,
    });
  }

  /** A route whose errors become fail()'s answers. */
  const route =
    (what: string, handler: (req: express.Request, res: express.Response) => unknown): express.RequestHandler =>
    async (req, res) => {
      try {
        const body = await metered(meterFor(req), () => handler(req, res));
        if (body !== undefined) res.json(body);
      } catch (err) {
        fail(res, what, err);
      }
    };

  const rememberTank = (stored: StoredTank, bytes = 0) =>
    store.remember(stored.analysis.id, async (run, parallel, simClient) => runTankSims(stored, simClient(), run, iterations, log, parallel), bytes);

  const app = express();
  // Behind a host's proxies, the visitor's address is in X-Forwarded-For.
  app.set('trust proxy', TRUSTED_PROXIES);
  app.disable('x-powered-by');
  if (options.localOnly) app.use(localHostsOnly(options.publicHosts));
  app.use(securityHeaders());
  // The tank upload is parsed first, with its own limit; the general parser then leaves it alone. Not compressed: its
  // Content-Length is what counts against maxUploadBytes.
  app.use('/api/tank/sims', express.json({ limit: TANK_UPLOAD_LIMIT, inflate: false }));
  app.use(express.json({ limit: BODY_LIMIT }));

  app.get('/api/config', (_req, res) => {
    // rankingsViaServer: the browser's own Warcraft Logs reader gets rankings and parses from /api/wcl/*.
    res.json({ ...publicGameConfig(), simMode, rolesNeedOwnKey, rankingsViaServer: rankingsFromV2() });
  });

  app.get(
    '/api/quota',
    route('Quota', (req) => ({ own: !!visitorKey(req), ...clientFor(req).quota() })),
  );

  // Rankings, raid rankings and character parses from the v2 API, on the server's v2 credentials,
  // for the browser's Warcraft Logs reader (web/src/wclBrowser.ts): v1 keys can't read v2, and
  // WoW Forever's rankings are only there. No visitor key is needed or read here.
  function wclLookup(req: express.Request) {
    if (!rankingLookups.spend(visitor(req))) throw new TooManyLookups('Too many rankings lookups this hour. Wait a bit.');
  }

  app.get(
    '/api/wcl/rankings/:encounter/:classId/:specId',
    route('Rankings', (req) => {
      const metric = req.query.metric ?? 'dps';
      if (metric !== 'dps' && metric !== 'hps') throw new BadRequest('metric must be "dps" or "hps".');
      const args = [intParam(req.params.encounter, 'an encounter'), intParam(req.params.classId, 'a class', 100), intParam(req.params.specId, 'a spec', 100), pageOf(req)] as const;
      wclLookup(req);
      return v2().rankings(...args, metric);
    }),
  );

  app.get(
    '/api/wcl/raid-rankings/:encounter/:metric',
    route('Raid rankings', (req) => {
      const metric = req.params.metric;
      if (metric !== 'speed' && metric !== 'execution') throw new BadRequest('metric must be "speed" or "execution".');
      const [encounter, page] = [intParam(req.params.encounter, 'an encounter'), pageOf(req)];
      wclLookup(req);
      return v2().raidRankings(encounter, metric, page);
    }),
  );

  app.get(
    '/api/wcl/parses/:region/:server/:name',
    route('Parses', (req) => {
      const [region, server, name] = [req.params.region, req.params.server, req.params.name].map(String);
      const metric = req.query.metric ?? 'dps';
      if (metric !== 'dps' && metric !== 'hps') throw new BadRequest('metric must be "dps" or "hps".');
      if (!WCL_REGIONS.has(region)) throw new BadRequest('Unknown region.');
      if (!name || name.length > 32 || !server || server.length > 64) throw new BadRequest('Expected a character name and server.');
      const zone = req.query.zone === undefined ? undefined : intParam(req.query.zone, 'a zone');
      // A report the character is in: where v2 finds WoW Forever's characters.
      const report = req.query.report === undefined ? undefined : String(req.query.report);
      if (report !== undefined && !REPORT_CODE.test(report)) throw new BadRequest('Expected a report code.');
      wclLookup(req);
      return v2().parses(name, server, region, zone || undefined, metric, report);
    }),
  );

  // The search by name, also on the v2 credentials: a guild's characters (ours without ?guild=), the guilds to look
  // for others in, and one character's raids.
  app.get(
    '/api/characters',
    route('Characters', (req) => {
      const guild = req.query.guild === undefined ? GUILD_ID : intParam(req.query.guild, 'a guild id', 2_147_483_647);
      wclLookup(req);
      return v2().guildCharacters(guild);
    }),
  );

  app.get(
    '/api/guild-raids',
    route('Guild raids', (req) => {
      wclLookup(req);
      return guildRaids(v2(), GUILD_ID, FRONT_PAGE_RAIDS);
    }),
  );

  app.get(
    '/api/guilds',
    route('Guilds', (req) => {
      wclLookup(req);
      return v2().guildsOn(GUILD_SERVERS);
    }),
  );

  app.get(
    '/api/character/:id/raids',
    route('Character raids', (req) => {
      const id = intParam(req.params.id, 'a character id', 2_147_483_647);
      wclLookup(req);
      return characterRaids(v2(), id, GUILD_ID);
    }),
  );

  app.get(
    '/api/report/:code',
    route('Report', async (req) => {
      const code = reportCode(req.params.code);
      limitVisitor(req);
      const fights = await clientFor(req).fights(code);
      const bosses = fights.fights.filter((f) => f.boss);
      return {
        title: fights.title,
        fights: bosses.map((f) => ({ id: f.id, name: f.name, kill: !!f.kill, durationSec: (f.end_time - f.start_time) / 1000 })),
        players: fights.friendlies
          .filter(isPlayer)
          .map((a) => ({ id: a.id, name: a.name, icon: a.icon, supported: !!specForIcon(a.icon) || mayBeDps(a.icon) || mayHeal(a.icon) || mayTank(a.icon), fights: a.fights.map((f) => f.id) })),
      };
    }),
  );

  app.get(
    '/api/raid/:code/:source',
    route('Raid overview', (req) => {
      const [code, source] = [reportCode(req.params.code), intParam(req.params.source, 'a player id')];
      limitVisitor(req);
      // ?roles=browser: the visitor's browser makes the healer and tank rows on their own key.
      const roles = !rolesAllowed(req) ? 'locked' : req.query.roles === 'browser' && visitorKey(req) ? 'browser' : 'server';
      return raidSummary(clientFor(req), code, source, roles);
    }),
  );

  app.get(
    '/api/guild/:code',
    route('Guild overview', (req) => {
      const code = reportCode(req.params.code);
      limitVisitor(req, 5);
      return guildSummary(clientFor(req), code);
    }),
  );

  app.get(
    '/api/guild/:code/healers',
    route('Raid healers', (req) => {
      const code = reportCode(req.params.code);
      requireRoleKey(req);
      limitVisitor(req, 2);
      return healerRaidSummary(clientFor(req), code);
    }),
  );

  // The rolling healer score: the healer's kills over four weeks, then each kill's score inputs
  // (the browser keeps them, so it asks only for kills it hasn't seen).
  app.get(
    '/api/healer/history/:code/:source',
    route('Healer history', (req) => {
      const [code, source] = [reportCode(req.params.code), intParam(req.params.source, 'a player id')];
      requireRoleKey(req);
      limitVisitor(req);
      return healerHistory(clientFor(req), code, source);
    }),
  );

  app.get(
    '/api/healer/kill/:code/:fight',
    route('Healer kill', (req) => {
      const [code, fight] = [reportCode(req.params.code), intParam(req.params.fight, 'a fight id')];
      requireRoleKey(req);
      limitVisitor(req);
      return healerKillScores(clientFor(req), code, fight);
    }),
  );

  app.get(
    '/api/guild/:code/tanks',
    route('Raid tanks', (req) => {
      const code = reportCode(req.params.code);
      requireRoleKey(req);
      limitVisitor(req, 2);
      return tankRaidSummary(clientFor(req), code);
    }),
  );

  app.get(
    '/api/progress/:code/:source',
    route('Progress', (req) => {
      const [code, source] = [reportCode(req.params.code), intParam(req.params.source, 'a player id')];
      limitVisitor(req);
      return progressSummary(clientFor(req), code, source);
    }),
  );

  // With the visitor's own key, the browser runs healer and tank analyses itself (web/src/roleBrowser.ts)
  // and only asks the server which one a player gets.
  app.get(
    '/api/role/:code/:fight/:source',
    route('Role', async (req) => {
      const [code, fight, source] = [reportCode(req.params.code), intParam(req.params.fight, 'a fight id'), intParam(req.params.source, 'a player id')];
      limitVisitor(req);
      return { kind: (await roleOf(clientFor(req), code, fight, source)).kind };
    }),
  );

  // A tank analysis made in the browser: the server keeps what its sims need, as for its own tank
  // analyses. The sims fetch each tank's gear with the visitor's key and run in their browser.
  app.post(
    '/api/tank/sims',
    route('Tank sims', (req, res) => {
      roleClient(req);
      const stored = req.body as StoredTank | undefined;
      if (!isTankUpload(stored)) throw new BadRequest('Expected { analysis, simInput } from a tank analysis.');
      // Sent again (a retry, a second tab): the analysis is already here, perhaps with its sims running.
      if (store.has(stored.analysis.id)) return { ok: true };
      if (!tankUploads.spend(visitor(req))) throw new BadRequest('Too many tank analyses this hour. Wait a bit.');
      const bytes = Number(req.get('content-length')) || JSON.stringify(stored).length;
      if (!rememberTank(stored, bytes)) {
        res.status(503).json({ error: 'The server is busy with other sims. Try again in a few minutes.' });
        return;
      }
      return { ok: true };
    }),
  );

  app.post(
    '/api/analyze',
    route('Analyze', async (req) => {
      const { report, fight, source, mode = 'auto', refs = [] } = req.body ?? {};
      if (!Number.isInteger(fight) || !Number.isInteger(source)) throw new BadRequest('Expected { report, fight, source }');
      if (!REQUESTED_MODES.includes(mode)) throw new BadRequest(`mode must be one of ${REQUESTED_MODES.join(', ')}`);
      if (!Array.isArray(refs) || refs.length > MAX_REFERENCE_REPORTS) throw new BadRequest(`refs must be a list of at most ${MAX_REFERENCE_REPORTS} reports`);
      const refCodes = refs.map(reportCode);
      const code = reportCode(report);
      limitVisitor(req);
      const client = clientFor(req);
      const role = await roleOf(client, code, fight, source);
      if (role.kind !== 'dps') requireRoleKey(req);
      // The analysis fetches the players it compares with, not just this one; each pasted report adds one.
      limitVisitor(req, 2 + refCodes.length);
      if (role.kind === 'tank') {
        const stored = await analyzeTank(client, code, fight, source, log);
        rememberTank(stored);
        return stored.analysis;
      }
      if (role.kind === 'healer') return analyzeHealer(client, code, fight, source, log);
      const stored = await analyze(client, code, fight, source, log, mode as RequestedMode, role.spec, refCodes);
      store.remember(stored.result.id, (run, parallel) => runScenarios(stored, run, iterations, log, parallel));
      return stored.result;
    }),
  );

  simRoutes(app, { store, simMode, cliPath: options.cliPath, clientFor: roleClient, log });

  // An API path no route took.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  // In production, serve the built web UI.
  const dist = options.dist;
  if (dist && fs.existsSync(dist)) {
    // The sim is stored gzipped; let the browser unpack it on the way in, and cache it for a day. The hosted site's
    // build also makes a brotli copy (vite.config.ts), about a quarter smaller, for browsers that take it (on HTTPS).
    const brotli = fs.existsSync(path.join(dist, 'sim', 'wowsim.wasm.br'));
    app.get('/sim/wowsim.wasm.gz', (req, res) => {
      // Browsers list gzip first ("gzip, deflate, br, zstd"), so ask about brotli on its own.
      const br = brotli && req.acceptsEncodings('br') === 'br';
      res.set({ 'Content-Type': 'application/wasm', 'Content-Encoding': br ? 'br' : 'gzip', 'Cache-Control': 'public, max-age=86400', Vary: 'Accept-Encoding' });
      // With `root`: a whole path is refused when any folder in it starts with a dot, the install folder's included.
      res.sendFile(br ? 'wowsim.wasm.br' : 'wowsim.wasm.gz', { root: path.join(dist, 'sim') });
    });
    // Built files have their content's hash in the name, so browsers keep them for good. One from an older build is a
    // 404, not the page: the open tab then knows to reload (web/src/main.tsx).
    app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }), (_req, res) => {
      res.status(404).type('text').send('Not found.');
    });
    app.use(express.static(dist));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile('index.html', { root: dist }));
  }

  // A body too large or not JSON: say so as JSON, like every other API answer.
  app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    const status = err.status && err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) log(`Request failed: ${err.message}`);
    res.status(status).json({ error: err.type === 'entity.too.large' ? 'That request is too large.' : status === 500 ? 'Server error.' : 'That request isn’t valid JSON.' });
  });

  return app;
}
