// Boss debuffs over the time a player was on the boss (server/analysis/bossDebuffs.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { onBossBands, onBossTime } from '../server/analysis/bossDebuffs.ts';

const every = (from: number, to: number, step = 2) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

test('a long gap between hits on the boss is time away from it', () => {
  // On the boss 4-40 s, away for 30 s, back 70-96 s of 100: the run in and the last seconds count as on it.
  assert.deepEqual(onBossBands([...every(70, 96), ...every(4, 40)], 100), [[0, 40], [70, 100]]);
  // Gaps of up to 8 s are normal: a stun, a move.
  assert.deepEqual(onBossBands([...every(2, 40), ...every(48, 98)], 100), [[0, 100]]);
  // Hardly on the boss, or no hits at all: the whole kill.
  assert.deepEqual(onBossBands(every(50, 60), 100), [[0, 100]]);
  assert.deepEqual(onBossBands([], 100), [[0, 100]]);
});

test('a debuff counts over the time on the boss, stretched over the kill', () => {
  const onBoss: [number, number][] = [[0, 40], [70, 100]];
  // Fell off while the boss was out of reach: up all the time that matters.
  assert.deepEqual(onBossTime([[0, 40], [70, 100]], onBoss, 100).reduce((s, [a, b]) => s + b - a, 0).toFixed(6), '100.000000');
  // Up on 35 of the 70 s.
  const [band] = onBossTime([[40, 105]], onBoss, 100);
  assert.ok(Math.abs(band[0] - 400 / 7) < 1e-9 && Math.abs(band[1] - 100) < 1e-9);
  // Only up while the player was away.
  assert.deepEqual(onBossTime([[45, 65]], onBoss, 100), []);
  // On the boss all fight changes nothing.
  assert.deepEqual(onBossTime([[10, 60]], [[0, 100]], 100), [[10, 60]]);
});
