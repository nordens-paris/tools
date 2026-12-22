// runScenarios with a fake sim runner on one real Fury kill (tests/fixtures/fury-fight.json, names replaced): a
// compared player whose sims fail is left out with a note; your own sim failing still fails the run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { StoredAnalysis } from '../server/analysis/analyze.ts';
import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import type { SimDps } from '../server/sim/runner.ts';
import { groupIterationsFor, limited, runScenarios } from '../server/sim/scenarios.ts';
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

test('compared players get half your iterations, and still a ± and the right sim DPS per ability', async () => {
  const counts = new Map<number, Set<number>>();
  const BLOODTHIRST = 23894;
  const run = async (request: unknown): Promise<SimDps> => {
    const { encounter, simOptions } = request as { encounter: { duration: number }; simOptions: { iterations: number } };
    const n = simOptions.iterations;
    const sec = Math.round(encounter.duration);
    counts.set(sec, (counts.get(sec) ?? new Set()).add(n));
    const values = Array.from({ length: n }, (_, i) => 1000 + (i % 7));
    // 100 DPS of Bloodthirst in every iteration, whatever their number.
    const actions = [{ id: { spellId: BLOODTHIRST }, targets: [{ casts: 10 * n, hits: 10 * n, damage: 100 * encounter.duration * n }] }];
    return { avg: 1003, stdev: 2, values, player: { dps: { avg: 1003, stdev: 2 }, actions, auras: [], pets: [], resources: [] } as unknown as SimDps['player'] };
  };
  const result = await runScenarios(stored(), run, 1000);
  assert.deepEqual([...counts.get(PEER_SEC)!], [500]);
  // Your kill time: your sims and what-ifs at 1000, the compared player's setup at 500.
  assert.deepEqual([...counts.get(Math.round(you.fight.durationSec))!].sort((a, b) => a - b), [500, 1000]);
  const [mine, theirs] = [result.execution.find((e) => !e.rank)!, result.execution.find((e) => e.rank)!];
  assert.ok(mine.noise!.group!.gearSe > 0 && theirs.noise!.gearSe! > 0);
  const bloodthirst = (e: typeof mine) => e.abilities!.find((a) => a.name === 'Bloodthirst')!;
  assert.ok(bloodthirst(mine).simDps > 0);
  assert.ok(Math.abs(bloodthirst(theirs).simDps / bloodthirst(mine).simDps - 1) < 0.01, `${bloodthirst(theirs).simDps} against ${bloodthirst(mine).simDps}`);
  assert.equal(bloodthirst(theirs).simCasts, bloodthirst(mine).simCasts);
  // Never under 250, and never more than yours.
  assert.deepEqual([2500, 500, 300, 250, 100].map(groupIterationsFor), [1250, 250, 250, 250, 100]);
});

test('the limit on sims at once holds when one finishes just as another is asked for', async () => {
  // The new call comes 0 to 9 steps of the event loop's microtask queue after the first one finishes: at some of
  // them the slot is free but the call that waited for it hasn't started.
  for (let steps = 0; steps < 10; steps++) {
    let running = 0;
    let most = 0;
    const finish: (() => void)[] = [];
    const run = limited(async (_: number) => {
      most = Math.max(most, ++running);
      await new Promise<void>((resolve) => finish.push(resolve));
      running--;
    }, 1);
    const calls = [run(1), run(2)];
    finish.shift()!();
    for (let i = 0; i < steps; i++) await null;
    calls.push(run(3));
    for (let done = 1; done < 3; done++) {
      await new Promise((r) => setImmediate(r));
      finish.shift()!();
    }
    await Promise.all(calls);
    assert.equal(most, 1, `${steps} steps after`);
  }
});

test('your own sim failing fails the run', async () => {
  await assert.rejects(runScenarios(stored(), fakeRun((r) => Math.round(r.encounter.duration) !== PEER_SEC), 20), /WoWSims failed: test/);
});

test('a mana potion is not traded for a damage potion, any other potion is', async () => {
  const drank = (raw: PlayerFightRaw, name: string, simId: number): PlayerFightRaw => ({
    ...raw,
    consumes: { ...raw.consumes, list: [...raw.consumes.list.filter((c) => c.category !== 'Potion'), { category: 'Potion', name, simId, simulated: true }] },
  });
  const consumesOf = async (mine: [string, number], theirs: [string, number]) => {
    const s = stored();
    const result = await runScenarios({ ...s, you: drank(you, ...mine), top: [drank(peer, ...theirs)] }, fakeRun(() => false), 20);
    return result.scenarios.find((x) => x.key === 'consumes')!;
  };
  const mana: [string, number] = ['Major Mana Potion', 13444];
  const rage: [string, number] = ['Mighty Rage Potion', 13442];
  const demon: [string, number] = ['Potion of Demon Slaying', 9224];
  const kept = await consumesOf(mana, demon);
  assert.ok(!kept.changes?.some((c) => c.startsWith('Potion:')), kept.changes?.join());
  assert.match(kept.description, /So is your Major Mana Potion/);
  assert.ok((await consumesOf(demon, rage)).changes?.includes('Potion: Potion of Demon Slaying → Mighty Rage Potion'));
});
