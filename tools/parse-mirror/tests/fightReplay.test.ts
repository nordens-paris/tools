// Whole fights from recorded Warcraft Logs answers (tests/fixtures/wcl/bandalar.json.gz, names and code replaced; see
// scripts/record-fights.ts): collecting a melee, a hunter with a pet and a caster gives what it gave when
// recorded, and the tank sims leave out a peer whose sims fail.
//
// A change to the analysis that's meant to change the output: UPDATE_FIXTURES=1 npx tsx --test tests/fightReplay.test.ts
// rewrites tests/fixtures/wcl/bandalar.expected.json; check its diff.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadRecording, replayFetch } from './helpers/wclReplay.ts';

// An empty cache, set before the client loads: every answer comes from the recording.
process.env.PARSE_MIRROR_CACHE = mkdtempSync(path.join(os.tmpdir(), 'pm-replay-'));
// Cached answers are shared between callers: frozen here, a collector that changes one fails.
process.env.PARSE_MIRROR_FREEZE_CACHE = '1';
const { WclClient } = await import('../server/wcl/client.ts');
const { collectPlayerFight } = await import('../server/analysis/collect.ts');
const { specForIcon } = await import('../server/specs/index.ts');
const { runTankSims } = await import('../server/sim/tank.ts');

const REPORT = 'TestReport000001';
const FIGHT = 1;
const EXPECTED = 'tests/fixtures/wcl/bandalar.expected.json';
replayFetch(loadRecording('tests/fixtures/wcl/bandalar.json.gz'));
const client = new WclClient('k'.repeat(32), 'classic.warcraftlogs.com');

test('collecting a melee, a hunter with a pet and a caster gives the recorded result', async () => {
  const fights = await client.fights(REPORT);
  const got: Record<string, unknown> = {};
  for (const name of ['Fury One', 'Hunter One', 'Mage One']) {
    const actor = fights.friendlies.find((a) => a.name === name)!;
    const raw = await collectPlayerFight(client, specForIcon(actor.icon)!, REPORT, FIGHT, actor.id, { region: 'eu' });
    got[name] = JSON.parse(JSON.stringify(raw));
  }
  const hunter = got['Hunter One'] as { hasPet: boolean; outcomes: { name: string }[] };
  assert.equal(hunter.hasPet, true);
  assert.ok(hunter.outcomes.some((o) => o.name.startsWith('Pet: ')), 'the pet’s hits are in the luck');
  if (process.env.UPDATE_FIXTURES || !existsSync(EXPECTED)) writeFileSync(EXPECTED, JSON.stringify(got, null, 1) + '\n');
  assert.deepEqual(got, JSON.parse(readFileSync(EXPECTED, 'utf8')));
});

/** The tank sims' input for the two warriors on the kill; Tank Two's kill is made longer, to tell their sims apart. */
function tankUpload() {
  const metrics = (source: number, role: string, onTanked: number) => ({
    source,
    role,
    dtps: 400,
    swingShare: role === 'main' ? 0.9 : 0.1,
    meleeDtps: 300,
    // The boss was on them all along.
    swings: { total: 100 },
    threat: { onTanked },
    opener: { threat: 5000, windowSec: 10, actions: [] },
    survivability: { effectiveHealth: 20_000 + onTanked },
  });
  const player = (name: string, source: number, role: string, durationSec: number, you = false) => ({
    report: REPORT,
    fight: FIGHT,
    name,
    region: 'eu',
    ...(you ? { you } : {}),
    metrics: metrics(source, role, role === 'main' ? 700 : 500),
    durationSec,
  });
  return {
    analysis: { id: '00000000-0000-0000-0000-0000000000aa' },
    simInput: {
      className: 'Warrior',
      players: [player('Tank One', 36, 'main', 127, true), player('Tank Two', 8, 'off', 140)],
      boss: { swingGapSec: 2, hitBeforeArmor: 3000, dualWield: false, from: 'Tank One' },
    },
  } as unknown as Parameters<typeof runTankSims>[0];
}

/** A tank sim answer, or a failure for requests over `failSec` seconds. */
const fakeRun = (failSec: number) => async (request: unknown) => {
  if (Math.round((request as { encounter: { duration: number } }).encounter.duration) === failSec) throw new Error('WoWSims failed: test');
  return { avg: 0, stdev: 0, player: { actions: [], auras: [], threat: { avg: 600 }, dtps: { avg: 350 } } } as never;
};

test('tank sims leave out a peer whose sims fail, and keep the gear swap', async () => {
  const result = await runTankSims(tankUpload(), client, fakeRun(140), 100);
  assert.deepEqual(result.players.map((p) => p.name), ['Tank One']);
  assert.ok(result.warnings.some((w) => /Left out Tank Two's sims: WoWSims failed: test/.test(w)), result.warnings.join('\n'));
  assert.ok(result.scenarios.some((s) => s.label === 'Tank Two’s gear' || s.label === "Tank Two's gear"), 'the swap to their gear still runs');
});

test('a tank who died is held against the sim for the time they were alive', async () => {
  const upload = tankUpload();
  const alive = (await runTankSims(upload, client, fakeRun(0), 100)).players[0];
  upload.simInput.players[0].metrics.deadSec = 63.5;
  const died = (await runTankSims(upload, client, fakeRun(0), 100)).players[0];
  assert.ok(Math.abs(died.threatPct - 2 * alive.threatPct) < 1e-9, `${alive.threatPct} ${died.threatPct}`);
});

test('the boss swings as often as it did in the kill for threat, and at its own pace for damage taken', async () => {
  const upload = tankUpload();
  upload.simInput.players = upload.simInput.players.slice(0, 1);
  const speedsWith = async (total: number) => {
    upload.simInput.players[0].metrics.swings.total = total;
    const kill: number[] = [];
    const run = async (request: unknown) => {
      const { duration, targets } = (request as { encounter: { duration: number; targets: { swingSpeed: number }[] } }).encounter;
      if (duration > 10) kill.push(targets[0].swingSpeed);
      return fakeRun(0)(request);
    };
    await runTankSims(upload, client, run, 100);
    return [...new Set(kill)].sort((a, b) => a - b);
  };
  const [own] = await speedsWith(100);
  // 127 s at 2 s a swing is 63.5 swings: half as many are twice as far apart.
  const [steady, spread, ...rest] = await speedsWith(63.5 / 2);
  assert.deepEqual([steady, rest.length], [own, 0]);
  assert.ok(Math.abs(spread / own - 2) < 1e-9);
});

test('tank sims fail when your own sims fail', async () => {
  await assert.rejects(runTankSims(tankUpload(), client, fakeRun(127), 100), /WoWSims failed: test/);
});
