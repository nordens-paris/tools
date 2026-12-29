import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { afterEach, mock, test } from 'node:test';

import { gameNamedAuras, gameNames } from '../server/analysis/healer/data.ts';
import { iconByTalents } from '../server/analysis/raidAudit.ts';
import { detectConsumes, isRum } from '../server/data/consumes.ts';
import { enchantable } from '../server/data/db.ts';
import { WclClient, pruneCache } from '../server/wcl/client.ts';
import { WclOutage } from '../server/wcl/fetchCore.ts';
import { serverWclClient } from '../server/wcl/serverKeys.ts';
import type { WclEvent, WclFightsResponse } from '../server/wcl/types.ts';
import { csvText } from '../web/src/csv.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  mock.timers.reset();
});
const code = () => `t${Math.random().toString(36).slice(2).padEnd(15, '0')}`.slice(0, 16);
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

test('a fight list saved during the raid is fetched again the next day', async () => {
  const end = Date.now();
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return respond(200, { fights: [], friendlies: [], lang: 'en', start: end - 1000, end });
  }) as typeof fetch;
  const report = code();
  const client = new WclClient('k'.repeat(32), 'example.test');
  await client.fights(report);
  mock.timers.enable({ apis: ['Date'], now: end + 13 * 60 * 60 * 1000 });
  await client.fights(report);
  assert.equal(calls, 2);
});

test('a refused request says what Warcraft Logs said', async () => {
  globalThis.fetch = (async () => respond(403, { error: 'This report is private.' })) as typeof fetch;
  const client = new WclClient('j'.repeat(32), 'example.test');
  await assert.rejects(client.fights(code()), /This report is private/);
});

test('a long rate limit fails at once, with the wait', async () => {
  globalThis.fetch = (async () => new Response('', { status: 429, headers: { 'retry-after': '900' } })) as typeof fetch;
  const client = new WclClient('i'.repeat(32), 'example.test');
  await assert.rejects(client.fights(code()), /rate limiting report\/fights requests for another 15 min/);
});

test('the second key is asked only while the first is rate limited, and leaves points for rankings', async () => {
  const [first, second] = ['a', 'b'].map((c) => c.repeat(32));
  let asked: string[] = [];
  let left = 3000;
  let answer = (key: string) => (key === first ? new Response('', { status: 429, headers: { 'retry-after': '900' } }) : respond(200, { fights: [], friendlies: [], lang: 'en', start: 0, end: 1 }));
  globalThis.fetch = (async (url: string) => {
    const key = new URL(url).searchParams.get('api_key')!;
    asked.push(key === first ? 'first' : 'second');
    return answer(key);
  }) as typeof fetch;
  const make = (env: Record<string, string>) => serverWclClient('example.test', env, { configured: () => true, pointsLeft: async () => left })!;
  const both = make({ WCL_API_KEY: first, WCL_API_KEY_2: second });
  await both.fights(code());
  // The first is known to be blocked now, so it isn't asked again.
  await both.fights(code());
  assert.deepEqual(asked, ['first', 'second', 'second']);
  assert.equal(both.quota().requestsLastHour, 3);
  // Few points left on the account of the rankings, or both keys refused: the first key's wait is the answer.
  left = 500;
  await assert.rejects(both.fights(code()), /rate limiting report\/fights requests for another 15 min/);
  left = 3000;
  answer = () => respond(403, { error: 'Invalid key.' });
  await assert.rejects(both.fights(code()), /rate limiting report\/fights/);
  // A private report is refused by the first key, and that is the end of it.
  asked = [];
  const fresh = make({ WCL_API_KEY: 'c'.repeat(32), WCL_API_KEY_2: second });
  await assert.rejects(fresh.fights(code()), /Invalid key/);
  assert.equal(asked.length, 1);
  assert.equal(serverWclClient('example.test', {}), undefined);
});

test('pruneCache runs without a cache folder or with one under the limit', async () => {
  await pruneCache();
});

test('non-English logs get the English spell names back', () => {
  const fights = { lang: 'ko' } as WclFightsResponse;
  const events = [{ ability: { guid: 12328, name: '죽음의 소원' } }] as unknown as WclEvent[];
  const auras = { auras: [{ guid: 12328, name: '죽음의 소원' }] };
  assert.equal(gameNames(fights, events)[0].ability!.name, 'Death Wish');
  assert.equal(gameNamedAuras(fights, auras).auras[0].name, 'Death Wish');
  // Copies: the answers may be shared, so the originals keep their names.
  assert.equal(events[0].ability!.name, '죽음의 소원');
  assert.equal(auras.auras[0].name, '죽음의 소원');
  const english = [{ ability: { guid: 12328, name: 'Unchanged' } }] as unknown as WclEvent[];
  assert.equal(gameNames({ lang: 'en' } as WclFightsResponse, english)[0].ability!.name, 'Unchanged');
});

test('potions are found by their cast, as the WoWSims item', () => {
  const found = detectConsumes({ buffs: [], casts: [{ id: 17528, name: 'Mighty Rage' }, { id: 17531, name: 'Restore Mana' }] }).list;
  assert.deepEqual(found.map((c) => [c.category, c.name, c.simId]), [['Potion', 'Mighty Rage Potion', 13442], ['Potion', 'Major Mana Potion', 13444]]);
});

test("Forever's shared Well Fed auras are simmed as the strongest food behind them", () => {
  const found = detectConsumes({ buffs: [{ id: 1249520, name: 'Well Fed' }, { id: 999, name: 'Well Fed' }], casts: [] }).list;
  assert.deepEqual(
    found.map((c) => [c.name, c.simulated]),
    [['Well Fed, simmed as Lobster Stew', true], ['Well Fed (buff 999)', false]],
  );
});

test('a mage downranking Fireball is not using Magic Candle or Brimstone', () => {
  const found = detectConsumes({ buffs: [], casts: [{ id: 133, name: 'Fireball' }, { id: 143, name: 'Fireball' }, { id: 12419, name: 'Solid Dynamite' }] }).list;
  assert.deepEqual(found.map((c) => [c.category, c.name]), [['Engineering', 'Solid Dynamite']]);
});

test('a flask and an elixir are found by their buff IDs whatever the log calls them', () => {
  for (const name of ['Elixir of the Mongoose', 'Mungo']) {
    const found = detectConsumes({ buffs: [{ id: 17538, name }, { id: 17626, name: 'Flask' }], casts: [] }).list;
    assert.deepEqual(found.map((c) => [c.category, c.name, c.simId]), [['Elixir', 'Elixir of the Mongoose', 13452], ['Flask', 'Flask of the Titans', 13510]]);
  }
});

test('a rune is the conjured item the rotation uses, even when a healthstone came first', () => {
  const cast = (id: number) => ({ id, name: '' });
  assert.equal(detectConsumes({ buffs: [], casts: [cast(11732), cast(27869)] }).conjuredId, 20520);
  assert.equal(detectConsumes({ buffs: [], casts: [cast(27869), cast(11732)] }).conjuredId, 20520);
  assert.equal(detectConsumes({ buffs: [], casts: [cast(11732)] }).conjuredId, 9421);
});

test('a Scroll of Cat Familiar is found by its buff', () => {
  const [c] = detectConsumes({ buffs: [{ id: 1302303, name: 'Cat Familiar' }], casts: [] }).list;
  assert.deepEqual([c.category, c.simId, c.simulated], ['Scroll', 277493, true]);
});

test('both conjured items are kept', () => {
  const found = detectConsumes({ buffs: [], casts: [{ id: 16666, name: 'Demonic Rune' }, { id: 27869, name: 'Dark Rune' }] });
  assert.deepEqual(found.conjuredIds, [12662, 20520]);
});

test('a bare class icon takes its role from the talents', () => {
  const info = (points: number[]) => ({ talents: points.map((id) => ({ id })) }) as never;
  assert.equal(iconByTalents('Priest', info([40, 21, 0])), 'Priest-Discipline');
  assert.equal(iconByTalents('Paladin', info([0, 11, 50])), 'Paladin-Retribution');
  assert.equal(iconByTalents('Mage-Arcane', info([0, 0, 61])), 'Mage-Arcane');
  assert.equal(iconByTalents('Priest'), 'Priest');
});

test('only slots people enchant count', () => {
  assert.equal(enchantable('Head', 1), true);
  assert.equal(enchantable('Neck', 1), false);
});

test('CSV uses semicolons and decimal commas, and quotes what needs it', () => {
  assert.equal(csvText([['a;b', 1.25, undefined, 'x']]), '﻿"a;b";1,3;;x');
});

test('Dragonbreath Chili and rum go with the food, not in its place', () => {
  const found = detectConsumes({ buffs: [{ id: 1249520, name: 'Well Fed' }], casts: [], damage: ['Melee', 'Dragonbreath Chili'] }).list;
  assert.deepEqual(found.map((c) => [c.category, c.simId]).filter(([k]) => k === 'Chili' || k === 'Food').map(([k]) => k).sort(), ['Chili', 'Food']);
  assert.equal(found.find((c) => c.category === 'Chili')!.simId, 12217);
  assert.equal(isRum(21151), true, 'Rumsey Rum Black Label');
  assert.equal(isRum(12217), false);
});

test("one visitor's refused key doesn't fail another asking for the same log at the same time", async () => {
  const [bad, good] = ['x', 'y'].map((c) => new WclClient(c.repeat(32), 'example.test'));
  globalThis.fetch = (async (url: string) => {
    await new Promise((r) => setTimeout(r, 5));
    return url.includes('x'.repeat(32)) ? respond(401, { error: 'Invalid key' }) : respond(200, { fights: [], friendlies: [], lang: 'en', start: 0, end: 1 });
  }) as typeof fetch;
  const report = code();
  const [refused, read] = await Promise.allSettled([bad.fights(report), good.fights(report)]);
  assert.deepEqual([refused.status, read.status], ['rejected', 'fulfilled']);
});

test('a blocked address stops every key until the block is over', async () => {
  // In the past, so the block is over for the tests after this one.
  const now = Date.now() - 2 * 60 * 60_000;
  mock.timers.enable({ apis: ['Date'], now });
  let calls = 0;
  let blocked = true;
  globalThis.fetch = (async () => {
    calls++;
    return blocked ? new Response(JSON.stringify({ error: 'Too many requests from this IP address.' }), { status: 429, headers: { 'retry-after': '1800' } }) : respond(200, { fights: [], friendlies: [], lang: 'en', start: 0, end: 1 });
  }) as typeof fetch;
  const env = { WCL_API_KEY: 'd'.repeat(32), WCL_API_KEY_2: 'e'.repeat(32) };
  const server = serverWclClient('example.test', env, { configured: () => false, pointsLeft: async () => 3600 })!;
  await assert.rejects(server.fights(code()), (err: Error) => err instanceof WclOutage && /blocking this server's address.*another 30 min/.test(err.message));
  await assert.rejects(new WclClient('f'.repeat(32), 'example.test').fights(code()), /blocking this server/);
  assert.equal(calls, 1, 'neither the reserve nor another key is tried');
  blocked = false;
  mock.timers.setTime(now + 31 * 60_000);
  await server.fights(code());
  assert.equal(calls, 2);
});

test("the browser asks for a live log's fights again after five minutes, a finished one's never", async () => {
  const { BrowserWcl } = await import('../web/src/wclBrowser.ts');
  const now = Date.now();
  mock.timers.enable({ apis: ['Date'], now });
  let end = now;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return respond(200, { fights: [], friendlies: [], lang: 'en', start: 0, end });
  }) as typeof fetch;
  const wcl = new BrowserWcl('g'.repeat(32), 'example.test');
  const [live, done] = [code(), code()];
  await wcl.fights(live);
  await wcl.fights(live);
  assert.equal(calls, 1);
  mock.timers.setTime(now + 6 * 60_000);
  await wcl.fights(live);
  assert.equal(calls, 2);
  end = now - 24 * 60 * 60_000;
  await wcl.fights(done);
  mock.timers.setTime(now + 20 * 60_000);
  await wcl.fights(done);
  assert.equal(calls, 3);
});

test("an error text from Warcraft Logs reaches visitors without the key, and a cache that can't be written loses no answer", async (t) => {
  const key = 'h'.repeat(32);
  globalThis.fetch = (async (url: string) => new Response(`Bad request: ${url}`, { status: 400 })) as typeof fetch;
  await assert.rejects(new WclClient(key, 'example.test').fights(code()), (err: Error) => /failed \(400\)/.test(err.message) && !err.message.includes(key));
  t.mock.method(fs, 'writeFile', async () => Promise.reject(new Error('ENOSPC')));
  t.mock.method(console, 'warn', () => {});
  globalThis.fetch = (async () => respond(200, { title: 'Read', fights: [], friendlies: [], lang: 'en', start: 0, end: 1 })) as typeof fetch;
  assert.equal((await new WclClient(key, 'example.test').fights(code())).title, 'Read');
});
