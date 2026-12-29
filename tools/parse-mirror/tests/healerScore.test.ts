import assert from 'node:assert/strict';
import { test } from 'node:test';

import { contextOf, healerScore, healingKept, healingShares, healingSplit, heldBack, scoreInputs, scoreReady, splitChecksOn, type HealerScoreInputs, type HealerScoreRef } from '../shared/healerScore.ts';
import shipped from '../shared/healerScoreRef.json' with { type: 'json' };
import type { HealerMetrics } from '../shared/types.ts';

const zero = [0, 0, 0, 0, 0];
const percentiles = Array.from({ length: 51 }, (_, i) => i * 2);
// A made-up pool: values read straight as percentiles, HPS 0-2000 as 0-100.
const ref: HealerScoreRef = {
  version: 'test',
  pool: 'test',
  specs: {
    'Holy Priest': {
      healers: 10,
      kills: 10,
      share: 1,
      metrics: {
        hpm: { beta: zero, q: percentiles },
        ownOverheal: { beta: zero, q: percentiles },
        idle: { beta: zero, q: percentiles },
        reaction: { beta: zero, q: percentiles },
        hps: { beta: zero, q: percentiles.map((v) => v * 20) },
      },
    },
  },
  bosses: {},
};

const healer = (name: string, hps: number, extra: Partial<HealerScoreInputs> & { minor?: boolean } = {}) => {
  const weak = hps < 500;
  const { minor, ...inputs } = extra;
  return {
    name,
    minor,
    inputs: {
      spec: 'Holy Priest',
      values: { hpm: weak ? 10 : 80, ownOverheal: weak ? 90 : 20, idle: weak ? 90 : 20, reaction: weak ? 90 : 20, hps },
      dtpsPerHealer: 500,
      healers: 4,
      durationSec: 120,
      tankShare: 0.3,
      activity: 0.8,
      ...inputs,
    } as HealerScoreInputs,
  };
};
const fight = (healers: ReturnType<typeof healer>[]) => ({ encounterId: 1, healers });
const usualOne = () => 1;

test('healingKept counts time under Carrion Swarm, within limits', () => {
  assert.equal(healingKept({ durationSec: 100 }), 1);
  assert.equal(healingKept({ durationSec: 100, carrionSwarmSec: 0 }), 1);
  assert.ok(Math.abs(healingKept({ durationSec: 100, carrionSwarmSec: 50 }) - 0.6) < 1e-9);
  assert.equal(healingKept({ durationSec: 100, carrionSwarmSec: 100 }), 0.25);
  assert.equal(healingKept({ durationSec: 0, carrionSwarmSec: 5 }), 1);
});

test('scoreInputs corrects HPS and healing per mana, not the rest', () => {
  const metrics = {
    hps: 600,
    durationSec: 100,
    carrionSwarmSec: 50,
    effective: 60000,
    absorbed: 0,
    overhealPct: 0,
    overheal: { ownChoice: 0 },
    specLabel: 'Holy Priest',
    mana: { healPerMana: 3 },
    idleWhileNeeded: { sec: 2, ofSec: 10 },
    reaction: { medianSec: 1.5 },
    context: { raidDtps: 1000, raidHealers: 4 },
    tankShare: 0,
    activity: 0.8,
  } as unknown as HealerMetrics;
  const inputs = scoreInputs(metrics);
  assert.ok(Math.abs(inputs.values.hps! - 1000) < 1e-6);
  assert.ok(Math.abs(inputs.values.hpm! - 5) < 1e-6);
  assert.equal(inputs.values.idle, 0.2);
  assert.equal(inputs.carrionSwarmSec, 50);
  // Dead for half the kill: the HPS is over the half they lived, healing per mana stays. At most four times, for one who died at the pull.
  assert.ok(Math.abs(scoreInputs({ ...metrics, deadSec: 50 }).values.hps! - 2000) < 1e-6);
  assert.ok(Math.abs(scoreInputs({ ...metrics, deadSec: 50 }).values.hpm! - 5) < 1e-6);
  assert.ok(Math.abs(scoreInputs({ ...metrics, deadSec: 95 }).values.hps! - 4000) < 1e-6);
});

test('minor healers do not raise the others\' shares', () => {
  const without = healingShares([healer('A', 1000), healer('B', 1000)], ref);
  const withMinor = healingShares([healer('A', 1000), healer('B', 1000), healer('C', 10, { minor: true })], ref);
  assert.equal(withMinor.get('A'), without.get('A'));
  assert.ok(withMinor.get('C')! < 0.05);
});

test('heldBack marks a weak healer far under their usual share', () => {
  const held = heldBack(fight([healer('Low', 200), healer('A', 1000), healer('B', 1000), healer('C', 1000)]), usualOne, ref);
  assert.deepEqual(held.map((h) => [h.name, h.why]), [['Low', 'share']]);
});

test('heldBack leaves out Teron ghosts and short fights', () => {
  const others = [healer('A', 1000), healer('B', 1000), healer('C', 1000)];
  assert.deepEqual(heldBack(fight([healer('Low', 200, { ghostSec: 30 }), ...others]), usualOne, ref), []);
  assert.deepEqual(heldBack(fight([healer('Low', 200, { durationSec: 50 }), ...others]), usualOne, ref), []);
});

test('a pool from TBC kills keeps the score, the split and the held-back check off (WoW Forever heals on another scale)', () => {
  const tbc: HealerScoreRef = { ...ref, game: 'tbc' };
  const healers = [healer('Low', 200), healer('A', 1000), healer('B', 1000), healer('C', 1000)];
  assert.equal(scoreReady(tbc), false);
  assert.equal(healerScore(healers[1].inputs, tbc), undefined);
  assert.equal(healingSplit(healers.map((h) => ({ name: h.name, spec: h.inputs.spec, hps: h.inputs.values.hps ?? 0 })), tbc), undefined);
  assert.deepEqual(heldBack(fight(healers), usualOne, tbc), []);
  assert.equal(scoreReady(ref), true);
});

test('the shipped pool is from WoW Forever: every raid boss, and every healer spec with enough healers', () => {
  const pool = shipped as unknown as HealerScoreRef;
  assert.equal(pool.game, 'forever');
  assert.equal(scoreReady(pool), true);
  // Hyjal Summit, Barrow Deeps and Onyxia.
  const bosses = [...Array.from({ length: 13 }, (_, i) => 3337 + i), ...Array.from({ length: 9 }, (_, i) => 3483 + i), 251084];
  assert.deepEqual(bosses.filter((b) => !pool.bosses[b]), []);
  for (const [name, spec] of Object.entries(pool.specs)) {
    assert.ok(spec.healers >= 30, `${name}: ${spec.healers} healers`);
    assert.equal(Object.keys(spec.metrics).length, 5, name);
    assert.ok(spec.share > 0.5 && spec.share < 2, name);
  }
  // A spec without percentiles isn't scored, but still counts in the healing split, once that is on.
  const kill = [healer('A', 300), healer('B', 300), healer('C', 300)].map((h) => ({ ...h, inputs: { ...h.inputs, spec: 'Discipline Priest' } }));
  const few = { ...pool, splitChecks: true, specs: { ...pool.specs, 'Discipline Priest': { ...pool.specs['Discipline Priest'], metrics: {} } } };
  assert.equal(healerScore(kill[0].inputs, few, 3337), undefined);
  assert.equal(healingSplit(kill.map((h) => ({ name: h.name, spec: h.inputs.spec, hps: 300 })), few, 3337)?.shares.length, 3);
});

test('splitChecks: false turns the split and the held-back check off and keeps the score', () => {
  const off: HealerScoreRef = { ...ref, splitChecks: false };
  const healers = [healer('Low', 200), healer('A', 1000), healer('B', 1000), healer('C', 1000)];
  const split = (r: HealerScoreRef) => healingSplit(healers.map((h) => ({ name: h.name, spec: h.inputs.spec, hps: h.inputs.values.hps ?? 0 })), r);
  assert.deepEqual([heldBack(fight(healers), usualOne, ref).length, heldBack(fight(healers), usualOne, off).length], [1, 0]);
  assert.ok(split(ref));
  assert.equal(split(off), undefined);
  assert.deepEqual(healerScore(healers[1].inputs, off), healerScore(healers[1].inputs, ref));
  // Off in the app until the pool has more Forever kills per boss.
  assert.equal(splitChecksOn(shipped as unknown as HealerScoreRef), false);
});

test('the shown score is a percentile among the spec\'s scores in the pool', () => {
  const pool = shipped as unknown as HealerScoreRef;
  // A pool whose scores run from 30 to 70: a 60 beats three quarters of them.
  const scores = Array.from({ length: 51 }, (_, i) => 30 + i * 0.8);
  const ranked: HealerScoreRef = { ...ref, specs: { 'Holy Priest': { ...ref.specs['Holy Priest'], scores } } };
  const one = healerScore(healer('A', 1000).inputs, ranked)!;
  assert.equal(one.score, healerScore(healer('A', 1000).inputs, ref)!.score);
  assert.ok(Math.abs(one.percentile - Math.min(100, Math.max(0, ((one.score - 30) / 40) * 100))) < 1e-6);
  // Every spec that's scored has them, in order.
  for (const [name, spec] of Object.entries(pool.specs)) {
    if (!spec.metrics.hps) continue;
    assert.equal(spec.scores?.length, 51, name);
    assert.ok(spec.scores!.every((v, i, xs) => !i || v >= xs[i - 1]), name);
  }
});

test('the shipped pool expects a normal healing per mana, whatever one extreme kill did', () => {
  const pool = shipped as unknown as HealerScoreRef;
  for (const [name, spec] of Object.entries(pool.specs)) {
    if (!spec.metrics.hpm) continue;
    for (const tankShare of [0.1, 0.5, 1]) {
      const context = contextOf({ dtpsPerHealer: 700, healers: 4, durationSec: 210, tankShare });
      const expected = context.reduce((sum, c, i) => sum + c * spec.metrics.hpm!.beta[i], 0);
      assert.ok(expected > 2 && expected < 8, `${name} at ${tankShare} on tanks: ${expected}`);
    }
  }
});
