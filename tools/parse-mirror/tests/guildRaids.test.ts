// The guild's newest raids on the front page: one entry per raid, and the shipped logs when Warcraft Logs has no answer.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { guildRaids, newestRaids, type RaidLog } from '../server/analysis/guildRaids.ts';
import { shippedReports } from '../server/wcl/shippedLogs.ts';

const T = 1_797_000_000_000;
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const log = (report: string, start: number, kills: [encounterId: number, atMin: number][]): RaidLog => ({ report, title: report, start, kills: kills.map(([encounterId, at]) => ({ encounterId, start: at * MIN })) });

test('a raid two people logged is listed once, in the log with most kills', () => {
  const raids = newestRaids(
    [
      // Started logging 5 minutes later, and missed the first boss.
      log('second', T + 5 * MIN, [[3338, 25]]),
      log('first', T, [[251084, 5], [3337, 15], [3338, 30]]),
      // The same bosses a week later are another raid.
      log('later', T + 7 * DAY, [[3337, 15]]),
      // A dungeon run, and a log without kills.
      log('dungeon', T + 8 * DAY, [[10305, 5]]),
      log('empty', T + 9 * DAY, []),
    ],
    3,
  );
  assert.deepEqual(raids, [
    { report: 'later', title: 'later', startTime: T + 7 * DAY + 15 * MIN, zones: ['Hyjal Summit'], kills: 1 },
    { report: 'first', title: 'first', startTime: T + 5 * MIN, zones: ['Onyxia', 'Hyjal Summit'], kills: 3 },
  ]);
  assert.equal(newestRaids([log('a', T, [[3337, 1]]), log('b', T + DAY, [[3337, 1]])], 1)[0].report, 'b');
});

test('without an answer from Warcraft Logs the raids come from the shipped logs', async () => {
  const down = { guildReportsById: async () => Promise.reject(new Error('down')), reportKills: async () => undefined };
  const none = { guildReportsById: async () => [], reportKills: async () => undefined };
  for (const v2 of [down, none]) {
    const raids = await guildRaids(v2, 1, 3);
    assert.equal(raids.length, 3);
    assert.ok(raids.every((r) => shippedReports().includes(r.report) && r.kills > 0 && r.zones.length));
    assert.ok(raids[0].startTime > raids[1].startTime && raids[1].startTime > raids[2].startTime);
  }
});
