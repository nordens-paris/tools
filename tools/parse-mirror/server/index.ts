import fs from 'node:fs';
import path from 'node:path';

import express from 'express';

import type { SimResult, TankSimResult } from '../shared/types.ts';
import { analyze, dpsSpecFor, MAX_REFERENCE_REPORTS, REQUESTED_MODES, specNameOf, type RequestedMode, type StoredAnalysis } from './analysis/analyze.ts';
import { guildSummary } from './analysis/guild.ts';
import { analyzeHealer } from './analysis/healer/compare.ts';
import { healerHistory, healerKillScores } from './analysis/healer/history.ts';
import { healerRaidSummary } from './analysis/healer/raid.ts';
import { analyzeTank, type StoredTank } from './analysis/tank/compare.ts';
import { FERAL_ICON, inBearForm, isTanking } from './analysis/tank/data.ts';
import { tankRaidSummary } from './analysis/tank/raid.ts';
import { progressSummary } from './analysis/progress.ts';
import { raidSummary } from './analysis/raid.ts';
import { game, publicGameConfig } from './game.ts';
import { BrowserSims, type JobOutcome } from './sim/browser.ts';
import { runSim } from './sim/runner.ts';
import { CLI_PARALLEL, runScenarios, type SimRun } from './sim/scenarios.ts';
import { runTankSims } from './sim/tank.ts';
import { newerReleaseNotice } from './sim/wowsimsReleases.ts';
import { mayHeal } from './specs/healers.ts';
import { mayTank } from './specs/tanks.ts';
import { mayBeDps, specForIcon } from './specs/index.ts';
import { WclClient, pruneCache } from './wcl/client.ts';
import { isPlayer } from './wcl/types.ts';
import { rankingsFromV2, wclV2 } from './wcl/v2.ts';

// Locally the Vite dev server proxies to API_PORT (from .env); hosts like Render give the port in
// PORT. API_PORT wins, since dev tools may set PORT for Vite.
const PORT = Number(process.env.API_PORT ?? process.env.PORT ?? 5174);
const WCL_HOST = game.reportHost;
// The server's own key is optional: visitors can bring their own (see clientFor).
const serverClient = process.env.WCL_API_KEY ? new WclClient(process.env.WCL_API_KEY, WCL_HOST) : undefined;
const cliPath = process.env.WOWSIMS_CLI ?? '';
// Where sims run: in the visitor's browser (WebAssembly, the default; the server needs no CPU), or
// with the WoWSims command line tool on this machine (SIM_MODE=cli).
const SIM_MODE = process.env.SIM_MODE === 'cli' ? 'cli' : 'browser';
// Iterations per sim on kills up to 5 minutes (iterationsFor). In the browser a Bandalar kill at 2,500 is about 470
// core-seconds of WebAssembly (36 sims), 78 s on an 8-core pc; at 1,000 it's 35 s, and over six specs every
// number moved by at most 4 DPS, inside the ± the page shows, with the same findings. The command line tool is
// fast enough for 2,500.
const iterations = Number(process.env.SIM_ITERATIONS ?? (SIM_MODE === 'browser' ? 1000 : 2500));
// Sims handed to the browser at once. More than it has workers, so the next job is already there
// while a result is on its way back; the browser runs them one per worker.
const BROWSER_PARALLEL = 24;

type AnySimResult = SimResult | TankSimResult;

interface Stored {
  /**
   * Runs the analysis's sims through `run`. Tank sims fetch the peers' gear first, with the Warcraft
   * Logs client of the request that starts them (the visitor's own key, if they gave one).
   */
  simulate: (run: SimRun, parallel: number, client: () => WclClient) => Promise<AnySimResult>;
  sim?: Promise<AnySimResult>;
  /** Browser mode: the jobs waiting for the browser, and how the run ended. */
  browser?: BrowserSims;
  simResult?: AnySimResult;
  simError?: string;
}

// Analyses are kept in memory so the sim step can reuse the collected data. Oldest go first.
// Each takes a few MB; free hosts often have 512 MB.
const MAX_ANALYSES = Number(process.env.MAX_ANALYSES ?? 50);
const analyses = new Map<string, Stored>();
const remember = (id: string, simulate: Stored['simulate']) => {
  analyses.set(id, { simulate });
  while (analyses.size > MAX_ANALYSES) analyses.delete(analyses.keys().next().value!);
};
const rememberDps = (stored: StoredAnalysis) => remember(stored.result.id, (run, parallel) => runScenarios(stored, run, iterations, log, parallel));

// Sims use every CPU core, so they run one at a time.
let simQueue: Promise<unknown> = Promise.resolve();
const queued = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = simQueue.then(fn, fn);
  simQueue = next.catch(() => {});
  return next;
};

const app = express();
// Behind a host's proxy, the visitor's address is in X-Forwarded-For.
app.set('trust proxy', 1);
// Browser sims send their results back, a few hundred kB at most.
app.use(express.json({ limit: '5mb' }));

// Each visitor can fetch this many logs an hour on the server's Warcraft Logs key, so one person
// can't use up the key's hourly budget for everyone. With their own key there's no limit here.
const VISITOR_LOOKUPS_PER_HOUR = Number(process.env.VISITOR_LOOKUPS_PER_HOUR ?? 60);
// Healer and tank analyses fetch several raids' logs. With ROLES_NEED_OWN_KEY=true (the hosted site;
// HEALERS_NEED_OWN_KEY is the old name),
// they only run on a visitor's own key, so they never use up the server key's hourly budget.
const ROLES_NEED_OWN_KEY = (process.env.ROLES_NEED_OWN_KEY ?? process.env.HEALERS_NEED_OWN_KEY) === 'true';
/** Tank analyses a visitor can leave here for sims in an hour: each can be megabytes of memory. */
const TANK_UPLOADS_PER_HOUR = 30;
const lookups = new Map<string, number[]>();
/** Rankings and parses lookups through /api/wcl/* (v2, server credentials) per visitor an hour. Cached for hours. */
const RANKING_LOOKUPS_PER_HOUR = 600;
const rankingLookups = new Map<string, number[]>();
const tankUploads = new Map<string, number[]>();
/** Adds `weight` uses to this visitor's last hour; false if they were at `max` already. */
function spend(uses: Map<string, number[]>, req: express.Request, max: number, weight: number) {
  const hourAgo = Date.now() - 60 * 60 * 1000;
  // Visitors who stopped coming go first.
  if (uses.size > 10_000) for (const [ip, times] of uses) if (times.at(-1)! <= hourAgo) uses.delete(ip);
  const ip = req.ip ?? 'unknown';
  const recent = (uses.get(ip) ?? []).filter((t) => t > hourAgo);
  if (recent.length >= max) return false;
  for (let i = 0; i < weight; i++) recent.push(Date.now());
  uses.set(ip, recent);
  return true;
}
/** `weight`: how many lookups a request counts as (a whole-raid page or analysis fetches many logs). */
function limitVisitor(req: express.Request, weight = 1) {
  if (req.get('x-wcl-key') || !VISITOR_LOOKUPS_PER_HOUR) return;
  if (!spend(lookups, req, VISITOR_LOOKUPS_PER_HOUR, weight)) {
    throw new BadRequest(`You've looked up a lot of logs this hour. Wait a bit, or add your own Warcraft Logs key under “API key”.`);
  }
}

const log = (msg: string) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);

const REPORT_CODE = /^[A-Za-z0-9]{16}$/;
const API_KEY = /^[A-Za-z0-9]{32}$/;

class BadRequest extends Error {}

/** A healer or tank view on the server's key while ROLES_NEED_OWN_KEY is on; the page offers the key form. */
class KeyRequired extends BadRequest {}

/** Whether this request may run healer and tank views. */
const rolesAllowed = (req: express.Request) => !ROLES_NEED_OWN_KEY || !!req.get('x-wcl-key');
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
  const key = req.get('x-wcl-key')?.trim();
  if (key) {
    if (!API_KEY.test(key)) throw new BadRequest('That doesn’t look like a Warcraft Logs v1 client key (32 letters and digits).');
    return new WclClient(key, WCL_HOST);
  }
  if (!serverClient) throw new BadRequest('This server has no Warcraft Logs key. Add your own under “API key”.');
  return serverClient;
}

/** The client for tank and healer work: with ROLES_NEED_OWN_KEY, only the visitor's own key. */
function roleClient(req: express.Request): WclClient {
  requireRoleKey(req);
  return clientFor(req);
}

function reportCode(value: unknown): string {
  if (typeof value !== 'string' || !REPORT_CODE.test(value)) throw new BadRequest('That isn’t a valid Warcraft Logs report code.');
  return value;
}

function fail(res: express.Response, what: string, err: unknown) {
  const message = (err as Error).message;
  if (!(err instanceof BadRequest)) log(`${what} failed: ${message}`);
  res.status(err instanceof KeyRequired ? 403 : err instanceof BadRequest ? 400 : 502).json({ error: message, needsKey: err instanceof KeyRequired || undefined });
}

app.get('/api/config', (_req, res) => {
  // rankingsViaServer: the browser's own Warcraft Logs reader gets rankings and parses from /api/wcl/*.
  res.json({ ...publicGameConfig(), simMode: SIM_MODE, rolesNeedOwnKey: ROLES_NEED_OWN_KEY, rankingsViaServer: rankingsFromV2() });
});

app.get('/api/quota', (req, res) => {
  try {
    const own = !!req.get('x-wcl-key');
    res.json({ own, ...clientFor(req).quota() });
  } catch (err) {
    fail(res, 'Quota', err);
  }
});

// Rankings, raid rankings and character parses from the v2 API, on the server's v2 credentials,
// for the browser's Warcraft Logs reader (web/src/wclBrowser.ts): v1 keys can't read v2, and
// WoW Forever's rankings are only there. No visitor key is needed or read here.
const WCL_REGIONS = new Set(['US', 'EU', 'KR', 'TW', 'CN']);
function wclLookup(req: express.Request) {
  if (!spend(rankingLookups, req, RANKING_LOOKUPS_PER_HOUR, 1)) throw new BadRequest('Too many rankings lookups this hour. Wait a bit.');
}
function intParam(value: unknown, what: string, max = 1_000_000): number {
  const n = Number(value ?? NaN);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new BadRequest(`Expected ${what} as a whole number.`);
  return n;
}
const pageOf = (req: express.Request) => (req.query.page === undefined ? 1 : Math.max(1, intParam(req.query.page, 'a page', 50)));

app.get('/api/wcl/rankings/:encounter/:classId/:specId', async (req, res) => {
  try {
    const metric = req.query.metric ?? 'dps';
    if (metric !== 'dps' && metric !== 'hps') throw new BadRequest('metric must be "dps" or "hps".');
    wclLookup(req);
    res.json(await wclV2().rankings(intParam(req.params.encounter, 'an encounter'), intParam(req.params.classId, 'a class', 100), intParam(req.params.specId, 'a spec', 100), pageOf(req), metric));
  } catch (err) {
    fail(res, 'Rankings', err);
  }
});

app.get('/api/wcl/raid-rankings/:encounter/:metric', async (req, res) => {
  try {
    const metric = req.params.metric;
    if (metric !== 'speed' && metric !== 'execution') throw new BadRequest('metric must be "speed" or "execution".');
    wclLookup(req);
    res.json(await wclV2().raidRankings(intParam(req.params.encounter, 'an encounter'), metric, pageOf(req)));
  } catch (err) {
    fail(res, 'Raid rankings', err);
  }
});

app.get('/api/wcl/parses/:region/:server/:name', async (req, res) => {
  try {
    const { region, server, name } = req.params;
    const metric = req.query.metric ?? 'dps';
    if (metric !== 'dps' && metric !== 'hps') throw new BadRequest('metric must be "dps" or "hps".');
    if (!WCL_REGIONS.has(region)) throw new BadRequest('Unknown region.');
    if (!name || name.length > 32 || !server || server.length > 64) throw new BadRequest('Expected a character name and server.');
    const zone = req.query.zone === undefined ? undefined : intParam(req.query.zone, 'a zone');
    // A report the character is in: where v2 finds WoW Forever's characters.
    const report = req.query.report === undefined ? undefined : String(req.query.report);
    if (report !== undefined && !/^[A-Za-z0-9]{16}$/.test(report)) throw new BadRequest('Expected a report code.');
    wclLookup(req);
    res.json(await wclV2().parses(name, server, region, zone || undefined, metric, report));
  } catch (err) {
    fail(res, 'Parses', err);
  }
});

app.get('/api/report/:code', async (req, res) => {
  try {
    limitVisitor(req);
    const fights = await clientFor(req).fights(reportCode(req.params.code));
    const bosses = fights.fights.filter((f) => f.boss);
    res.json({
      title: fights.title,
      fights: bosses.map((f) => ({ id: f.id, name: f.name, kill: !!f.kill, durationSec: (f.end_time - f.start_time) / 1000 })),
      players: fights.friendlies
        .filter(isPlayer)
        .map((a) => ({ id: a.id, name: a.name, icon: a.icon, supported: !!specForIcon(a.icon) || mayBeDps(a.icon) || mayHeal(a.icon) || mayTank(a.icon), fights: a.fights.map((f) => f.id) })),
    });
  } catch (err) {
    fail(res, 'Report', err);
  }
});

app.get('/api/raid/:code/:source', async (req, res) => {
  try {
    const source = Number(req.params.source);
    if (!Number.isInteger(source)) throw new BadRequest('Expected a player id.');
    limitVisitor(req);
    // ?roles=browser: the visitor's browser makes the healer and tank rows on their own key.
    const roles = !rolesAllowed(req) ? 'locked' : req.query.roles === 'browser' && req.get('x-wcl-key') ? 'browser' : 'server';
    res.json(await raidSummary(clientFor(req), reportCode(req.params.code), source, roles));
  } catch (err) {
    fail(res, 'Raid overview', err);
  }
});

app.get('/api/guild/:code', async (req, res) => {
  try {
    limitVisitor(req, 5);
    res.json(await guildSummary(clientFor(req), reportCode(req.params.code)));
  } catch (err) {
    fail(res, 'Guild overview', err);
  }
});

app.get('/api/guild/:code/healers', async (req, res) => {
  try {
    requireRoleKey(req);
    limitVisitor(req, 2);
    res.json(await healerRaidSummary(clientFor(req), reportCode(req.params.code)));
  } catch (err) {
    fail(res, 'Raid healers', err);
  }
});

// The rolling healer score: the healer's kills over four weeks, then each kill's score inputs
// (the browser keeps them, so it asks only for kills it hasn't seen).
app.get('/api/healer/history/:code/:source', async (req, res) => {
  try {
    const source = Number(req.params.source);
    if (!Number.isInteger(source)) throw new BadRequest('Expected a player id.');
    requireRoleKey(req);
    limitVisitor(req);
    res.json(await healerHistory(clientFor(req), reportCode(req.params.code), source));
  } catch (err) {
    fail(res, 'Healer history', err);
  }
});

app.get('/api/healer/kill/:code/:fight', async (req, res) => {
  try {
    const fight = Number(req.params.fight);
    if (!Number.isInteger(fight)) throw new BadRequest('Expected a fight id.');
    requireRoleKey(req);
    limitVisitor(req);
    res.json(await healerKillScores(clientFor(req), reportCode(req.params.code), fight));
  } catch (err) {
    fail(res, 'Healer kill', err);
  }
});

app.get('/api/guild/:code/tanks', async (req, res) => {
  try {
    requireRoleKey(req);
    limitVisitor(req, 2);
    res.json(await tankRaidSummary(clientFor(req), reportCode(req.params.code)));
  } catch (err) {
    fail(res, 'Raid tanks', err);
  }
});

app.get('/api/progress/:code/:source', async (req, res) => {
  try {
    const source = Number(req.params.source);
    if (!Number.isInteger(source)) throw new BadRequest('Expected a player id.');
    limitVisitor(req);
    res.json(await progressSummary(clientFor(req), reportCode(req.params.code), source));
  } catch (err) {
    fail(res, 'Progress', err);
  }
});

const HEAL_OR_TANK_TREES = /^(Holy|Discipline|Restoration|Protection|Justicar|Guardian|Dreamstate)$/;

/**
 * Whether a player gets the healer, tank or DPS analysis on a kill. Players whose spec isn't a
 * simmed DPS spec get the tank or healer analysis (each says so if the player wasn't tanking or
 * healing); players in a DPS tree we don't support yet (and classes that can't heal or tank) go on
 * to the DPS analysis, which says so.
 */
async function roleOf(client: WclClient, code: string, fight: number, source: number) {
  const fights = await client.fights(code);
  const actor = fights.friendlies.find((a) => a.id === source);
  const theFight = fights.fights.find((f) => f.id === fight);
  // A bare class icon ("Druid") may be a tank with DPS talents (feral), so tanking is checked first. Warcraft Logs
  // gives bears the cat's "Druid-Feral" icon: one in bear form most of the fight is a tank.
  const bear = actor?.icon === FERAL_ICON && (await inBearForm(client, code, fight, source, fights));
  const tanking = bear || (!!actor && !specForIcon(actor.icon) && mayTank(actor.icon) && (await isTanking(client, code, fight, source, fights)));
  const spec = actor && theFight && !tanking ? await dpsSpecFor(client, code, theFight, actor) : undefined;
  const dpsTree = !!actor && !!theFight && !spec && !tanking && !HEAL_OR_TANK_TREES.test((await specNameOf(client, code, theFight, actor)) ?? 'Restoration');
  if (actor && !spec && !dpsTree && (tanking || mayHeal(actor.icon) || mayTank(actor.icon))) {
    return { kind: tanking || (await isTanking(client, code, fight, source, fights)) ? ('tank' as const) : ('healer' as const) };
  }
  return { kind: 'dps' as const, spec };
}

// With the visitor's own key, the browser runs healer and tank analyses itself (web/src/roleBrowser.ts)
// and only asks the server which one a player gets.
app.get('/api/role/:code/:fight/:source', async (req, res) => {
  try {
    const fight = Number(req.params.fight);
    const source = Number(req.params.source);
    if (!Number.isInteger(fight) || !Number.isInteger(source)) throw new BadRequest('Expected a fight and a player id.');
    limitVisitor(req);
    res.json({ kind: (await roleOf(clientFor(req), reportCode(req.params.code), fight, source)).kind });
  } catch (err) {
    fail(res, 'Role', err);
  }
});

const ANALYSIS_ID = /^[0-9a-f-]{36}$/;
/** You and your peers. */
const MAX_TANK_SIM_PLAYERS = 12;

// A tank analysis made in the browser: the server keeps what its sims need, as for its own tank
// analyses. The sims fetch each tank's gear with the visitor's key and run in their browser.
app.post('/api/tank/sims', (req, res) => {
  try {
    roleClient(req);
    const stored = req.body as StoredTank;
    const players = stored?.simInput?.players;
    if (typeof stored?.analysis?.id !== 'string' || !ANALYSIS_ID.test(stored.analysis.id) || !Array.isArray(players) || players.length > MAX_TANK_SIM_PLAYERS || !players.every((p) => REPORT_CODE.test(p?.report))) {
      throw new BadRequest('Expected { analysis, simInput } from a tank analysis.');
    }
    if (!spend(tankUploads, req, TANK_UPLOADS_PER_HOUR, 1)) throw new BadRequest('Too many tank analyses this hour. Wait a bit.');
    remember(stored.analysis.id, async (run, parallel, simClient) => runTankSims(stored, simClient(), run, iterations, log, parallel));
    res.json({ ok: true });
  } catch (err) {
    fail(res, 'Tank sims', err);
  }
});

app.post('/api/analyze', async (req, res) => {
  try {
    const { report, fight, source, mode = 'auto', refs = [] } = req.body ?? {};
    if (!Number.isInteger(fight) || !Number.isInteger(source)) throw new BadRequest('Expected { report, fight, source }');
    if (!REQUESTED_MODES.includes(mode)) throw new BadRequest(`mode must be one of ${REQUESTED_MODES.join(', ')}`);
    if (!Array.isArray(refs) || refs.length > MAX_REFERENCE_REPORTS) throw new BadRequest(`refs must be a list of at most ${MAX_REFERENCE_REPORTS} reports`);
    const refCodes = refs.map(reportCode);
    limitVisitor(req);
    const client = clientFor(req);
    const code = reportCode(report);
    const role = await roleOf(client, code, fight, source);
    if (role.kind !== 'dps') requireRoleKey(req);
    // The analysis fetches the players it compares with, not just this one; each pasted report adds one.
    limitVisitor(req, 2 + refCodes.length);
    if (role.kind !== 'dps') {
      if (role.kind === 'tank') {
        const stored = await analyzeTank(client, code, fight, source, log);
        remember(stored.analysis.id, async (run, parallel, simClient) => runTankSims(stored, simClient(), run, iterations, log, parallel));
        res.json(stored.analysis);
      } else {
        res.json(await analyzeHealer(client, code, fight, source, log));
      }
      return;
    }
    const stored = await analyze(client, code, fight, source, log, mode as RequestedMode, role.spec, refCodes);
    rememberDps(stored);
    res.json(stored.result);
  } catch (err) {
    fail(res, 'Analyze', err);
  }
});

app.post('/api/sim', async (req, res) => {
  const stored = analyses.get(req.body?.analysisId);
  if (!stored) {
    res.status(404).json({ error: 'Analysis not found (the server may have restarted). Run the analysis again.' });
    return;
  }
  if (SIM_MODE === 'browser') {
    // Start the run (once); the browser then picks up jobs from /api/sim/:id/jobs.
    if (!stored.sim) {
      const browser = new BrowserSims();
      stored.browser = browser;
      stored.simResult = undefined;
      stored.simError = undefined;
      stored.sim = stored.simulate(browser.run, BROWSER_PARALLEL, () => roleClient(req));
      stored.sim.then(
        (result) => {
          stored.simResult = result;
          browser.notify();
        },
        (err) => {
          stored.simError = (err as Error).message;
          stored.sim = undefined;
          log(`Sim failed: ${stored.simError}`);
          browser.notify();
        },
      );
    }
    res.json({ mode: 'browser' });
    return;
  }
  if (!cliPath || !fs.existsSync(cliPath)) {
    res.status(500).json({ error: `WoWSims CLI not found at "${cliPath}". Set WOWSIMS_CLI in .env, or use SIM_MODE=browser.` });
    return;
  }
  try {
    // Asking again for the same analysis (a retry, a second tab) reuses the run.
    stored.sim ??= queued(() => stored.simulate((request) => runSim(cliPath, request), CLI_PARALLEL, () => roleClient(req)));
    res.json(await stored.sim);
  } catch (err) {
    stored.sim = undefined;
    log(`Sim failed: ${(err as Error).message}`);
    res.status(500).json({ error: (err as Error).message });
  }
});

/** Browser mode: sims waiting to run (long poll), or the finished result. */
app.get('/api/sim/:id/jobs', async (req, res) => {
  const stored = analyses.get(req.params.id);
  if (!stored?.browser) {
    res.status(404).json({ error: 'Analysis not found (the server may have restarted). Run the analysis again.' });
    return;
  }
  const done = () => !!stored.simResult || !!stored.simError;
  const jobs = await stored.browser.take(15_000, done, String(req.query.runner ?? ''));
  res.json({ jobs, result: stored.simResult, error: stored.simError });
});

/** Browser mode: results of sims the browser ran. */
app.post('/api/sim/:id/results', (req, res) => {
  const stored = analyses.get(req.params.id);
  const results = req.body?.results as JobOutcome[] | undefined;
  if (!stored?.browser || !Array.isArray(results)) {
    res.status(404).json({ error: 'Analysis not found.' });
    return;
  }
  for (const r of results) if (r && typeof r.id === 'string') stored.browser.complete(r);
  res.json({ ok: true });
});

// In production, serve the built web UI.
const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  // The sim is stored gzipped; let the browser unpack it on the way in, and cache it for a day.
  app.get('/sim/wowsim.wasm.gz', (_req, res) => {
    res.set({ 'Content-Type': 'application/wasm', 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=86400' });
    res.sendFile(path.join(dist, 'sim', 'wowsim.wasm.gz'));
  });
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

void pruneCache().catch((err) => log(`Cache trim failed: ${(err as Error).message}`));

// A promise that fails with no one listening (a missed catch) is a bug, but it shouldn't stop the server and every
// analysis on it: say so and keep serving.
process.on('unhandledRejection', (err) => log(`Unhandled failure (a bug): ${(err as Error)?.stack ?? err}`));

// A local install has no login, so it's only open to this pc. API_PORT is what marks one (see PORT
// above); hosts give the port in PORT and need to reach the server from outside.
const HOST = process.env.HOST ?? (process.env.API_PORT ? '127.0.0.1' : '0.0.0.0');
app.listen(PORT, HOST, () => {
  log(`Server listening on http://localhost:${PORT} (sims: ${SIM_MODE}${serverClient ? '' : '; no server API key: visitors must bring their own'})`);
  // On the developer's machine only: say when WoWSims Forever has a newer release. A failed check stays quiet.
  newerReleaseNotice().then((notice) => notice && log(notice), () => {});
});
