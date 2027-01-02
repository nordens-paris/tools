import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ProgressSummary } from '../shared/types.ts';
import { datedNights, raidNights } from '../web/src/raidNights.ts';

const HOUR = 3_600_000;
const T = 1_797_000_000_000;
const kill = (hours: number, percentile: number) => ({ report: 'r', fight: 1, startTime: T + hours * HOUR, percentile, dps: 1, durationSec: 1, spec: 'Fury' });
const boss = (encounterId: number, kills: ReturnType<typeof kill>[]): ProgressSummary['bosses'][number] => ({ encounterId, name: `${encounterId}`, kills });

test('bosses share their raid nights, each with the median of its parses', () => {
  const nights = raidNights([boss(1, [kill(0, 40), kill(168, 80)]), boss(2, [kill(2, 60), kill(169, 90)]), boss(3, [kill(3, 95)])]);
  assert.deepEqual(nights.map((n) => [n.startTime, n.kills.length, n.median]), [[T, 3, 60], [T + 168 * HOUR, 2, 85]]);
});

test('a raid past midnight is one night', () => {
  assert.equal(raidNights([boss(1, [kill(0, 40)]), boss(2, [kill(5, 60)])]).length, 1);
  assert.deepEqual(raidNights([]), []);
});

test('the latest night always has its date, the others as far as they fit', () => {
  assert.deepEqual(datedNights(4, 10), [0, 1, 2, 3]);
  assert.deepEqual(datedNights(10, 4), [0, 3, 6, 9]);
  assert.deepEqual(datedNights(9, 4), [2, 5, 8]);
  assert.deepEqual(datedNights(3, 0), [2]);
});
