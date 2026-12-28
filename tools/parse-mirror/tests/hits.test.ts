// Rage and Enrage from the hits a warrior took: read from the log (analysis/hits.ts), replayed in their sims, and a part
// of the DPS gap of its own.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import type { StoredAnalysis } from '../server/analysis/analyze.ts';
import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import { hitsOn, loggedHits, rageFromHit, rageFromHits, type LoggedHit } from '../server/analysis/hits.ts';
import { buildRequest, encounterOf, environmentOf, setupFromRaw } from '../server/sim/request.ts';
import type { SimDps } from '../server/sim/runner.ts';
import { runScenarios } from '../server/sim/scenarios.ts';
import { specs } from '../server/specs/index.ts';
import type { WclEvent } from '../server/wcl/types.ts';
import { gapNoise, gapParts, shownParts, simScale } from '../shared/dpsGap.ts';

const ME = 1;
const hit = (timestamp: number, name: string, more: object = {}) =>
  ({ timestamp, type: 'damage', sourceID: 9, targetID: ME, hitType: 1, ability: { guid: name === 'Melee' ? 1 : 1330887, name }, ...more }) as WclEvent;
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} against ${b}`);

test('a swing gives rage for its damage before armor, everything else for twice what it did', () => {
  close(rageFromHit(hit(0, 'Melee', { amount: 600, unmitigatedAmount: 1000 })), (2.5 * 0.6 * 1000) / 243.6);
  close(rageFromHit(hit(0, 'Thorns Aura', { amount: 80, absorbed: 14, unmitigatedAmount: 85 })), (2.5 * 0.6 * 2 * 94) / 243.6);
  // A dodge or a full block gives none, whatever it would have done.
  assert.equal(rageFromHit(hit(0, 'Melee', { amount: 0, hitType: 7, unmitigatedAmount: 1000 })), 0);
});

test('the hits are of the fight only, and the main source is by rage, not damage', () => {
  const events = [hit(900, 'Thorns Aura', { amount: 5000 }), hit(1000, 'Melee', { amount: 1000 }), hit(1500, 'Thorns Aura', { amount: 700 }), hit(1600, 'Melee', { amount: 500, targetID: 2 }), hit(9000, 'Melee', { amount: 500 })];
  const hits = hitsOn(events, ME, 1000, 5000);
  assert.equal(hits.length, 2);
  assert.equal(rageFromHits(hits).main, 'Thorns Aura');
  close(rageFromHits(hits).total, (2.5 * 0.6 * (1000 + 1400)) / 243.6);
});

test('the sim gets rage and Enrage at the times in the log, without the damage a player did to themselves', () => {
  const hits = [hit(11_000, 'Melee', { amount: 243.6 }), hit(12_000, 'Goblin Sapper Charge', { amount: 500, sourceID: ME }), hit(30_000, 'Melee', { amount: 243.6, hitType: 2 })];
  // Enrage is logged just after its hit; the second one comes from a crit and was refreshed.
  const got = loggedHits(hits, [{ startTime: 30_200, endTime: 55_200 }, { startTime: 11_100, endTime: 23_100 }], { source: ME, start: 10_000 });
  assert.deepEqual(got.map((h) => h.atSec), [1, 1.1, 20, 20.2]);
  close(got[0].rage!, 1.5);
  assert.deepEqual(got[1], { atSec: 1.1, enrageSec: 12 });
  assert.deepEqual(got[3], { atSec: 20.2, enrageSec: 25, enrageCrit: true });
});

const you = JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as PlayerFightRaw;
const spec = specs.find((s) => s.className === 'Warrior' && s.specName === 'Fury')!;
const plain = (p: PlayerFightRaw, more: Partial<PlayerFightRaw> = {}, fight: Partial<PlayerFightRaw['fight']> = {}): PlayerFightRaw => ({ ...p, ...more, fight: { ...p.fight, bossDebuffs: [], ...fight } });

test('a tank sim leaves the hits out: its boss swings', () => {
  const raw = plain(you, { hits: [{ atSec: 1, rage: 5 }] });
  const request = (tank?: object) =>
    buildRequest({ spec, player: setupFromRaw(raw, spec), env: environmentOf(raw, spec), durationSec: 100, encounter: encounterOf(raw), iterations: 10, tank: tank as never }).raid!.parties![0].players![0];
  assert.deepEqual(request().loggedHits, [{ atSec: 1, rage: 5 }]);
  assert.equal(request({ swingSpeed: 2, dualWield: false, minBaseDamage: 1000 }).loggedHits, undefined);
});

test('hits taken are a part of the gap of their own, out of gear, kill time and play', async () => {
  // A sim worth 1000 DPS, plus 1 for each rage from hits, less on a longer kill.
  const requests: { hits: number; sec: number }[] = [];
  const run = async (request: unknown): Promise<SimDps> => {
    const r = request as { encounter: { duration: number }; raid: { parties: { players: { loggedHits?: LoggedHit[] }[] }[] }; simOptions: { iterations: number } };
    const hits = (r.raid.parties[0].players[0].loggedHits ?? []).reduce((s, h) => s + (h.rage ?? 0), 0);
    requests.push({ hits, sec: Math.round(r.encounter.duration) });
    const avg = 1000 + hits - (r.encounter.duration - you.fight.durationSec);
    // Noise that is the same in every sim, but for a little where there were hits.
    const values = Array.from({ length: r.simOptions.iterations }, (_, i) => avg + (i % 5) - 2 + (hits ? (i % 3) - 1 : 0));
    return { avg, stdev: 5, values, player: { dps: { avg, stdev: 5 }, actions: [], auras: [], pets: [], resources: [] } as unknown as SimDps['player'] };
  };
  const sims = async (yours: LoggedHit[] | undefined, theirs: LoggedHit[] | undefined) => {
    requests.length = 0;
    const top = [1, 2, 3].map((rank) => plain(you, { hits: theirs }, { name: `Fury ${rank}`, rank, durationSec: you.fight.durationSec + 20 }));
    const s = { spec, you: plain(you, { hits: yours }), top, result: { id: 'x', comparison: { mode: 'top', label: 'Top 10', short: 'Top 10', players: 'the top 10' } } } as unknown as StoredAnalysis;
    const { execution } = await runScenarios(s, run, 500);
    const mine = execution.find((e) => !e.rank)!;
    const k = simScale(execution);
    const split = execution.filter((e) => e.rank).map((e) => gapParts(e, mine, k));
    for (const [i, e] of execution.filter((x) => x.rank).entries()) close(Object.values(split[i]).reduce((a, b) => a + b, 0), e.actualDps - mine.actualDps);
    return { execution, mine, k, split, noise: gapNoise(execution, mine) };
  };

  const both = await sims([{ atSec: 5, rage: 50 }], [{ atSec: 5, rage: 100 }, { atSec: 8, rage: 100 }]);
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} against ${b}`);
  assert.equal(both.mine.hitsSimDps, 50);
  near(both.split[0].hits, both.k * 150);
  near(both.split[0].gear, 0);
  near(both.split[0].kill, both.k * -20);
  assert.ok(both.noise.parts.hits.se >= 0);
  assert.deepEqual(shownParts(both.split), ['gear', 'buffs', 'kill', 'hits', 'play', 'luck']);
  // Your kill time is simmed without anyone's hits: yours aren't theirs.
  assert.ok(requests.some((r) => r.hits === 0 && r.sec === Math.round(you.fight.durationSec)));

  // Only they were hit: still theirs against none of yours.
  const one = await sims(undefined, [{ atSec: 5, rage: 200 }]);
  assert.equal(one.mine.hitsSimDps, undefined);
  near(one.split[0].hits, one.k * 200);
  near(one.split[0].gear, 0);

  // Nobody was: no such part, and no sims for it.
  const none = await sims(undefined, undefined);
  assert.deepEqual(shownParts(none.split), ['gear', 'buffs', 'kill', 'play', 'luck']);
  assert.equal(none.noise.parts.hits.se, 0);
  const count = requests.length;
  await sims([{ atSec: 5, rage: 50 }], [{ atSec: 5, rage: 100 }]);
  assert.equal(requests.length, count + 4, 'one more sim per player');
});
