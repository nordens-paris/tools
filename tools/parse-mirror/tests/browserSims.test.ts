import assert from 'node:assert/strict';
import { test } from 'node:test';

// What the browser gives the sim runner, enough for one worker.
const g = globalThis as unknown as Record<string, unknown>;
g.__SIM_VERSION__ = 'test';
Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 2 }, configurable: true });
g.sessionStorage = { getItem: () => null };
g.localStorage = { getItem: () => null };

/** What the next sim does: answer, crash the worker, or never answer (a stuck sim). */
let next: 'answer' | 'crash' | 'hang' = 'answer';
let workersMade = 0;
/** Sims handed to a worker. */
let sims = 0;
class FakeWorker {
  onmessage?: (e: { data: unknown }) => void;
  onerror?: (e: { message: string }) => void;
  terminated = false;
  constructor() {
    workersMade++;
  }
  postMessage(msg: { type: string; id?: string }) {
    if (this.terminated) return;
    if (msg.type === 'sim') sims++;
    if (msg.type === 'init') queueMicrotask(() => this.onmessage?.({ data: { type: 'ready' } }));
    else if (next === 'crash') queueMicrotask(() => this.onerror?.({ message: 'out of memory' }));
    else if (next === 'hang') next = 'answer';
    else queueMicrotask(() => !this.terminated && this.onmessage?.({ data: { type: 'result', id: msg.id, player: { dps: { avg: 1, stdev: 0 } } } }));
  }
  terminate() {
    this.terminated = true;
  }
}
g.Worker = FakeWorker;

/**
 * A server with `jobCount` jobs; it fails the run when told a job failed, as the real one does, and is done once every
 * job has an answer. `resultFails`: how many result uploads fail first (a network blip).
 */
function server(jobCount = 1, resultFails = 0) {
  const posted: { results: { error?: string }[] }[] = [];
  const calls = { sim: 0, jobs: 0, leave: 0 };
  let handedOut = false;
  globalThis.fetch = (async (url: string, init?: { body?: string; signal?: AbortSignal }) => {
    const json = (body: unknown) => new Response(JSON.stringify(body));
    if (url.startsWith('/sim/')) return new Response(new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
    if (url === '/api/sim') {
      calls.sim++;
      return json({ mode: 'browser' });
    }
    if (url.includes('/leave')) {
      calls.leave++;
      return json({ ok: true });
    }
    if (url.includes('/results')) {
      if (resultFails-- > 0) throw new TypeError('Failed to fetch');
      posted.push(JSON.parse(init!.body!));
      return json({ ok: true });
    }
    calls.jobs++;
    if (!handedOut) {
      handedOut = true;
      return json({ jobs: Array.from({ length: jobCount }, (_, i) => ({ id: `job${i}`, request: {} })) });
    }
    await new Promise((resolve, reject) => {
      setTimeout(resolve, 5);
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
    const failed = posted.flatMap((p) => p.results).find((r) => r.error);
    if (failed) return json({ jobs: [], error: `WoWSims failed: ${failed.error}` });
    return json({ jobs: [], ...(posted.length >= jobCount ? { result: { ok: true } } : {}) });
  }) as typeof fetch;
  return { posted, calls };
}

// First in the file: the compiled sim is kept for the rest of the page's life.
test('the sim is downloaded ahead once, and a failed download is tried again by the run', async () => {
  const { preloadSim, runBrowserSims } = await import('../web/src/browserSims.ts');
  server();
  const answer = globalThis.fetch;
  let downloads = 0;
  let offline = true;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (url.startsWith('/sim/')) {
      downloads++;
      if (offline) throw new TypeError('Failed to fetch');
    }
    return answer(url, init);
  }) as typeof fetch;
  preloadSim();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(downloads, 1);
  offline = false;
  preloadSim();
  preloadSim();
  // No workers before there's something to sim.
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(workersMade, 0);
  assert.deepEqual(await runBrowserSims('ahead', () => {}), { ok: true });
  assert.equal(downloads, 2);
});

test('a sim run finishes', async () => {
  const { runBrowserSims } = await import('../web/src/browserSims.ts');
  server();
  assert.deepEqual(await runBrowserSims('a', () => {}), { ok: true });
});

test('a worker that crashes fails its job, and the next run still has workers', async () => {
  const { runBrowserSims } = await import('../web/src/browserSims.ts');
  const { posted } = server();
  next = 'crash';
  await assert.rejects(runBrowserSims('b', () => {}), /out of memory/);
  assert.equal(posted[0].results[0].error, 'out of memory');
  next = 'answer';
  server();
  assert.deepEqual(await runBrowserSims('c', () => {}), { ok: true });
});

test('a stuck sim times out, and its worker is replaced instead of taking the next job', async () => {
  const { runBrowserSims, simLimits } = await import('../web/src/browserSims.ts');
  simLimits.jobTimeoutMs = 30;
  try {
    const { posted } = server(1);
    const before = workersMade;
    next = 'hang';
    await assert.rejects(runBrowserSims('d', () => {}), /took too long/);
    assert.equal(posted[0].results[0].error, 'The sim took too long');
    assert.equal(workersMade, before + 1);
    server(3);
    assert.deepEqual(await runBrowserSims('e', () => {}), { ok: true });
  } finally {
    simLimits.jobTimeoutMs = 10 * 60_000;
  }
});

test('a result upload that fails once is sent again', async () => {
  const { runBrowserSims } = await import('../web/src/browserSims.ts');
  const { posted } = server(1, 1);
  assert.deepEqual(await runBrowserSims('f', () => {}), { ok: true });
  assert.equal(posted.length, 1);
});

test('asking twice for the same analysis joins one run', async () => {
  const { runBrowserSims } = await import('../web/src/browserSims.ts');
  const { calls } = server(2);
  const [a, b] = await Promise.all([runBrowserSims('g', () => {}), runBrowserSims('g', () => {})]);
  assert.deepEqual([a, b], [{ ok: true }, { ok: true }]);
  assert.equal(calls.sim, 1);
});

test('a sim this browser has run before comes from its cache', async () => {
  const { runBrowserSims, simCache } = await import('../web/src/browserSims.ts');
  const kept = new Map<string, unknown>();
  const saved = { ...simCache };
  simCache.read = async (key) => kept.get(key);
  simCache.write = (key, value) => kept.set(key, value);
  try {
    server(2);
    assert.deepEqual(await runBrowserSims('cache1', () => {}), { ok: true });
    // Two jobs with the same request: simmed once or twice (they run side by side), kept once.
    assert.equal(kept.size, 1);
    assert.ok(sims > 0);
    const before = sims;
    const { posted } = server(2);
    assert.deepEqual(await runBrowserSims('cache2', () => {}), { ok: true });
    assert.equal(sims, before);
    assert.deepEqual(posted.flatMap((p) => p.results).map((r) => (r as { player?: unknown }).player), [{ dps: { avg: 1, stdev: 0 } }, { dps: { avg: 1, stdev: 0 } }]);
  } finally {
    Object.assign(simCache, saved);
  }
});

test('giving up a run stops it and tells the server', async () => {
  const { runBrowserSims } = await import('../web/src/browserSims.ts');
  const { calls } = server(1);
  next = 'hang';
  const controller = new AbortController();
  const running = runBrowserSims('h', () => {}, controller.signal);
  await new Promise((r) => setTimeout(r, 20));
  controller.abort();
  await assert.rejects(running, { name: 'AbortError' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.leave, 1);
  next = 'answer';
});
