// Sims run in the visitor's browser (WoWSims compiled to WebAssembly), so the server needs no CPU
// for them. The server still decides which sims to run (scenarios.ts); each one becomes a job that
// the browser picks up, runs and sends back. Jobs a browser took but never answered (tab closed,
// reload) are handed out again after a while.
import crypto from 'node:crypto';

import type { SimDps, SimPlayerMetrics } from './runner.ts';

const RESEND_AFTER_MS = 90_000;
/** A browser polls again as soon as it's answered (at most 15 s), so this long of silence means it left. */
const RUNNER_GONE_MS = 20_000;
/** No browser has asked for jobs or sent a result for this long: nobody is waiting for the run any more. */
const ABANDONED_AFTER_MS = 2 * 60_000;

interface Job {
  request: unknown;
  sentAt: number;
  sentTo?: string;
  resolve: (dps: SimDps) => void;
  reject: (err: Error) => void;
}

/** What the browser sends back for one job: the player's metrics, or an error. */
export interface JobOutcome {
  id: string;
  player?: SimPlayerMetrics & { dps: { avg: number; stdev: number; allValues?: number[] } };
  error?: string;
}

export class BrowserSims {
  private jobs = new Map<string, Job>();
  private wake: (() => void)[] = [];
  /** When each browser last asked for jobs. */
  private polled = new Map<string, number>();
  /** When any browser last asked for jobs or answered one. */
  private lastSeen = Date.now();
  private cancelled?: Error;

  /** Whether every browser on this run has gone (tab closed, another page opened). One may still come back to it. */
  get abandoned() {
    return Date.now() - this.lastSeen > ABANDONED_AFTER_MS;
  }

  /** Ends the run: the jobs still waiting fail, and so does every later one. */
  cancel(reason: string) {
    this.cancelled = new Error(reason);
    const jobs = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of jobs) job.reject(this.cancelled);
    this.notify();
  }

  /** Queues a sim for the browser; resolves when its result comes back. */
  run = (request: unknown): Promise<SimDps> =>
    new Promise((resolve, reject) => {
      if (this.cancelled) return reject(this.cancelled);
      this.jobs.set(crypto.randomUUID(), { request, sentAt: 0, resolve, reject });
      for (const w of this.wake.splice(0)) w();
    });

  /**
   * Jobs not handed out yet, handed out long ago or held by a browser that left, waiting up to
   * `waitMs` for new ones. `runner`: which browser is asking.
   */
  async take(waitMs: number, isDone: () => boolean, runner: string): Promise<{ id: string; request: unknown }[]> {
    this.lastSeen = Date.now();
    this.polled.set(runner, this.lastSeen);
    const left = (j: Job) => j.sentTo !== runner && Date.now() - (this.polled.get(j.sentTo ?? '') ?? 0) > RUNNER_GONE_MS;
    const due = () => [...this.jobs].filter(([, j]) => !j.sentAt || Date.now() - j.sentAt > RESEND_AFTER_MS || left(j));
    if (!due().length && !isDone()) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, waitMs);
        this.wake.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    const now = Date.now();
    return due().map(([id, j]) => {
      j.sentAt = now;
      j.sentTo = runner;
      return { id, request: j.request };
    });
  }

  complete(outcome: JobOutcome) {
    this.lastSeen = Date.now();
    const job = this.jobs.get(outcome.id);
    if (!job) return;
    this.jobs.delete(outcome.id);
    const dps = outcome.player?.dps;
    if (dps) job.resolve({ avg: dps.avg, stdev: dps.stdev, ...(Array.isArray(dps.allValues) && dps.allValues.length ? { values: dps.allValues } : {}), player: outcome.player! });
    else job.reject(new Error(`WoWSims failed: ${outcome.error ?? 'no result'}`));
  }

  /** A browser gave up the run: the jobs it holds go to the next browser that asks, without waiting. */
  leave(runner: string) {
    this.polled.delete(runner);
    for (const job of this.jobs.values()) if (job.sentTo === runner) job.sentAt = 0;
    this.notify();
  }

  /** Wakes a waiting browser request (e.g. when the whole run is done). */
  notify() {
    for (const w of this.wake.splice(0)) w();
  }
}
