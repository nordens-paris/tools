// runScenarios with a fake sim runner on one real Fury kill (tests/fixtures/fury-fight.json, names replaced): a
// compared player whose sims fail is left out with a note; your own sim failing still fails the run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { StoredAnalysis } from '../server/analysis/analyze.ts';
import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import type { SimDps } from '../server/sim/runner.ts';
import { groupIterationsFor, stepIterationsFor, limited, runScenarios } from '../server/sim/scenarios.ts';
import { simScale } from '../shared/dpsGap.ts';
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

test('compared players get half your iterations, the steps to yours half of that, and still a ± and the right sim DPS per ability', async () => {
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
  // Without boss debuffs, whose times would split the sims (debuffSplit.ts).
  const s = stored();
  const plain = (p: PlayerFightRaw) => ({ ...p, fight: { ...p.fight, bossDebuffs: [] } });
  const result = await runScenarios({ ...s, you: plain(you), top: [plain(peer)] }, run, 1000);
  assert.deepEqual([...counts.get(PEER_SEC)!].sort((a, b) => a - b), [250, 500]);
  // Your kill time: your sims and what-ifs at 1000, the compared player's setup at 250.
  assert.deepEqual([...counts.get(Math.round(you.fight.durationSec))!].sort((a, b) => a - b), [250, 1000]);
  const [mine, theirs] = [result.execution.find((e) => !e.rank)!, result.execution.find((e) => e.rank)!];
  assert.ok(mine.noise!.group!.gearSe > 0 && theirs.noise!.gearSe! > 0);
  const bloodthirst = (e: typeof mine) => e.abilities!.find((a) => a.name === 'Bloodthirst')!;
  assert.ok(bloodthirst(mine).simDps > 0);
  assert.ok(Math.abs(bloodthirst(theirs).simDps / bloodthirst(mine).simDps - 1) < 0.01, `${bloodthirst(theirs).simDps} against ${bloodthirst(mine).simDps}`);
  assert.equal(bloodthirst(theirs).simCasts, bloodthirst(mine).simCasts);
  // Never under 250, and never more than yours.
  assert.deepEqual([2500, 500, 300, 250, 100].map(groupIterationsFor), [1250, 250, 250, 250, 100]);
  assert.deepEqual([1250, 500, 250, 200, 100].map(stepIterationsFor), [625, 250, 125, 125, 100]);
});

test('a debuff up for part of the kill splits a sim into parts that add up to its iterations', async () => {
  const s = stored();
  const requests: { seed: number; n: number; sunder: boolean }[] = [];
  const base = fakeRun(() => false);
  const run = async (request: unknown): Promise<SimDps> => {
    const { encounter, simOptions, raid } = request as { encounter: { duration: number }; simOptions: { iterations: number; randomSeed: string }; raid: { debuffs: { sunderArmor?: boolean } } };
    if (Math.round(encounter.duration) === PEER_SEC) requests.push({ seed: Number(simOptions.randomSeed), n: simOptions.iterations, sunder: !!raid.debuffs.sunderArmor });
    return base(request);
  };
  // Sunder up for the first three quarters of the compared player's kill.
  const sunder = { id: 11597, name: 'Sunder Armor', uses: 1, uptimePct: 75, bands: [[0, PEER_SEC * 0.75]] as [number, number][] };
  await runScenarios({ ...s, top: [{ ...peer, fight: { ...peer.fight, bossDebuffs: [sunder] } }] }, run, 1000);
  assert.deepEqual(requests.slice(0, 2), [{ seed: 1, n: 375, sunder: true }, { seed: 376, n: 125, sunder: false }]);
  assert.equal(requests.reduce((sum, r) => sum + r.n, 0) % 250, 0);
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

test('execution is scaled by the group only with three players or more, as in the gap tiles', async () => {
  // The compared players did twice your DPS on the same sim.
  const run = async (n: number, partial = false) => {
    const s = stored();
    s.top = Array.from({ length: n }, (_, i) => ({
      ...peer,
      fight: { ...peer.fight, name: `Peer ${i}`, rank: i + 1, simComparableDps: you.fight.simComparableDps * 2 },
      // A main hand WoWSims doesn't have: too much missing to compare their sim.
      ...(partial ? { combatant: { ...peer.combatant!, gear: peer.combatant!.gear.map((g, slot) => (slot === 15 ? { ...g, id: 99_999_999 } : g)) } } : {}),
    }));
    const { execution } = await runScenarios(s, fakeRun(() => false), 20);
    return { mine: execution.find((e) => !e.rank)!, execution };
  };
  for (const n of [1, 2]) {
    const { mine, execution } = await run(n);
    assert.equal(simScale(execution), 1);
    assert.ok(Math.abs(mine.relativePct - mine.executionPct) < 1e-9, `${n} players: ${mine.relativePct} against ${mine.executionPct}`);
  }
  const three = await run(3);
  assert.ok(Math.abs(three.mine.relativePct - 50) < 1e-9, String(three.mine.relativePct));
  // Nobody left to compare with isn't 0%.
  const none = await run(3, true);
  assert.ok(none.execution.filter((e) => e.rank).every((e) => e.partialSim));
  assert.ok(none.mine.relativePct > 0 && Math.abs(none.mine.relativePct - none.mine.executionPct) < 1e-9);
});

test('a player who died is held against the sim of the time they were alive, by when the others did their damage', async () => {
  // Bloodthirst evenly over the kill, Execute only in its last fifth.
  const pace = { Bloodthirst: Array<number>(20).fill(100), Execute: Array.from({ length: 20 }, (_, i) => (i >= 16 ? 200 : 0)) };
  const run = async (request: unknown): Promise<SimDps> => {
    const { encounter, simOptions } = request as { encounter: { duration: number }; simOptions: { iterations: number } };
    const n = simOptions.iterations;
    const action = (spellId: number, dps: number, casts: number) => ({ id: { spellId }, targets: [{ casts: casts * n, hits: casts * n, damage: dps * encounter.duration * n }] });
    return { avg: 1000, stdev: 0, values: Array<number>(n).fill(1000), player: { dps: { avg: 1000, stdev: 0 }, actions: [action(23894, 600, 20), action(20662, 400, 10)], auras: [], pets: [], resources: [] } as unknown as SimDps['player'] };
  };
  const mineOf = async (fight: Partial<PlayerFightRaw['fight']>, paced = true) => {
    const s = stored();
    s.you = { ...you, fight: { ...you.fight, ...fight } };
    s.top = [1, 2, 3].map((rank) => ({ ...peer, fight: { ...peer.fight, name: `Peer ${rank}`, rank }, ...(paced ? { pace } : {}) }));
    return (await runScenarios(s, run, 20)).execution.find((e) => !e.rank)!;
  };
  const sec = you.fight.durationSec;
  const lived = await mineOf({});
  assert.equal(lived.deadSimDps, undefined);
  assert.ok(Math.abs(lived.executionPct - you.fight.simComparableDps / 10) < 1e-9);
  // Dead from halfway: the others did 1800 of their 2800 after it.
  const died = await mineOf({ diedAtSec: sec / 2 });
  assert.ok(Math.abs(died.deadSimDps! - (1000 * 1800) / 2800) < 1e-6, String(died.deadSimDps));
  assert.ok(Math.abs(died.executionPct - (100 * you.fight.simComparableDps) / ((1000 * 1000) / 2800)) < 1e-6);
  const of = (name: string) => died.abilities!.find((a) => a.name === name)!;
  assert.ok(Math.abs(of('Execute').simDps) < 1e-9 && Math.abs(of('Execute').simCasts) < 1e-9);
  // The abilities add up to the sim of the time alive, all of it Bloodthirst here.
  assert.ok(Math.abs(of('Bloodthirst').simDps - 1_000_000 / 2800) < 1e-6);
  // Casts go with the damage: each Bloodthirst is worth what it is in the sim (600 DPS from 20 casts).
  assert.ok(Math.abs(of('Bloodthirst').simDps / of('Bloodthirst').simCasts - 600 / 20) < 1e-9);
  // Brought back at 70%: a fifth of the Bloodthirst, no Execute.
  assert.ok(Math.abs((await mineOf({ diedAtSec: sec * 0.5, backAtSec: sec * 0.7 })).deadSimDps! - 400_000 / 2800) < 1e-6);
  // And dead again from 90%.
  const twice = await mineOf({ diedAtSec: sec * 0.5, backAtSec: sec * 0.7, diedAgain: [{ atSec: sec * 0.9 }] });
  assert.ok(twice.deadSimDps! > 400_000 / 2800 + 100, String(twice.deadSimDps));
  assert.ok(Math.abs(twice.deadSec! - sec * 0.3) < 1e-6);
  // Nobody to go by: the share of the time.
  assert.ok(Math.abs((await mineOf({ diedAtSec: sec / 2 }, false)).deadSimDps! - 500) < 1e-6);
});

test('debuffs up for part of the kill get a what-if with them up all fight, others none', async () => {
  const keys = async (bands: [number, number][]) => {
    const sec = you.fight.durationSec;
    const bossDebuffs = [{ id: 11597, name: 'Sunder Armor', icon: '', uses: 1, uptimePct: 50, bands: bands.map(([a, b]): [number, number] => [a * sec, b * sec]) }];
    const s = stored();
    const result = await runScenarios({ ...s, you: { ...you, fight: { ...you.fight, bossDebuffs } } }, fakeRun(() => false), 20);
    return result.scenarios.find((x) => x.key === 'debuffs')?.changes;
  };
  assert.deepEqual(await keys([[0, 0.5]]), ['Sunder Armor (50% → 100% of the kill)']);
  assert.equal(await keys([[0, 1]]), undefined);
});

test('a what-if that changes nothing reuses the sim that has run', async () => {
  const s = stored();
  const seen: string[] = [];
  const run = fakeRun(() => false);
  const result = await runScenarios({ ...s, top: [{ ...peer, consumes: you.consumes }] }, (r) => (seen.push(JSON.stringify(r)), run(r)), 20);
  const consumes = result.scenarios.find((x) => x.key === 'consumes')!;
  assert.equal(consumes.changes?.length ?? 0, 0);
  assert.equal(consumes.deltaVsBaseline, 0);
  assert.equal(new Set(seen).size, seen.length);
});

test('your own sim failing fails the run', async () => {
  await assert.rejects(runScenarios(stored(), fakeRun((r) => Math.round(r.encounter.duration) !== PEER_SEC), 20), /WoWSims failed: test/);
});

test('a run ended partway fails once, with no rejection left over to stop the server', async () => {
  const stray: unknown[] = [];
  const onStray = (err: unknown) => stray.push(err);
  process.on('unhandledRejection', onStray);
  try {
    for (const after of [0, 1, 3, 6, 10]) {
      const answer = fakeRun(() => false);
      const waiting = new Set<(err: Error) => void>();
      let sims = 0;
      let ended = false;
      const running = runScenarios(stored(), (request) => {
        if (ended) return Promise.reject(new Error('ended'));
        return sims++ < after ? answer(request) : new Promise((_, reject) => waiting.add(reject));
      }, 20, () => {}, 24);
      const outcome = running.then(() => 'result', (err: Error) => err.message);
      await new Promise((r) => setTimeout(r, 20));
      ended = true;
      for (const reject of waiting) reject(new Error('ended'));
      assert.ok(waiting.size > 0, `${after}: sims were waiting`);
      assert.ok(['ended', 'result'].includes(await outcome));
    }
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(stray, []);
  } finally {
    process.off('unhandledRejection', onStray);
  }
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

test('once a run has failed, the sims still waiting are not started', async () => {
  let started = 0;
  const run = async (): Promise<SimDps> => {
    started++;
    throw new Error('The sim refused it');
  };
  await assert.rejects(runScenarios(stored(), run, 20, () => {}, 1), /refused/);
  const before = started;
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(started <= before + 1 && started < 5, String(started));
});
