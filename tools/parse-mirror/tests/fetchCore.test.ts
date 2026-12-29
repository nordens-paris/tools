// The request core both Warcraft Logs readers share (server/wcl/fetchCore.ts): how many requests run at once, what
// each kind of answer becomes, and the page cap.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Limiter, MAX_EVENT_PAGES, allPages, fetchJson, reportOfEndpoint, slimEvent, type FetchHooks } from '../server/wcl/fetchCore.ts';

const hooks: FetchHooks = {
  tooLong: (ms) => new Error(`too long ${ms}`),
  ipBlocked: (ms) => new Error(`blocked ${ms}`),
  refused: (said) => new Error(`refused ${said ?? ''}`),
  failed: (status, body) => new Error(`failed ${status} ${body}`),
};

function answering(...responses: (() => Response)[]) {
  let n = 0;
  globalThis.fetch = (async () => responses[Math.min(n++, responses.length - 1)]()) as typeof fetch;
  return () => n;
}

test('the limiter runs at most `max` at once, and the rest in turn', async () => {
  const limiter = new Limiter(2);
  let running = 0;
  let most = 0;
  await Promise.all(
    Array.from({ length: 6 }, () =>
      limiter.run(async () => {
        most = Math.max(most, ++running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
      }),
    ),
  );
  assert.equal(most, 2);
});

test('answers: JSON back, refusals and failures through the hooks', async () => {
  const limiter = new Limiter(1);
  answering(() => Response.json({ ok: 1 }));
  assert.deepEqual(await fetchJson('https://x', limiter, hooks), { ok: 1 });
  answering(() => Response.json({ error: 'Invalid key' }, { status: 401 }));
  await assert.rejects(fetchJson('https://x', limiter, hooks), /refused Invalid key/);
  answering(() => new Response('no such report', { status: 404 }));
  await assert.rejects(fetchJson('https://x', limiter, hooks), /failed 404 no such report/);
  // Rate limited for longer than is worth waiting: fails at once, saying how long.
  const calls = answering(() => new Response('', { status: 429, headers: { 'Retry-After': '3600' } }));
  await assert.rejects(fetchJson('https://x', limiter, hooks), /too long 3600000/);
  assert.equal(calls(), 1);
});

test('a blocked IP address fails at once, also where the browser hides the Retry-After', async () => {
  const calls = answering(() => Response.json({ status: 429, error: 'Too many requests from this IP address.' }, { status: 429 }));
  await assert.rejects(fetchJson('https://x', new Limiter(1), hooks), /blocked undefined/);
  assert.equal(calls(), 1);
  answering(() => Response.json({ status: 429, error: 'Too many requests from this IP address.' }, { status: 429, headers: { 'Retry-After': '1800' } }));
  await assert.rejects(fetchJson('https://x', new Limiter(1), hooks), /blocked 1800000/);
});

test('a short Retry-After is waited out, then the request is sent again', async () => {
  const calls = answering(
    () => new Response('', { status: 429, headers: { 'Retry-After': '0.01' } }),
    () => Response.json({ ok: 2 }),
  );
  let before = 0;
  assert.deepEqual(await fetchJson('https://x', new Limiter(1), { ...hooks, before: async () => void before++ }), { ok: 2 });
  assert.equal(calls(), 2);
  assert.equal(before, 2);
});

test('events stop at the page cap and say so', async () => {
  let pages = 0;
  let capped: [number, number] | undefined;
  const events = await allPages(
    async (from) => {
      pages++;
      return { events: [from], nextPageTimestamp: from + 1 };
    },
    0,
    1_000,
    (got, reached) => (capped = [got, reached]),
  );
  assert.equal(pages, MAX_EVENT_PAGES);
  assert.equal(events.length, MAX_EVENT_PAGES);
  assert.deepEqual(capped, [MAX_EVENT_PAGES, MAX_EVENT_PAGES]);
  // A last page that reaches the end isn't capped.
  capped = undefined;
  assert.deepEqual(await allPages(async () => ({ events: [1, 2] }), 0, 10, () => (capped = [0, 0])), [1, 2]);
  assert.equal(capped, undefined);
});

test('report codes and slim events', () => {
  assert.equal(reportOfEndpoint('report/events/casts/AbCdEfGh12345678'), 'AbCdEfGh12345678');
  assert.equal(reportOfEndpoint('report/tables/damage-done/AbCdEfGh12345678'), 'AbCdEfGh12345678');
  assert.equal(reportOfEndpoint('report/fights/AbCdEfGh12345678'), undefined);
  assert.deepEqual(slimEvent({ type: 'cast', timestamp: 1, extra: 2 }, ['type', 'timestamp']), { type: 'cast', timestamp: 1 });
  const info = { type: 'combatantinfo', gear: [], extra: 1 };
  assert.equal(slimEvent(info, ['type']), info);
});
