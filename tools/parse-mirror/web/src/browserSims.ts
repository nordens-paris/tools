// Runs the server's sims in this browser: WoWSims compiled to WebAssembly, in a pool of Web
// Workers. The server decides what to sim (one job per sim) and puts the results together.
import type { SimResult } from '../../shared/types.ts';
import { getApiKey } from './apiKey.ts';
import { readStored, writeStored } from './wclStore.ts';

interface Job {
  id: string;
  request: unknown;
}
interface JobResult {
  id: string;
  player?: unknown;
  error?: string;
  /** The worker died on it, which says little about the sim itself: it's worth another try on a new worker. */
  crashed?: boolean;
}

/** A hash of the sim's files (vite.config.ts). */
declare const __SIM_VERSION__: string;

// Built by scripts/build-wowsims.mjs: gzipped, so it's 7 MB to download instead of 42.
const WASM_URL = `/sim/wowsim.wasm.gz?v=${__SIM_VERSION__}`;

let modulePromise: Promise<WebAssembly.Module> | undefined;
/** Downloads and compiles WoWSims once; every worker shares the compiled module. */
function wasmModule() {
  modulePromise ??= (async () => {
    const res = await fetch(WASM_URL);
    if (!res.ok) throw new Error(`Couldn't load the sim (${res.status})`);
    // Servers that send it with Content-Encoding: gzip get it unpacked by the browser already;
    // otherwise unpack it here. WebAssembly starts with "\0asm".
    let bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes[0] !== 0 || bytes[1] !== 0x61) {
      bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    }
    return WebAssembly.compile(bytes);
  })();
  modulePromise.catch(() => (modulePromise = undefined));
  return modulePromise;
}

/**
 * Downloads and compiles the sim ahead of time, while the server still works on the analysis. Workers only start with
 * the sims, since they hold a lot of memory. A failed download is tried again by the run that needs it.
 */
export function preloadSim(): void {
  wasmModule().catch(() => {});
}

/** In Node (the tests) a waiting timer mustn't keep the process alive; browsers have no unref. */
const unref = (timer: unknown) => (timer as { unref?: () => void }).unref?.();

/**
 * Finished sims kept in this browser (with the report data, wclStore.ts). Every sim uses the same random seed, so the
 * same request on the same build of the sim gives the same result: a top player's own sims and luck sims come back in
 * the next analysis of that boss and spec. Replaceable in tests.
 */
export const simCache: { read: (key: string) => Promise<unknown>; write: (key: string, value: unknown) => unknown } = { read: readStored, write: writeStored };

/** The cache key of a sim: the sim's build and a hash of its request. None where the page has no crypto.subtle. */
async function simKey(request: unknown): Promise<string | undefined> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return undefined;
  try {
    const digest = new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(request))));
    return `sim:${__SIM_VERSION__}:${Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return undefined;
  }
}

/** One job: from the cache when this browser has simmed the same request before, else on a worker (then kept). */
async function simJob(workers: Pool, job: Job, runner: string, signal: AbortSignal): Promise<JobResult> {
  const key = await simKey(job.request);
  const kept = key ? await Promise.resolve(simCache.read(key)).catch(() => undefined) : undefined;
  if (kept) return { id: job.id, player: kept };
  // Given up while looking: the pool has already dropped this run's queue.
  if (signal.aborted) return { id: job.id, error: 'cancelled' };
  const { crashed: _, ...result } = await workers.run(job, runner);
  if (key && result.player && !result.error) void Promise.resolve(simCache.write(key, result.player)).catch(() => {});
  return result;
}

/**
 * Longest a sim may take (a worker that never answers would otherwise hang the run for good), and how long after the
 * last sim the workers are closed, to give their memory back. Settings for tests.
 */
export const simLimits = { jobTimeoutMs: 10 * 60_000, idleCloseMs: 60_000 };

/**
 * One Web Worker with WoWSims. A sim runs synchronously inside it, so a stuck one can't be interrupted: the worker is
 * thrown away instead (`broken`), and the pool starts a new one.
 */
class SimWorker {
  private worker = new Worker(`/sim/worker.js?v=${__SIM_VERSION__}`);
  private pending = new Map<string, (r: JobResult) => void>();
  readonly ready: Promise<void>;
  /** Crashed, or a sim in it ran out of time: no more jobs go to it. */
  broken = false;

  constructor(module: WebAssembly.Module) {
    this.ready = new Promise((resolve, reject) => {
      this.worker.onmessage = (e: MessageEvent) => {
        const msg = e.data;
        if (msg.type === 'ready') resolve();
        else if (msg.type === 'failed') reject(new Error(msg.error));
        else if (msg.type === 'result') {
          // Broken before the job is answered, so the pool replaces the worker instead of using it again.
          if (msg.crashed) this.break(msg.error, true);
          else this.finish(msg);
        }
      };
      this.worker.onerror = (e) => {
        const error = e.message || 'Sim worker crashed';
        reject(new Error(error));
        this.break(error, true);
      };
    });
    this.worker.postMessage({ type: 'init', module });
  }

  private finish(result: JobResult) {
    this.pending.get(result.id)?.(result);
    this.pending.delete(result.id);
  }

  /** Stops the worker; whatever it was running fails with `error`. `crashed`: it died by itself. */
  break(error: string, crashed = false) {
    this.broken = true;
    this.worker.terminate();
    for (const id of [...this.pending.keys()]) this.finish({ id, error, ...(crashed ? { crashed } : {}) });
  }

  run(job: Job): Promise<JobResult> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.break('The sim took too long'), simLimits.jobTimeoutMs);
      unref(timer);
      this.pending.set(job.id, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
      this.worker.postMessage({ type: 'sim', id: job.id, request: JSON.stringify(job.request) });
    });
  }
}

/**
 * One worker per core, leaving one for the page. Each sim runs on a single core in WebAssembly, so
 * workers are what makes it fast, but each holds 130–200 MB: at most 6, or up to 10 when the
 * browser reports at least 8 GB of memory (Chrome and Edge do; others keep 6).
 */
function workerCount() {
  const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const cap = memoryGb && memoryGb >= 8 ? 10 : 6;
  return Math.max(1, Math.min(cap, (navigator.hardwareConcurrency || 4) - 1));
}

const NO_WORKER = 'No sim worker could start';

interface Queued {
  job: Job;
  run: string;
  resolve: (r: JobResult) => void;
  /** It has crashed a worker once. */
  retried?: boolean;
}

/**
 * The workers and one queue of jobs for every run on the page, so two runs (two analyses, or one opened twice)
 * never hand one worker two sims at once. A worker that broke is replaced, and a job it crashed on runs once more.
 */
class Pool {
  private idle: SimWorker[] = [];
  private queue: Queued[] = [];
  private closed = false;

  constructor(
    private module: WebAssembly.Module,
    private workers: SimWorker[],
  ) {
    this.idle = [...workers];
  }

  run(job: Job, run: string): Promise<JobResult> {
    if (this.closed) return Promise.resolve({ id: job.id, error: NO_WORKER });
    return new Promise((resolve) => {
      this.queue.push({ job, run, resolve });
      this.pump();
    });
  }

  /** Drops a run's jobs that haven't started (the run was given up). */
  cancel(run: string) {
    const [gone, kept] = [this.queue.filter((q) => q.run === run), this.queue.filter((q) => q.run !== run)];
    this.queue = kept;
    for (const q of gone) q.resolve({ id: q.job.id, error: 'cancelled' });
  }

  close() {
    this.closed = true;
    for (const w of this.workers) w.break('Sim worker closed');
    for (const q of this.queue.splice(0)) q.resolve({ id: q.job.id, error: 'Sim worker closed' });
  }

  private pump() {
    while (this.queue.length && this.idle.length) {
      const next = this.queue.shift()!;
      const worker = this.idle.pop()!;
      void worker.run(next.job).then((result) => {
        // Closed meanwhile: there is no pool to go back to.
        if (this.closed) return next.resolve(result);
        if (worker.broken) this.replace(worker);
        else this.idle.push(worker);
        if (result.crashed && !next.retried) this.queue.unshift({ ...next, retried: true });
        else next.resolve(result);
        this.pump();
      });
    }
  }

  private replace(old: SimWorker) {
    const fresh = new SimWorker(this.module);
    this.workers = this.workers.map((w) => (w === old ? fresh : w));
    fresh.ready.then(
      () => {
        if (fresh.broken) return;
        this.idle.push(fresh);
        this.pump();
      },
      // A new worker that can't even start: carry on with the others (and fail the jobs if none are left).
      () => {
        this.workers = this.workers.filter((w) => w !== fresh);
        if (this.workers.length) return;
        // The next run starts a pool of its own.
        this.closed = true;
        poolPromise = undefined;
        for (const q of this.queue.splice(0)) q.resolve({ id: q.job.id, error: NO_WORKER });
      },
    );
  }
}

let idleTimer: ReturnType<typeof setTimeout> | undefined;
let poolPromise: Promise<Pool> | undefined;
function pool() {
  clearTimeout(idleTimer);
  poolPromise ??= (async () => {
    const module = await wasmModule();
    const workers = Array.from({ length: workerCount() }, () => new SimWorker(module));
    // One that can't start (short of memory) leaves the sims to the others.
    const started = await Promise.allSettled(workers.map((w) => w.ready));
    const failed = started.filter((s) => s.status === 'rejected');
    if (failed.length === workers.length) throw failed[0].reason;
    workers.forEach((w, i) => started[i].status === 'rejected' && w.break('Sim worker closed'));
    return new Pool(module, workers.filter((w) => !w.broken));
  })();
  poolPromise.catch(() => (poolPromise = undefined));
  return poolPromise;
}
function closeWhenIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    const closing = poolPromise;
    poolPromise = undefined;
    void closing?.then((p) => p.close(), () => {});
  }, simLimits.idleCloseMs);
  unref(idleTimer);
}

async function call<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const key = getApiKey();
  const res = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(key ? { 'X-WCL-Key': key } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({ error: `Server error (${res.status})` }));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sends a job's result, trying again after a network blip: one lost answer shouldn't fail the whole run. */
async function sendResult(analysisId: string, result: JobResult, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call(`/api/sim/${analysisId}/results`, { results: [result] }, signal);
    } catch (err) {
      if (signal.aborted || attempt >= 3) throw err;
      await sleep(1_000 * 2 ** attempt);
    }
  }
}

const abortError = () => new DOMException('The sim run was given up', 'AbortError');

/** A run in progress, shared by everyone on the page who asked for the same analysis's sims. */
interface Run {
  result: Promise<unknown>;
  listeners: Set<(done: number, total: number) => void>;
  users: number;
  controller: AbortController;
  last?: [number, number];
}
const runs = new Map<string, Run>();

/**
 * Starts the sims for an analysis (or joins a run already going for it) and runs them here until the server has the
 * result. With `signal`, this caller gives up: once no one is waiting for a run any more, its jobs that haven't started
 * are dropped and it stops asking for more (the server hands them out again if the analysis is opened again).
 */
export function runBrowserSims<T = SimResult>(analysisId: string, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(abortError());
  let run = runs.get(analysisId);
  if (!run) {
    const controller = new AbortController();
    const listeners = new Set<(done: number, total: number) => void>();
    const created: Run = { listeners, users: 0, controller, result: Promise.resolve() };
    created.result = simulate(analysisId, (done, total) => {
      created.last = [done, total];
      for (const l of listeners) l(done, total);
    }, controller.signal).finally(() => {
      // Given up and opened again meanwhile: that's another run.
      if (runs.get(analysisId) === created) runs.delete(analysisId);
      if (!runs.size) closeWhenIdle();
    });
    runs.set(analysisId, created);
    run = created;
  }
  const mine = run;
  mine.users++;
  mine.listeners.add(onProgress);
  if (mine.last) onProgress(...mine.last);
  return new Promise<T>((resolve, reject) => {
    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      mine.listeners.delete(onProgress);
      if (--mine.users > 0 || runs.get(analysisId) !== mine) return;
      // Forgotten at once: opening the analysis again mustn't join a run that is ending (the sim may still be downloading).
      runs.delete(analysisId);
      mine.controller.abort();
    };
    signal?.addEventListener(
      'abort',
      () => {
        leave();
        reject(abortError());
      },
      { once: true },
    );
    mine.result.then(
      (r) => {
        leave();
        resolve(r as T);
      },
      (err) => {
        leave();
        reject(err);
      },
    );
  });
}

/**
 * Runs an analysis's jobs: jobs keep coming while earlier ones finish (luck sims depend on each player's first sim),
 * so fetching new jobs and running them happen side by side.
 */
async function simulate<T>(analysisId: string, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<T> {
  const workers = await pool();
  await call('/api/sim', { analysisId }, signal);
  let done = 0;
  let total = 0;
  const seen = new Set<string>();
  let failure: Error | undefined;
  // So the server can tell this page from one that left with jobs unanswered.
  const runner = Math.random().toString(36).slice(2);
  try {
    for (;;) {
      if (signal.aborted) throw abortError();
      if (failure) throw failure;
      const r = await call<{ jobs: Job[]; result?: T; error?: string }>(`/api/sim/${analysisId}/jobs?runner=${runner}`, undefined, signal);
      if (r.error) throw new Error(r.error);
      if (r.result) return r.result;
      // The server hands a job out again if no answer came for a while; it may still be running here.
      const fresh = r.jobs.filter((job) => !seen.has(job.id));
      for (const job of fresh) seen.add(job.id);
      total += fresh.length;
      onProgress(done, total);
      for (const job of fresh) {
        simJob(workers, job, runner, signal)
          .then((result) => {
            if (signal.aborted || result.error === 'cancelled') return;
            return sendResult(analysisId, result, signal).then(() => onProgress(++done, total));
          })
          .catch((err) => {
            failure ??= err as Error;
          });
      }
    }
  } finally {
    workers.cancel(runner);
    // Given up: the server can hand this page's unfinished jobs to the next one at once.
    if (signal.aborted) void fetch(`/api/sim/${analysisId}/leave?runner=${runner}`, { method: 'POST', keepalive: true }).catch(() => {});
  }
}
