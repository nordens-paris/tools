// The front page's search by name: matching, a character's raids from overlapping logs, and the v2 lookups behind it.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { characterRaids } from '../server/analysis/characterRaids.ts';
import { raidOf } from '../server/game.ts';
import { raidZoneOf } from '../server/raids.ts';
import type { WclParse } from '../server/wcl/types.ts';
import { WclV2, type CharacterReports, type ReportKills } from '../server/wcl/v2.ts';
import { characterInLink, matchNames, nameInLink } from '../web/src/characters.ts';

const GUILD = 7;
const T = 1_797_000_000_000;
const MIN = 60_000;
const kill = (id: number, encounterId: number, atMin: number, players = [1]) => ({ id, encounterId, name: `Boss ${encounterId}`, start: atMin * MIN, end: (atMin + 3) * MIN, players });
const me = { id: 1, name: 'Dark Fade', server: 'PvP', icon: 'Warrior-Fury' };
const log = (over: Partial<ReportKills>): ReportKills => ({ title: 'Raid', start: T, end: T + 200 * MIN, readAt: T, kills: [], players: [me], ...over });

const parse = (encounterID: number, atMin: number, percentile: number, over: Partial<WclParse> = {}) => ({ encounterID, startTime: T + atMin * MIN, percentile, outOf: 100, spec: 'Fury', ...over }) as WclParse;
const fake = (logs: Record<string, ReportKills | Error>, over: Partial<CharacterReports> = {}, parses: (metric?: string) => WclParse[] = () => []) => ({
  parses: async (_name: string, _server: string, _region: string, _zone?: number, metric?: string) => parses(metric),
  characterReports: async () => ({ name: 'Dark Fade', className: 'Warrior', server: 'PvP', hidden: false, reports: Object.keys(logs), ...over }),
  reportKills: async (code: string) => {
    const l = logs[code];
    if (l instanceof Error) throw l;
    return l;
  },
});

test('a kill in several logs is listed once, in the guild’s own', async () => {
  const r = await characterRaids(
    fake({
      // A raider's own log, started 10 minutes earlier, with a boss the guild's log misses.
      personal: log({ start: T - 10 * MIN, kills: [kill(1, 251084, 5), kill(2, 3337, 20), kill(3, 3338, 40)] }),
      guild: log({ guildId: GUILD, kills: [kill(4, 3337, 10), kill(5, 3338, 30)] }),
    }),
    1,
    GUILD,
  );
  assert.deepEqual(r.raids.map((x) => [x.report, x.zones, x.kills.map((k) => k.fight)]), [
    ['guild', ['Hyjal Summit'], [4, 5]],
    ['personal', ['Onyxia'], [1]],
  ]);
});

test('a boss the v2 API names after an NPC goes by its name in the logs', async () => {
  const named = { ...kill(1, 3342, 10), name: 'Elder Minderel' };
  const r = await characterRaids(fake({ a: log({ kills: [named, { ...kill(2, 3337, 30), name: 'Bandalar, Summit Guardian' }] }) }), 1, GUILD);
  assert.deepEqual(r.raids[0].kills.map((k) => k.name), ["The Restoration of Ala'ro", 'Bandalar, Summit Guardian']);
});

test('the same boss another week is its own kill; dungeon runs and others’ kills are left out', async () => {
  const other = { id: 2, name: 'Dark Fade', server: 'Normal', icon: 'Mage' };
  const r = await characterRaids(
    fake({
      now: log({ start: T + 7 * 24 * 60 * MIN, players: [other, { ...me, id: 9 }], kills: [kill(1, 3337, 10, [2, 9]), kill(2, 3338, 30, [2]), kill(3, 10305, 50, [9])] }),
      before: log({ kills: [kill(1, 3337, 10)] }),
    }),
    1,
    GUILD,
  );
  assert.deepEqual(r.raids.map((x) => [x.report, x.source, x.kills.map((k) => k.fight)]), [
    ['now', 9, [1]],
    ['before', 1, [1]],
  ]);
});

test('one unreadable log is counted, all of them is an error, and a hidden character stays hidden', async () => {
  const down = new Error('rate limited');
  const r = await characterRaids(fake({ a: down, b: log({ kills: [kill(1, 3337, 10)] }) }), 1, GUILD);
  assert.equal(r.failed, 1);
  assert.equal(r.raids.length, 1);
  await assert.rejects(characterRaids(fake({ a: down }), 1, GUILD), /rate limited/);
  await assert.rejects(characterRaids(fake({}, { hidden: true }), 1, GUILD), /hidden/);
});

test('each kill gets its own parse, a fresh one waits, and the list works without any', async () => {
  const logs = { a: log({ kills: [kill(1, 3337, 10), kill(2, 3338, 30), kill(3, 3339, 50), kill(4, 3340, 70)] }) };
  // Ranked in someone else's log of the same raid, pulled a few seconds apart; another week's kill isn't this one.
  const ranked = () => [parse(3337, 10.05, 71.5), parse(3337, 10 + 7 * 24 * 60, 99), parse(3338, 30, 0, { outOf: 0 }), parse(3339, 50, 88, { spec: 'Restoration' }), parse(3340, 70, 77, { spec: 'Protection' })];
  const r = await characterRaids(fake(logs, {}, ranked), 1, GUILD);
  assert.deepEqual(r.raids[0].kills.map((k) => k.percentile), [71.5, undefined, undefined, undefined]);
  const down = await characterRaids(fake(logs, {}, () => { throw new Error('rate limited'); }), 1, GUILD);
  assert.equal(down.raids[0].kills.length, 4);
});

test('a healer’s kills get their healing parses', async () => {
  const logs = { a: log({ players: [{ ...me, icon: 'Druid-Restoration' }], kills: [kill(1, 3337, 10)] }) };
  const r = await characterRaids(fake(logs, {}, (metric) => (metric === 'hps' ? [parse(3337, 10, 64, { spec: 'Restoration' })] : [parse(3337, 10, 3)])), 1, GUILD);
  assert.equal(r.raids[0].kills[0].percentile, 64);
});

test('raids are known by encounter', () => {
  assert.deepEqual([raidZoneOf(3491), raidZoneOf(3337), raidZoneOf(10305)], [3003, 3002, undefined]);
  assert.equal(raidOf(3491), 'Barrow Deeps');
  assert.equal(raidOf(251084), 'Onyxia');
  assert.equal(raidOf(10305), undefined);
});

test('names match from the start, the last name or anywhere, without accents', () => {
  const list = ['Smed Forever', 'Dark Fade', 'Fade Away', 'Bjørn Dårk', 'Endark'].map((name, id) => ({ id, name, className: 'Mage' }));
  const names = (q: string) => matchNames(list, q).map((c) => c.name);
  assert.deepEqual(names('fade'), ['Fade Away', 'Dark Fade']);
  assert.deepEqual(names('DARK'), ['Dark Fade', 'Bjørn Dårk', 'Endark']);
  assert.deepEqual(names('bjorn'), ['Bjørn Dårk']);
  assert.deepEqual(names('nobody'), []);
});

test('a link to a character page gives the ID', () => {
  assert.equal(characterInLink('https://forever.warcraftlogs.com/character/id/113678157?zone=3002'), 113678157);
  assert.equal(characterInLink('https://forever.warcraftlogs.com/reports/AbCdEfGh12345678'), undefined);
});

test('a link from Warcraft Logs’ own search gives the name', () => {
  assert.equal(nameInLink('https://forever.warcraftlogs.com/character/eu/roleplay-pvp/dark%20fade?zone=3002'), 'dark fade');
  assert.equal(nameInLink('https://forever.warcraftlogs.com/character/id/113678157'), undefined);
  assert.equal(nameInLink('https://forever.warcraftlogs.com/character/eu/pvp/%E0%A4%A'), undefined);
});

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
/** A v2 client whose GraphQL answers come from `answer`; a host of its own, so the disk cache never answers for another test. */
function v2With(answer: (variables: Record<string, unknown>) => unknown) {
  const asked: Record<string, unknown>[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (url.endsWith('/oauth/token')) return Response.json({ access_token: 't', expires_in: 3600 });
    const { variables } = JSON.parse(String(init.body)) as { variables: Record<string, unknown> };
    asked.push(variables);
    return Response.json({ data: answer(variables) });
  }) as typeof fetch;
  return { v2: new WclV2({ host: `c${Math.random().toString(36).slice(2)}.test`, clientId: 'id', clientSecret: 's' }), asked };
}

test('the guild’s characters: every page, without hidden ones, then from the cache', async () => {
  const { v2, asked } = v2With((v) => ({
    characterData: {
      characters: {
        has_more_pages: v.page === 1,
        data: v.page === 1 ? [{ id: 1, name: 'Axe', classID: 11, hidden: false }, { id: 2, name: 'Shy', classID: 4, hidden: true }] : [{ id: 3, name: 'Bow', classID: 3, hidden: false }],
      },
    },
  }));
  const want = [{ id: 1, name: 'Axe', className: 'Warrior' }, { id: 3, name: 'Bow', className: 'Hunter' }];
  assert.deepEqual(await v2.guildCharacters(GUILD), want);
  assert.deepEqual(await v2.guildCharacters(GUILD), want);
  assert.equal(asked.length, 2);
});

test('every guild on the servers, page by page, without deleted ones', async () => {
  const { v2, asked } = v2With((v) => ({
    guildData: { guilds: { last_page: v.id === 1 ? 2 : 1, data: [{ id: Number(v.id) * 10 + Number(v.page), name: v.page === 2 ? 'Second' : 'First' }, { id: 99, name: 'DELETED' }] } },
  }));
  const want = [
    { id: 11, name: 'First', server: 'PvP' },
    { id: 12, name: 'Second', server: 'PvP' },
    { id: 21, name: 'First', server: 'Normal' },
  ];
  assert.deepEqual(await v2.guildsOn({ 1: 'PvP', 2: 'Normal' }), want);
  assert.deepEqual(await v2.guildsOn({ 1: 'PvP', 2: 'Normal' }), want);
  assert.equal(asked.length, 3);
});

test('a finished log’s kills are read once', async () => {
  const { v2, asked } = v2With(() => ({
    reportData: {
      report: {
        title: 'Hyjal',
        startTime: 1000,
        endTime: 2000,
        guild: { id: GUILD },
        fights: [{ id: 4, encounterID: 3337, name: 'Bandalar', startTime: 5, endTime: 10, friendlyPlayers: [1] }],
        masterData: { actors: [{ id: 1, name: 'Axe', server: 'PvP', icon: 'Warrior-Fury' }, { id: 2, name: 'Bystander', server: 'PvP', icon: 'Unknown' }] },
      },
    },
  }));
  const first = await v2.reportKills('AbCdEfGh12345678');
  assert.deepEqual(first?.players.map((p) => p.name), ['Axe']);
  assert.equal(first?.guildId, GUILD);
  await v2.reportKills('AbCdEfGh12345678');
  assert.equal(asked.length, 1);
});
