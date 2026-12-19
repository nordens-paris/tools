// runScenarios with a fake sim runner on one real Fury kill (tests/fixtures/fury-fight.json, names replaced): a
// compared player whose sims fail is left out with a note; your own sim failing still fails the run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { StoredAnalysis } from '../server/analysis/analyze.ts';
import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import type { SimDps } from '../server/sim/runner.ts';
import { runScenarios } from '../server/sim/scenarios.ts';
import { specs } from '../server/specs/index.ts';

const you = JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as PlayerFightRaw;
const spec = specs.find((s) => s.className === 'Warrior' && s.specName === 'Fury')!;
/** The same kill, 20 s longer, as a ranked player: their sims are the ones with that duration. */
const PEER_SEC = Math.round(you.fight.durationSec) + 20;
const peer: PlayerFightRaw = { ...you, fight: { ...you.fight, name: 'Fury Two', rank: 1, durationSec: PEER_SEC } };

function stored(): StoredAnalysis {
  return {
    spec,
    you,
    top: [peer],
    result: { id: '00000000-0000-0000-0000-000000000000', comparison: { mode: 'top', label: 'Top 10', short: 'Top 10', players: 'the top 10' } } as StoredAnalysis['result'],
  };
}

/** A sim that always gives `avg`, or fails for requests `fails` picks. */
function fakeRun(fails: (request: { encounter: { duration: number } }) => boolean) {
  return async (request: unknown): Promise<SimDps> => {
    if (fails(request as { encounter: { duration: number } })) throw new Error('WoWSims failed: test');
    const values = Array.from({ length: 20 }, (_, i) => 1000 + i);
    return { avg: 1009.5, stdev: 5, values, player: { dps: { avg: 1009.5, stdev: 5 }, actions: [], auras: [], pets: [], resources: [] } as unknown as SimDps['player'] };
  };
}

test('a compared player whose sims fail is left out, with a note', async () => {
  const result = await runScenarios(stored(), fakeRun((r) => Math.round(r.encounter.duration) === PEER_SEC), 20);
  assert.ok(result.execution.length >= 1);
  assert.ok(!result.execution.some((e) => e.name === 'Fury Two'), 'the failed player is left out');
  assert.ok(result.execution.some((e) => e.name === 'Fury One'));
  assert.ok(result.notes.some((n) => /Fury Two.*left out.*WoWSims failed: test/.test(n)), result.notes.join('\n'));
});

test('your own sim failing fails the run', async () => {
  await assert.rejects(runScenarios(stored(), fakeRun((r) => Math.round(r.encounter.duration) !== PEER_SEC), 20), /WoWSims failed: test/);
});
