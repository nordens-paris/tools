// The web server's routes (server/app.ts) with a fake Warcraft Logs client: validation, error codes, limits, the
// headers, and a browser sim run from start to result.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, test } from 'node:test';

import express from 'express';

import { type AppOptions, createApp } from '../server/app.ts';
import { HourlyLimit } from '../server/http/limits.ts';
import { AnalysisStore, simRoutes } from '../server/http/sims.ts';
import type { WclClient } from '../server/wcl/client.ts';

const REPORT = 'AbCdEfGh12345678';
const KEY = 'k'.repeat(32);

/** A Warcraft Logs client with one report: a boss kill and a player, or a failure for `broken`. */
function fakeClient(): WclClient {
  return {
    fights: async (code: string) => {
      if (code === 'BrokenBrokenBrok') throw new Error('Warcraft Logs report/fights failed (500)');
      return {
        title: 'Test raid',
        lang: 'en',
        fights: [{ id: 1, boss: 1084, name: 'Onyxia', kill: true, start_time: 0, end_time: 60_000 }],
        friendlies: [{ id: 5, name: 'Tester', type: 'Warrior', icon: 'Warrior-Fury', server: 'Test', fights: [{ id: 1 }] }],
        enemies: [],
      };
    },
    quota: () => ({ limit: 3600, remaining: 3600 }),
  } as unknown as WclClient;
}

const servers: { close(): void }[] = [];
after(() => servers.forEach((s) => s.close()));

const appDefaults: AppOptions = {
  wclHost: 'fresh.warcraftlogs.com',
  serverClient: fakeClient(),
  clientForKey: () => fakeClient(),
  simMode: 'browser',
  iterations: 100,
  rolesNeedOwnKey: true,
  visitorLookupsPerHour: 60,
  maxAnalyses: 10,
  maxUploadBytes: 1024 * 1024,
  log: () => {},
};

async function start(options: Partial<AppOptions> = {}) {
  const app = createApp({
    wclHost: 'fresh.warcraftlogs.com',
    serverClient: fakeClient(),
    clientForKey: () => fakeClient(),
    simMode: 'browser',
    iterations: 100,
    rolesNeedOwnKey: true,
    visitorLookupsPerHour: 60,
    maxAnalyses: 10,
    maxUploadBytes: 1024 * 1024,
    log: () => {},
    ...options,
  });
  return listen(app);
}

async function listen(app: express.Express) {
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return async (path: string, init: RequestInit & { json?: unknown } = {}) => {
    const { json, ...rest } = init;
    const res = await fetch(base + path, {
      ...rest,
      ...(json !== undefined ? { method: rest.method ?? 'POST', body: JSON.stringify(json), headers: { 'Content-Type': 'application/json', ...rest.headers } } : {}),
    });
    return { status: res.status, headers: res.headers, body: (await res.json().catch(() => undefined)) as Record<string, unknown> };
  };
}

test('a report lists its boss fights and players', async () => {
  const get = await start();
  const r = await get(`/api/report/${REPORT}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.fights, [{ id: 1, name: 'Onyxia', kill: true, durationSec: 60 }]);
  assert.equal((r.body.players as { name: string }[])[0].name, 'Tester');
});

test('bad input is a 400, a Warcraft Logs failure a 502', async () => {
  const get = await start();
  assert.equal((await get('/api/report/not-a-code')).status, 400);
  assert.equal((await get(`/api/raid/${REPORT}/abc`)).status, 400);
  assert.equal((await get('/api/report/x', { headers: { 'X-WCL-Key': 'short' } })).status, 400);
  // A player who isn't in the report is the visitor's mistake (BadRequest from the analysis code), not the server's.
  assert.equal((await get(`/api/progress/${REPORT}/99`)).status, 400);
  const broken = await get('/api/report/BrokenBrokenBrok');
  assert.equal(broken.status, 502);
  assert.match(String(broken.body.error), /failed \(500\)/);
});

test('healer and tank views need the visitor’s own key on the hosted site', async () => {
  const get = await start();
  const locked = await get(`/api/guild/${REPORT}/healers`);
  assert.equal(locked.status, 403);
  assert.equal(locked.body.needsKey, true);
});

test('visitors on the server’s key are limited, with their own key they aren’t', async () => {
  const get = await start({ visitorLookupsPerHour: 2 });
  assert.equal((await get(`/api/report/${REPORT}`)).status, 200);
  assert.equal((await get(`/api/report/${REPORT}`)).status, 200);
  const third = await get(`/api/report/${REPORT}`);
  assert.equal(third.status, 400);
  assert.match(String(third.body.error), /a lot of logs/);
  assert.equal((await get(`/api/report/${REPORT}`, { headers: { 'X-WCL-Key': KEY } })).status, 200);
});

test('a request that weighs more than what is left of the hour is refused whole', () => {
  const limit = new HourlyLimit(5);
  assert.equal(limit.spend('a', 4), true);
  assert.equal(limit.spend('a', 2), false);
  assert.equal(limit.spend('a', 1), true);
  assert.equal(limit.spend('a', 1), false);
  assert.equal(limit.spend('b', 5), true);
});

test('tank uploads: checked, not stored twice, and refused when they would not fit', async () => {
  const post = await start({ maxUploadBytes: 4000 });
  const upload = (id: string, className = 'Warrior', pad = '') => ({
    analysis: { id, pad },
    simInput: { className, players: [{ report: REPORT, fight: 1, name: 'Tester', metrics: {}, durationSec: 60 }] },
  });
  const headers = { 'X-WCL-Key': KEY };
  const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
  assert.equal((await post('/api/tank/sims', { json: upload(id(1)) })).status, 403);
  assert.equal((await post('/api/tank/sims', { json: upload(id(1), 'Toaster'), headers })).status, 400);
  assert.equal((await post('/api/tank/sims', { json: upload(id(1), '__proto__'), headers })).status, 400);
  assert.equal((await post('/api/tank/sims', { json: { ...upload(id(1)), analysis: { id: 'x' } }, headers })).status, 400);
  assert.deepEqual((await post('/api/tank/sims', { json: upload(id(1)), headers })).body, { ok: true });
  assert.deepEqual((await post('/api/tank/sims', { json: upload(id(1)), headers })).body, { ok: true });
  // Too big for what's left: older idle uploads make room; one bigger than the whole cap can't be kept.
  assert.equal((await post('/api/tank/sims', { json: upload(id(2), 'Warrior', 'x'.repeat(5000)), headers })).status, 503);
  assert.equal((await post('/api/tank/sims', { json: upload(id(3), 'Warrior', 'x'.repeat(3000)), headers })).status, 200);
});

test('the analysis store drops the oldest idle analyses first, never one whose sims run', () => {
  const store = new AnalysisStore(2, 1000);
  const simulate = async () => ({}) as never;
  store.remember('a', simulate);
  store.remember('b', simulate);
  store.get('a')!.running = true;
  store.remember('c', simulate);
  assert.deepEqual(['a', 'b', 'c'].map((id) => store.has(id)), [true, false, true]);
  // Uploads count their size; one that doesn't fit next to running sims is refused.
  store.get('c')!.running = true;
  assert.equal(store.remember('d', simulate, 2000), false);
  assert.equal(store.has('d'), false);
});

test('a browser sim run: jobs out, results in, the result back', async () => {
  const store = new AnalysisStore(10, 1_000_000);
  store.remember('run', async (run) => {
    const [a, b] = await Promise.all([run({ n: 1 }), run({ n: 2 })]);
    return { total: a.avg + b.avg } as never;
  });
  const app = express();
  app.use(express.json());
  simRoutes(app, { store, simMode: 'browser', clientFor: () => fakeClient(), log: () => {} });
  const call = await listen(app);
  assert.equal((await call('/api/sim', { json: { analysisId: 'nope' } })).status, 404);
  assert.deepEqual((await call('/api/sim', { json: { analysisId: 'run' } })).body, { mode: 'browser' });
  const { jobs } = (await call('/api/sim/run/jobs?runner=one')).body as { jobs: { id: string; request: { n: number } }[] };
  assert.equal(jobs.length, 2);
  // The first browser gives up: its jobs go straight to the next one.
  await call('/api/sim/run/leave?runner=one', { method: 'POST' });
  const again = (await call('/api/sim/run/jobs?runner=two')).body as { jobs: { id: string; request: { n: number } }[] };
  assert.deepEqual(again.jobs.map((j) => j.id).sort(), jobs.map((j) => j.id).sort());
  const player = (avg: number) => ({ dps: { avg, stdev: 0 } });
  const results = again.jobs.map((j) => ({ id: j.id, player: player(j.request.n * 100) }));
  assert.deepEqual((await call('/api/sim/run/results', { json: { results } })).body, { ok: true });
  const done = (await call('/api/sim/run/jobs?runner=two')).body;
  assert.deepEqual(done.result, { total: 300 });
  assert.equal(store.get('run')!.running, false);
});

test('answers carry the security headers; unknown API paths and bad bodies get JSON errors', async () => {
  const call = await start();
  const config = await call('/api/config');
  assert.match(config.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  assert.equal(config.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(config.headers.get('x-frame-options'), 'DENY');
  assert.equal((await call('/api/nothing')).status, 404);
  const bad = await call('/api/analyze', { method: 'POST', body: '{nope', headers: { 'Content-Type': 'application/json' } });
  assert.equal(bad.status, 400);
  assert.match(String(bad.body.error), /valid JSON/);
  const big = await call('/api/analyze', { json: { pad: 'x'.repeat(1_100_000) } });
  assert.equal(big.status, 413);
});

test('the sim goes out with brotli to browsers that take it, when the build made a copy', async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-dist-'));
  fs.mkdirSync(path.join(dist, 'sim'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html>');
  fs.writeFileSync(path.join(dist, 'sim', 'wowsim.wasm.gz'), zlib.gzipSync('gz copy'));
  const get = async (port: number, encodings: string) =>
    new Promise<{ encoding?: string; body: string }>((resolve, reject) =>
      http
        .get({ host: '127.0.0.1', port, path: '/sim/wowsim.wasm.gz?v=1', headers: { 'Accept-Encoding': encodings } }, (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            const raw = Buffer.concat(chunks);
            const encoding = res.headers['content-encoding'];
            resolve({ encoding, body: String(encoding === 'br' ? zlib.brotliDecompressSync(raw) : zlib.gunzipSync(raw)) });
          });
        })
        .on('error', reject),
    );
  const portOf = async () => {
    const server = createApp({ ...appDefaults, dist }).listen(0, '127.0.0.1');
    servers.push(server);
    await new Promise((resolve) => server.once('listening', resolve));
    return (server.address() as AddressInfo).port;
  };
  // No brotli copy: gzip for everyone.
  let port = await portOf();
  assert.deepEqual(await get(port, 'gzip, deflate, br'), { encoding: 'gzip', body: 'gz copy' });
  fs.writeFileSync(path.join(dist, 'sim', 'wowsim.wasm.br'), zlib.brotliCompressSync('br copy'));
  port = await portOf();
  assert.deepEqual(await get(port, 'gzip, deflate, br'), { encoding: 'br', body: 'br copy' });
  assert.deepEqual(await get(port, 'gzip, deflate'), { encoding: 'gzip', body: 'gz copy' });
});

test('a built file from an older version is a 404, not the page', async () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-dist-'));
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<p>page</p>');
  fs.writeFileSync(path.join(dist, 'assets', 'page-abc.js'), 'export {}');
  try {
    const get = await start({ dist });
    const built = await get('/assets/page-abc.js');
    assert.equal(built.status, 200);
    assert.match(built.headers.get('cache-control')!, /max-age=31536000, immutable/);
    assert.equal((await get('/assets/page-old.js')).status, 404);
    assert.match((await get('/?r=x')).headers.get('content-type')!, /text\/html/);
  } finally {
    fs.rmSync(dist, { recursive: true, force: true });
  }
});

test('a local install only answers requests addressed to localhost', async () => {
  const app = createApp({ wclHost: 'x', simMode: 'browser', iterations: 1, rolesNeedOwnKey: false, visitorLookupsPerHour: 0, maxAnalyses: 1, maxUploadBytes: 0, log: () => {}, localOnly: true });
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  // fetch won't send another Host, as a page that points its own name at 127.0.0.1 (DNS rebinding) would.
  const status = (host: string) =>
    new Promise<number>((resolve, reject) => http.get({ host: '127.0.0.1', port, path: '/api/config', headers: { Host: host } }, (res) => resolve(res.statusCode!)).on('error', reject));
  assert.equal(await status(`evil.example:${port}`), 403);
  assert.equal(await status(`localhost:${port}`), 200);
  assert.equal(await status(`127.0.0.1:${port}`), 200);
});
