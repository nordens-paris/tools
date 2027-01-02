import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';

import { EMPTY_TTL_MS, WclV2, classSpecIds, classSpecNames, slugify } from '../server/wcl/v2.ts';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  mock.timers.reset();
  mock.restoreAll();
});

/** A host of its own per test, so the shared disk cache never answers for another test. */
const host = () => `v2${Math.random().toString(36).slice(2, 10)}.test`;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

interface Call {
  url: string;
  auth?: string;
  query?: string;
  variables?: Record<string, unknown>;
}

/** A fake Warcraft Logs: tokens from /oauth/token, GraphQL answers from `answer`. */
function fakeWcl(answer: (query: string, variables: Record<string, unknown>, call: Call) => Response, tokenLifetimeSec = 3600) {
  const calls: Call[] = [];
  let tokens = 0;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get('authorization') ?? undefined;
    if (url.endsWith('/oauth/token')) {
      calls.push({ url, auth });
      tokens++;
      return json(200, { token_type: 'Bearer', expires_in: tokenLifetimeSec, access_token: `tok${tokens}` });
    }
    const body = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
    const call = { url, auth, query: body.query, variables: body.variables };
    calls.push(call);
    return answer(body.query, body.variables, call);
  }) as typeof fetch;
  return { calls, tokenCalls: () => calls.filter((c) => c.url.endsWith('/oauth/token')).length };
}

const client = (h = host()) => new WclV2({ host: h, clientId: 'id', clientSecret: 'secret' });

const rankingRow = {
  name: 'Axe',
  class: 'Warrior',
  spec: 'Fury',
  amount: 1234.5,
  duration: 60_000,
  startTime: 1_700_000_100_000,
  report: { code: 'AbCdEfGh12345678', fightID: 7, startTime: 1_700_000_000_000 },
  server: { id: 1, name: 'Living Flame', region: 'EU' },
  guild: { id: 2, name: 'Nordens Paris', faction: 0 },
  bracketData: 62,
};

test('the token is fetched once, sent as a bearer token, and reused', async () => {
  const fake = fakeWcl(() => json(200, { data: { worldData: { encounter: { characterRankings: { page: 1, hasMorePages: false, count: 1, rankings: [rankingRow] } } } } }));
  const v2 = client();
  await v2.rankings(3069, 11, 2, 1);
  await v2.rankings(3069, 11, 2, 2);
  assert.equal(fake.tokenCalls(), 1);
  const tokenCall = fake.calls.find((c) => c.url.endsWith('/oauth/token'))!;
  assert.equal(tokenCall.auth, `Basic ${Buffer.from('id:secret').toString('base64')}`);
  assert.ok(fake.calls.filter((c) => c.query).every((c) => c.auth === 'Bearer tok1' && c.url.endsWith('/api/v2/client')));
});

test('a token near its expiry is fetched again', async () => {
  const fake = fakeWcl(() => json(200, { data: { worldData: { encounter: null } } }), 600);
  const v2 = client();
  await v2.rankings(1, 11, 2);
  mock.timers.enable({ apis: ['Date'], now: Date.now() + 9 * 60 * 1000 });
  await v2.rankings(2, 11, 2);
  assert.equal(fake.tokenCalls(), 2);
});

test('a 401 gets a new token and one retry', async () => {
  let first = true;
  const fake = fakeWcl((_q, _v, call) => {
    if (first) {
      first = false;
      return json(401, { error: 'expired' });
    }
    assert.equal(call.auth, 'Bearer tok2');
    return json(200, { data: { worldData: { encounter: { characterRankings: { page: 1, hasMorePages: false, count: 1, rankings: [rankingRow] } } } } });
  });
  const r = await client().rankings(3069, 11, 2);
  assert.equal(fake.tokenCalls(), 2);
  assert.equal(r.rankings.length, 1);
});

// An anonymous player's row, as Warcraft Logs sends it: no server, no guild, an anonymized report.
const { server: _server, guild: _guild, ...rowWithoutServer } = rankingRow;
const anonymousRow = { ...rowWithoutServer, name: 'Anonymous', class: 'Hunter', spec: 'Beast Mastery', report: { code: 'a:atXThVM1FAmLcYgZ', fightID: 30 }, hidden: true };

test('rankings come back in the v1 shape, asked for by class and spec name', async () => {
  const fake = fakeWcl(() =>
    json(200, {
      data: { worldData: { encounter: { characterRankings: { page: 1, hasMorePages: true, count: 2, rankings: [rankingRow, anonymousRow] } } } },
    }),
  );
  const r = await client().rankings(3069, 11, 2, 3, 'dps');
  const sent = fake.calls.find((c) => c.query)!;
  assert.match(sent.query!, /characterRankings\(className: \$className, specName: \$specName, metric: \$metric, page: \$page\)/);
  assert.deepEqual(sent.variables, { id: 3069, className: 'Warrior', specName: 'Fury', metric: 'dps', page: 3 });
  assert.equal(r.hasMorePages, true);
  assert.deepEqual(r.rankings[0], {
    name: 'Axe',
    class: 11,
    spec: 2,
    total: 1234.5,
    duration: 60_000,
    reportID: 'AbCdEfGh12345678',
    fightID: 7,
    serverName: 'Living Flame',
    regionName: 'EU',
    guildName: 'Nordens Paris',
    itemLevel: 62,
  });
  assert.equal(r.rankings[1].class, 3);
  assert.equal(r.rankings[1].spec, 1);
  assert.equal(r.rankings[1].guildName, undefined);
  assert.equal(r.rankings[1].serverName, undefined);
  assert.equal(r.rankings[1].hidden, true);
});

test('raid rankings keep what healer and tank peers read', async () => {
  const fake = fakeWcl(() =>
    json(200, {
      data: {
        worldData: {
          encounter: {
            fightRankings: {
              page: 1,
              hasMorePages: false,
              count: 1,
              rankings: [
                {
                  server: { id: 1, name: 'Living Flame', region: 'EU' },
                  duration: 90_000,
                  startTime: 1_700_000_500_000,
                  report: { code: 'ZyXwVuTs98765432', fightID: 12, startTime: 1_700_000_000_000 },
                  damageTaken: 400_000,
                  deaths: 1,
                  tanks: 2,
                  healers: 5,
                  melee: 8,
                  ranged: 10,
                  guild: { id: 3, name: 'Clean Kills', faction: 1 },
                  bracketData: 60,
                  size: 25,
                },
              ],
            },
          },
        },
      },
    }),
  );
  const r = await client().raidRankings(3070, 'execution', 2);
  assert.deepEqual(fake.calls.find((c) => c.query)!.variables, { id: 3070, metric: 'execution', page: 2 });
  assert.deepEqual(r.rankings[0], {
    reportID: 'ZyXwVuTs98765432',
    fightID: 12,
    startTime: 1_700_000_500_000,
    reportStart: 1_700_000_000_000,
    duration: 90_000,
    damageTaken: 400_000,
    deaths: 1,
    tanks: 2,
    healers: 5,
    melee: 8,
    ranged: 10,
    size: 25,
    guildName: 'Clean Kills',
    serverName: 'Living Flame',
    regionName: 'EU',
  });
});

test('rankings that are not open yet are asked again after 15 minutes, real ones after hours', async () => {
  let open = false;
  const fake = fakeWcl(() =>
    json(200, {
      data: {
        worldData: {
          encounter: { characterRankings: open ? { page: 1, hasMorePages: false, count: 1, rankings: [rankingRow] } : { error: 'Invalid raid zone specified.' } },
        },
      },
    }),
  );
  const v2 = client();
  const gql = () => fake.calls.filter((c) => c.query).length;
  assert.deepEqual(await v2.rankings(3069, 11, 2), { count: 0, hasMorePages: false, rankings: [] });
  await v2.rankings(3069, 11, 2);
  assert.equal(gql(), 1, 'cached within 15 minutes');
  open = true;
  const start = Date.now();
  mock.timers.enable({ apis: ['Date'], now: start + EMPTY_TTL_MS + 60_000 });
  assert.equal((await v2.rankings(3069, 11, 2)).rankings.length, 1);
  assert.equal(gql(), 2);
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: start + 2 * EMPTY_TTL_MS + 120_000 });
  await v2.rankings(3069, 11, 2);
  assert.equal(gql(), 2, 'real rankings stay cached');
});

test('an unknown encounter reads as no rankings', async () => {
  fakeWcl(() => json(200, { data: { worldData: { encounter: null } } }));
  assert.deepEqual(await client().raidRankings(1, 'speed'), { count: 0, hasMorePages: false, rankings: [] });
});

test('GraphQL errors fail the lookup with their message', async () => {
  fakeWcl(() => json(200, { errors: [{ message: 'Unknown argument "foo"' }] }));
  await assert.rejects(client().rankings(9, 11, 2), /Warcraft Logs v2: Unknown argument "foo"/);
});

test('parses: server name to slug from the region list, the character by ID, every kill in the v1 shape', async () => {
  const fake = fakeWcl((query, variables) => {
    if (query.includes('regions {')) return json(200, { data: { worldData: { regions: [{ id: 6, slug: 'US' }, { id: 7, slug: 'EU' }] } } });
    if (query.includes('servers(')) {
      assert.equal(variables.id, 7);
      return json(200, { data: { worldData: { region: { servers: { has_more_pages: false, data: [{ name: 'Хроми', slug: 'chromie' }] } } } } });
    }
    if (query.includes('character(name:')) return json(200, { data: { characterData: { character: { id: 42 } } } });
    if (query.includes('zoneRankings')) {
      return json(200, {
        data: {
          characterData: {
            character: {
              zoneRankings: {
                zone: 3002,
                rankings: [
                  { encounter: { id: 3101, name: 'Rage Winterchill' }, totalKills: 2 },
                  { encounter: { id: 3102, name: 'Anetheron' }, totalKills: 0 },
                ],
              },
            },
          },
        },
      });
    }
    assert.match(query, /e0: encounterRankings\(encounterID: 3101, metric: \$metric\)/);
    assert.doesNotMatch(query, /3102/);
    const rank = (pct: number, code: string) => ({
      rankPercent: pct,
      rankTotalParses: 200,
      // A week on there are more parses; the locked-in percentile stays.
      todayPercent: pct - 0.5,
      todayTotalParses: 800,
      report: { code, startTime: 1_700_000_000_000, fightID: 4 },
      duration: 120_000,
      startTime: 1_700_000_600_000,
      amount: 900,
      bracketData: 63,
      spec: 'Fury',
    });
    return json(200, { data: { characterData: { character: { e0: { ranks: [rank(99.5, 'AAAAAAAAAAAAAAAA'), rank(50, 'BBBBBBBBBBBBBBBB')] } } } } });
  });
  const parses = await client().parses('Axe', 'Хроми', 'EU', 3002, 'dps');
  const nameCall = fake.calls.find((c) => c.query?.includes('character(name:'))!;
  assert.deepEqual(nameCall.variables, { name: 'Axe', serverSlug: 'chromie', serverRegion: 'EU' });
  const zoneCall = fake.calls.find((c) => c.query?.includes('zoneRankings'))!;
  assert.deepEqual(zoneCall.variables, { id: 42, metric: 'dps', zone: 3002 });
  assert.equal(fake.calls.find((c) => c.query?.includes('encounterRankings'))!.variables!.id, 42);
  assert.equal(parses.length, 2);
  assert.deepEqual(parses[0], {
    encounterID: 3101,
    encounterName: 'Rage Winterchill',
    spec: 'Fury',
    reportID: 'AAAAAAAAAAAAAAAA',
    fightID: 4,
    characterName: 'Axe',
    server: 'Хроми',
    percentile: 99.5,
    total: 900,
    duration: 120_000,
    startTime: 1_700_000_600_000,
    ilvlKeyOrPatch: 63,
    outOf: 200,
    rank: 2,
    today: { percentile: 99, outOf: 800, rank: 9 },
  });
  assert.equal(parses[1].rank, 101);
});

test('parses of an unknown character are empty, and the slug is guessed when the list lacks the server', async () => {
  const fake = fakeWcl((query) => {
    if (query.includes('regions {')) return json(200, { data: { worldData: { regions: [{ id: 6, slug: 'US' }] } } });
    if (query.includes('servers(')) return json(200, { data: { worldData: { region: { servers: { has_more_pages: false, data: [] } } } } });
    return json(200, { data: { characterData: { character: null } } });
  });
  assert.deepEqual(await client().parses('Nobody', "Ra-den's Rest", 'US'), []);
  const nameCall = fake.calls.find((c) => c.query?.includes('character(name:'))!;
  assert.equal(nameCall.variables!.serverSlug, 'radens-rest');
  assert.equal(fake.calls.filter((c) => c.query?.includes('zoneRankings')).length, 0);
});

test('parses: WoW Forever characters are found by ID from a report they were ranked in', async () => {
  const fake = fakeWcl((query, variables) => {
    if (query.includes('regions {')) return json(200, { data: { worldData: { regions: [{ id: 6, slug: 'US' }] } } });
    if (query.includes('servers(')) return json(200, { data: { worldData: { region: { servers: { has_more_pages: false, data: [] } } } } });
    if (query.includes('rankedCharacters')) {
      assert.equal(variables.code, 'w3RL1CVh2nczjkXg');
      const char = (id: number, name: string, region: string) => ({ id, name, server: { slug: 'pvp', region: { slug: region } } });
      return json(200, { data: { reportData: { report: { rankedCharacters: [char(7, 'Jace Wayne', 'EU'), char(113799911, 'Jace Wayne', 'US')] } } } });
    }
    if (query.includes('character(name:')) return json(200, { data: { characterData: { character: null } } });
    if (query.includes('zoneRankings')) {
      assert.equal(variables.id, 113799911);
      return json(200, { data: { characterData: { character: { zoneRankings: { zone: 3002, rankings: [] } } } } });
    }
    throw new Error(`unexpected query ${query}`);
  });
  assert.deepEqual(await client().parses('Jace Wayne', 'PvP', 'US', undefined, 'dps', 'w3RL1CVh2nczjkXg'), []);
  assert.equal(fake.calls.filter((c) => c.query?.includes('character(name:')).length, 0, 'found in the report: no name lookup');
  assert.equal(fake.calls.filter((c) => c.query?.includes('zoneRankings')).length, 1);
});

test('parses: a report whose characters are all from one region is not searched by name in another', async () => {
  const fake = fakeWcl((query) => {
    if (query.includes('regions {')) return json(200, { data: { worldData: { regions: [{ id: 6, slug: 'EU' }] } } });
    if (query.includes('servers(')) return json(200, { data: { worldData: { region: { servers: { has_more_pages: false, data: [] } } } } });
    if (query.includes('rankedCharacters')) {
      return json(200, { data: { reportData: { report: { rankedCharacters: [{ id: 9, name: 'Someone Else', server: { slug: 'pvp', region: { slug: 'US' } } }] } } } });
    }
    if (query.includes('character(name:')) return json(200, { data: { characterData: { character: null } } });
    throw new Error(`unexpected query ${query}`);
  });
  const lookups = () => fake.calls.filter((c) => c.query?.includes('character(name:')).length;
  assert.deepEqual(await client().parses('Region Test', 'PvP', 'EU', undefined, 'dps', 'RegionTestReport'), []);
  assert.equal(lookups(), 0);
  assert.deepEqual(await client().parses('Region Test', 'PvP', 'US', undefined, 'dps', 'RegionTestReport'), []);
  assert.equal(lookups(), 1);
});

test('report percentiles: every role in one query, and asked again soon while some are missing', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const row = (name: string, rankPercent: number | string, totalParses: number) => ({ name, server: { id: 1, name: 'PvP', region: 'EU' }, rankPercent, totalParses });
  let late: ReturnType<typeof row> = row('Late', '-', 0);
  const fake = fakeWcl(() =>
    json(200, { data: { reportData: { report: { rankings: { data: [{ fightID: 4, roles: { tanks: { characters: [row('Tank', 91, 500)] }, healers: { characters: [] }, dps: { characters: [row('Zero', 0, 500), late] } } }] } } } } }),
  );
  const v2 = client();
  const queries = () => fake.calls.filter((c) => c.query).length;
  const tank = { fight: 4, name: 'Tank', server: 'PvP', percentile: 91 };
  const zero = { fight: 4, name: 'Zero', server: 'PvP', percentile: 0 };
  assert.deepEqual(await v2.reportPercentiles('PercentileReport', [4]), [tank, zero, { fight: 4, name: 'Late', server: 'PvP' }]);
  // As in the characters' own parses, so every page shows the same number.
  assert.match(fake.calls.find((c) => c.query)!.query!, /playerMetric: dps, compare: Rankings, timeframe: Historical/);
  await v2.reportPercentiles('PercentileReport', [4]);
  assert.equal(queries(), 1);
  late = row('Late', 50, 500);
  mock.timers.tick(EMPTY_TTL_MS + 1000);
  assert.equal((await v2.reportPercentiles('PercentileReport', [4]))[2].percentile, 50);
  assert.equal(queries(), 2);
  // All there: kept for hours, unless a kill was added since.
  mock.timers.tick(EMPTY_TTL_MS + 1000);
  await v2.reportPercentiles('PercentileReport', [4]);
  assert.equal(queries(), 2);
  await v2.reportPercentiles('PercentileReport', [4, 9]);
  assert.equal(queries(), 3);
});

test('guild reports come back in the v1 reports/guild shape', async () => {
  const fake = fakeWcl(() =>
    json(200, {
      data: {
        reportData: {
          reports: { data: [{ code: 'CCCCCCCCCCCCCCCC', title: 'Hyjal', startTime: 1, endTime: 2, zone: { id: 3002 }, owner: { name: 'Logger' } }] },
        },
      },
    }),
  );
  const reports = await client().guildReports('Nordens Paris', 'living-flame', 'EU', 3002);
  assert.deepEqual(fake.calls.find((c) => c.query)!.variables, { guildName: 'Nordens Paris', serverSlug: 'living-flame', region: 'EU', zone: 3002 });
  assert.deepEqual(reports, [{ id: 'CCCCCCCCCCCCCCCC', title: 'Hyjal', owner: 'Logger', start: 1, end: 2, zone: 3002 }]);
});

test('without credentials everything is empty, nothing is fetched, and it warns once', async () => {
  let fetched = 0;
  globalThis.fetch = (async () => {
    fetched++;
    return json(500, {});
  }) as typeof fetch;
  const warn = mock.method(console, 'warn', () => {});
  const v2 = new WclV2({ host: host(), clientId: '', clientSecret: '' });
  assert.equal(v2.configured(), false);
  assert.deepEqual(await v2.rankings(3069, 11, 2), { count: 0, hasMorePages: false, rankings: [] });
  assert.deepEqual(await v2.raidRankings(3069, 'speed'), { count: 0, hasMorePages: false, rankings: [] });
  assert.deepEqual(await v2.parses('Axe', 'Living Flame', 'EU'), []);
  assert.deepEqual(await v2.guildReports('G', 'living-flame', 'EU'), []);
  assert.equal(fetched, 0);
  assert.equal(warn.mock.callCount(), 1);
});

test('class and spec IDs and names translate both ways', () => {
  assert.deepEqual(classSpecNames(11, 2), { className: 'Warrior', specName: 'Fury' });
  assert.deepEqual(classSpecNames(3, 1), { className: 'Hunter', specName: 'BeastMastery' });
  assert.equal(classSpecNames(1, 1), undefined);
  assert.deepEqual(classSpecIds('Hunter', 'Beast Mastery'), { classId: 3, specId: 1 });
  assert.deepEqual(classSpecIds('Druid', 'Restoration'), { classId: 2, specId: 4 });
  assert.equal(slugify('Living Flame'), 'living-flame');
  assert.equal(slugify('Arugal (AU)'), 'arugal-au');
  assert.equal(slugify('Ra-den'), 'raden');
});

test('too many logins is said as that, and a short wait is waited out', async () => {
  const logins = (answers: Response[]) => {
    let n = 0;
    globalThis.fetch = (async () => answers[Math.min(n++, answers.length - 1)]) as typeof fetch;
    return () => n;
  };
  const make = () => new WclV2({ host: host(), clientId: 'id', clientSecret: 'secret', loginRetryMs: 1 });
  const token = (w: WclV2) => (w as unknown as { accessToken(): Promise<string> }).accessToken();
  const limited = (after?: string) => new Response('', { status: 429, headers: after ? { 'retry-after': after } : {} });
  const long = logins([limited('1377')]);
  await assert.rejects(token(make()), /rate limiting logins for another 23 min \(too many requests, not wrong credentials\)/);
  assert.equal(long(), 1);
  const short = logins([limited(), json(200, { token_type: 'Bearer', expires_in: 3600, access_token: 'tok' })]);
  assert.equal(await token(make()), 'tok');
  assert.equal(short(), 2);
  logins([limited()]);
  await assert.rejects(token(make()), /rate limiting logins \(too many/);
  logins([json(401, {})]);
  await assert.rejects(token(make()), /refused the v2 client credentials \(401\)/);
  logins([json(503, {})]);
  await assert.rejects(token(make()), /v2 login failed \(503\)/);
});

test('parses: not found through one log says nothing about another, and a log read mid-raid is read again', async () => {
  const start = Date.now();
  const kill = { rankPercent: 80, rankTotalParses: 50, report: { code: 'x', fightID: 1, startTime: 0 }, duration: 1, startTime: 1, amount: 1, spec: 'Fury' };
  let lateIsRanked = false;
  const fake = fakeWcl((query, variables) => {
    if (query.includes('regions {')) return json(200, { data: { worldData: { regions: [{ id: 6, slug: 'EU' }] } } });
    if (query.includes('servers(')) return json(200, { data: { worldData: { region: { servers: { has_more_pages: false, data: [] } } } } });
    if (query.includes('rankedCharacters')) {
      const char = (id: number, name: string) => ({ id, name, server: { slug: 'pvp', region: { slug: 'EU' } } });
      const has = variables.code === 'GoodGoodGoodGood' || lateIsRanked;
      return json(200, { data: { reportData: { report: { rankedCharacters: [char(1, 'Early Bird'), ...(has ? [char(2, 'Late Comer')] : [])] } } } });
    }
    if (query.includes('character(name:')) return json(200, { data: { characterData: { character: null } } });
    if (query.includes('zoneRankings')) return json(200, { data: { characterData: { character: { zoneRankings: { rankings: [{ encounter: { id: 5, name: 'Boss' }, totalKills: 1 }] } } } } });
    return json(200, { data: { characterData: { character: { e0: { ranks: [kill] } } } } });
  });
  const lists = () => fake.calls.filter((c) => c.query?.includes('rankedCharacters')).length;
  const h = host();
  const parses = (report: string) => client(h).parses('Late Comer', 'PvP', 'EU', 1, 'dps', report);
  assert.equal((await parses('LiveLiveLiveLive')).length, 0);
  assert.equal((await parses('LiveLiveLiveLive')).length, 0);
  assert.equal(lists(), 1, 'not found is remembered for the log');
  assert.equal((await parses('GoodGoodGoodGood')).length, 1);
  // Another zone, so not from the answer above: the live log's list is read again once it is 15 minutes old.
  lateIsRanked = true;
  mock.timers.enable({ apis: ['Date'], now: start + EMPTY_TTL_MS + 60_000 });
  assert.equal((await client(h).parses('Late Comer', 'PvP', 'EU', 2, 'dps', 'LiveLiveLiveLive')).length, 1);
});

test('a login that fails on the network is tried again', async () => {
  let logins = 0;
  const answer = fakeWcl(() => json(200, { data: { ok: 1 } }));
  const fake = globalThis.fetch;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/oauth/token') && ++logins < 3) throw new TypeError('fetch failed');
    return fake(url, init);
  }) as typeof fetch;
  const v2 = new WclV2({ host: host(), clientId: 'id', clientSecret: 'secret', loginRetryMs: 1 });
  assert.deepEqual(await v2.query('{ ok }'), { ok: 1 });
  assert.deepEqual([logins, answer.tokenCalls()], [3, 1]);
});
