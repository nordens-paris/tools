// The analyses kept for their sims, and the routes that run those sims: on this machine with the WoWSims command line
// tool, or in the visitor's browser (the server hands out jobs and collects the results).
import fs from 'node:fs';

import type express from 'express';

import type { SimResult, TankSimResult } from '../../shared/types.ts';
import { BrowserSims, type JobOutcome } from '../sim/browser.ts';
import { runSim } from '../sim/runner.ts';
import { CLI_PARALLEL, type SimRun } from '../sim/scenarios.ts';
import type { WclClient } from '../wcl/client.ts';

export type AnySimResult = SimResult | TankSimResult;

export interface Stored {
  /**
   * Runs the analysis's sims through `run`. Tank sims fetch the peers' gear first, with the Warcraft
   * Logs client of the request that starts them (the visitor's own key, if they gave one).
   */
  simulate: (run: SimRun, parallel: number, client: () => WclClient) => Promise<AnySimResult>;
  sim?: Promise<AnySimResult>;
  /** Sims are running: the analysis isn't dropped to make room. */
  running?: boolean;
  /** Browser mode: the jobs waiting for the browser, and how the run ended. */
  browser?: BrowserSims;
  simResult?: AnySimResult;
  simError?: string;
  /** Size of an analysis a browser sent (tank sims), counted against the uploads' memory cap. */
  bytes: number;
}

/** Refused analyses remembered, to tell their page why it gets no sims. */
const MAX_REFUSED = 200;

/**
 * Analyses kept in memory so the sim step can reuse the collected data. Oldest go first, but never while their sims
 * run, unless the browser running them has gone. Each takes a few MB; free hosts often have 512 MB.
 */
export class AnalysisStore {
  private items = new Map<string, Stored>();
  private uploadBytes = 0;
  private refused = new Set<string>();

  constructor(
    private maxCount: number,
    private maxUploadBytes: number,
  ) {}

  get(id: string): Stored | undefined {
    return this.items.get(id);
  }

  has(id: string) {
    return this.items.has(id);
  }

  get size() {
    return this.items.size;
  }

  /** Whether there was no room for this analysis when it was made. */
  wasRefused(id: string) {
    return this.refused.has(id);
  }

  /** Keeps an analysis; false if there was no room for it (everything older is still simming). */
  remember(id: string, simulate: Stored['simulate'], bytes = 0): boolean {
    this.drop(id);
    this.refused.delete(id);
    this.items.set(id, { simulate, bytes });
    this.uploadBytes += bytes;
    for (const [oldId, old] of this.items) {
      if (this.items.size <= this.maxCount && this.uploadBytes <= this.maxUploadBytes) break;
      if (!old.running || old.browser?.abandoned) this.drop(oldId);
    }
    if (this.items.has(id)) return true;
    this.refused.add(id);
    if (this.refused.size > MAX_REFUSED) this.refused.delete(this.refused.values().next().value!);
    return false;
  }

  private drop(id: string) {
    const old = this.items.get(id);
    if (!old) return;
    this.uploadBytes -= old.bytes;
    this.items.delete(id);
    // Its unanswered jobs would otherwise keep the analysis (and a visitor's key, for tank sims) in memory.
    if (old.running) old.browser?.cancel('Nobody was running these sims any more.');
  }
}

export interface SimRouteOptions {
  store: AnalysisStore;
  simMode: 'browser' | 'cli';
  cliPath?: string;
  /** The Warcraft Logs client for the request that starts a run (peers' gear for tank sims). */
  clientFor: (req: express.Request) => WclClient;
  log: (msg: string) => void;
}

// Sims handed to the browser at once. More than it has workers, so the next job is already there
// while a result is on its way back; the browser runs them one per worker.
const BROWSER_PARALLEL = 24;
/** How long a browser's request for jobs waits for one (a long poll). */
const JOBS_WAIT_MS = 15_000;
const NOT_FOUND = 'Analysis not found (the server may have restarted). Run the analysis again.';
const BUSY = 'The server is busy with other sims. Reload the page in a few minutes.';

/** Marks the stored analysis as simming until `sim` settles. */
function track(stored: Stored, sim: Promise<AnySimResult>) {
  stored.sim = sim;
  stored.running = true;
  sim.then(
    () => (stored.running = false),
    () => (stored.running = false),
  );
  return sim;
}

export function simRoutes(app: express.Express, { store, simMode, cliPath, clientFor, log }: SimRouteOptions) {
  // Sims use every CPU core, so they run one at a time.
  let simQueue: Promise<unknown> = Promise.resolve();
  const queued = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = simQueue.then(fn, fn);
    simQueue = next.catch(() => {});
    return next;
  };

  app.post('/api/sim', async (req, res) => {
    const stored = typeof req.body?.analysisId === 'string' ? store.get(req.body.analysisId) : undefined;
    if (!stored) {
      if (store.wasRefused(String(req.body?.analysisId))) res.status(503).json({ error: BUSY });
      else res.status(404).json({ error: NOT_FOUND });
      return;
    }
    if (simMode === 'browser') {
      // Start the run (once); the browser then picks up jobs from /api/sim/:id/jobs.
      if (!stored.sim) {
        const browser = new BrowserSims();
        stored.browser = browser;
        stored.simResult = undefined;
        stored.simError = undefined;
        track(stored, stored.simulate(browser.run, BROWSER_PARALLEL, () => clientFor(req))).then(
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
      if (!stored.sim) track(stored, queued(() => stored.simulate((request) => runSim(cliPath, request), CLI_PARALLEL, () => clientFor(req))));
      res.json(await stored.sim);
    } catch (err) {
      stored.sim = undefined;
      log(`Sim failed: ${(err as Error).message}`);
      res.status(500).json({ error: (err as Error).message });
    }
  });

  /** Browser mode: sims waiting to run (long poll), or the finished result. */
  app.get('/api/sim/:id/jobs', async (req, res) => {
    const stored = store.get(req.params.id);
    if (!stored?.browser) {
      res.status(404).json({ error: NOT_FOUND });
      return;
    }
    const done = () => !!stored.simResult || !!stored.simError;
    const jobs = await stored.browser.take(JOBS_WAIT_MS, done, String(req.query.runner ?? ''));
    res.json({ jobs, result: stored.simResult, error: stored.simError });
  });

  /** Browser mode: results of sims the browser ran. */
  app.post('/api/sim/:id/results', (req, res) => {
    const stored = store.get(req.params.id);
    const results = req.body?.results as JobOutcome[] | undefined;
    if (!stored?.browser || !Array.isArray(results)) {
      res.status(404).json({ error: 'Analysis not found.' });
      return;
    }
    for (const r of results) if (r && typeof r.id === 'string') stored.browser.complete(r);
    res.json({ ok: true });
  });

  /** Browser mode: the browser gave up the run (the visitor went elsewhere); its jobs go to the next browser. */
  app.post('/api/sim/:id/leave', (req, res) => {
    store.get(req.params.id)?.browser?.leave(String(req.query.runner ?? ''));
    res.json({ ok: true });
  });
}
