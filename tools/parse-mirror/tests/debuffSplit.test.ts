// Boss debuffs up for part of the kill: a DPS sim's iterations split over the sets of debuffs in the log.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { debuffSets, detectedWithUptimes, forDamageOf, forTank, mergeSims, simWithDebuffs } from '../server/sim/debuffSplit.ts';
import { buildEnvironment, withDebuffsUp, withTopRaidBuffs } from '../server/sim/environment.ts';
import { meanSe, pairedSe, seededDelta } from '../server/sim/noise.ts';
import { setupFromRaw } from '../server/sim/request.ts';
import type { SimDps } from '../server/sim/runner.ts';
import { openerEnvironment } from '../server/sim/tank.ts';
import { specs } from '../server/specs/index.ts';
import { tankSimSpecs } from '../server/specs/tank-sim.ts';

const spec = (className: string, specName: string) => specs.find((s) => s.className === className && s.specName === specName)!;
const fury = spec('Warrior', 'Fury');
const aura = (id: number, name: string, ...bands: [number, number][]) => ({ id, name, uses: 1, uptimePct: bands.reduce((s, [a, b]) => s + b - a, 0), bands });
test("other raiders' Arcanite Dragonlings go to the sim as how many there were", () => {
  const env = buildEnvironment([], [], { durationSec: 100, dragonlings: 2 });
  assert.equal(env.debuffs.arcaniteDragonlings, 2);
  assert.deepEqual(env.detected, ['Arcanite Dragonling ×2 (from other raiders)']);
  assert.equal(buildEnvironment([], [], { durationSec: 100 }).debuffs.arcaniteDragonlings, undefined);
  // A group that had one is worth something to a raid without.
  const { env: theirs, added } = withTopRaidBuffs(buildEnvironment([], []), [env, env, env]);
  assert.deepEqual([theirs.debuffs.arcaniteDragonlings, added], [2, ['Arcanite Dragonling']]);
});

/** A 100 s kill. */
const envOf = (...debuffs: ReturnType<typeof aura>[]) => buildEnvironment([], debuffs, { durationSec: 100 });
const sunder = (...bands: [number, number][]) => aura(11597, 'Sunder Armor', ...bands);
const elements = (...bands: [number, number][]) => aura(11722, 'Curse of the Elements', ...bands);
const setsOf = (env: ReturnType<typeof envOf>, n: number) => debuffSets(env, n).map((s) => [Object.keys(s.debuffs).sort().join('+'), s.iterations]);

test('each set of debuffs gets iterations by how long it was up', () => {
  // Sunder 0-60 s, Faerie Fire 40-80 s: Sunder alone 40 s, both 20 s, Faerie Fire alone 20 s, neither 20 s.
  const env = envOf(sunder([0, 60]), aura(9907, 'Faerie Fire', [40, 80]));
  assert.deepEqual(setsOf(env, 1000).sort(), [['', 200], ['faerieFire+sunderArmor', 200], ['faerieFire', 200], ['sunderArmor', 400]]);
  // Whole iterations that add up.
  assert.equal(debuffSets(env, 7).reduce((s, x) => s + x.iterations, 0), 7);
  // One up all fight is in every set.
  assert.deepEqual(setsOf(envOf(sunder([0, 50]), elements([0, 100])), 10).sort(), [['curseOfElements+sunderArmor', 5], ['curseOfElements', 5]]);
});

test('up 90% or more counts as all fight, under 10% as not at all', () => {
  assert.deepEqual(setsOf(envOf(sunder([0, 91])), 100), [['sunderArmor', 100]]);
  assert.deepEqual(setsOf(envOf(sunder([0, 9])), 100), [['', 100]]);
  // 30%: nothing with the 40% rule, simmed for its 30% now.
  assert.deepEqual(setsOf(envOf(sunder([10, 40])), 100), [['', 70], ['sunderArmor', 30]]);
  // A log without the times keeps the 40% rule.
  const noTimes = { id: 11597, name: 'Sunder Armor', uses: 1, uptimePct: 60 };
  assert.deepEqual(setsOf(buildEnvironment([], [noTimes], { durationSec: 100 }), 100), [['sunderArmor', 100]]);
});

test('debuffs that share a slot are up while any of them was', () => {
  const env = envOf(aura(9907, 'Faerie Fire', [0, 35]), aura(11717, 'Curse of Recklessness', [30, 60]));
  assert.deepEqual(env.partialDebuffs!.faerieFire.bands, [[0, 0.6]]);
  assert.deepEqual(setsOf(env, 100), [['faerieFire', 60], ['', 40]]);
});

test('only debuffs that change the spec’s damage split its sims', () => {
  const env = envOf(sunder([0, 50]), elements([0, 50]), aura(11581, 'Thunder Clap', [0, 50]));
  const partial = (className: string, specName: string) => Object.keys(forDamageOf(spec(className, specName), env).partialDebuffs!).sort();
  assert.deepEqual(partial('Warrior', 'Fury'), ['curseOfElements', 'sunderArmor']);
  assert.deepEqual(partial('Mage', 'Fire'), ['curseOfElements']);
  // The others go by the 40% rule, in every set.
  assert.ok(debuffSets(forDamageOf(fury, env), 10).every((s) => s.debuffs.thunderClap));
  assert.deepEqual(detectedWithUptimes(forDamageOf(fury, env)), ['Thunder Clap', 'Sunder Armor (50% of the kill)', 'Curse of the Elements (50% of the kill)']);
});

test('the group’s raid buffs raise a debuff to their usual uptime, never lower it', () => {
  const others = [envOf(sunder([0, 70])), envOf(sunder([0, 100])), envOf(sunder([0, 100]))];
  const up = withTopRaidBuffs(envOf(sunder([0, 44])), others);
  assert.deepEqual(up.added, ['Sunder Armor (44% → 100% of the kill)']);
  assert.deepEqual(setsOf(up.env, 100), [['sunderArmor', 100]]);
  const part = withTopRaidBuffs(envOf(), others.map(() => envOf(sunder([0, 70]))));
  assert.deepEqual(part.added, ['Sunder Armor (0% → 70% of the kill)']);
  assert.deepEqual(setsOf(part.env, 100), [['sunderArmor', 70], ['', 30]]);
  assert.deepEqual(withTopRaidBuffs(envOf(), others.slice(1)).added, ['Sunder Armor']);
  const mine = withTopRaidBuffs(envOf(sunder([0, 100])), others.map(() => envOf(sunder([0, 60]))));
  assert.deepEqual([mine.added, setsOf(mine.env, 100)], [[], [['sunderArmor', 100]]]);
});

test('an aura in a slot you have filled is nothing to add from the group', () => {
  const raid = (...names: string[]) => buildEnvironment(names.map((name) => ({ id: 0, name, uptimePct: 100, uses: 1 })), [], { durationSec: 100 });
  const [lotp, moonkin] = ['Leader of the Pack', 'Moonkin Aura'];
  assert.deepEqual(withTopRaidBuffs(raid(lotp), [raid(moonkin), raid(moonkin), raid(lotp)]).added, []);
  // Without either, those with one or the other count together, and one of them is added.
  const none = withTopRaidBuffs(raid(), [raid(moonkin), raid(lotp), raid(), raid()]);
  assert.equal(none.added.length, 1);
  assert.deepEqual(withTopRaidBuffs(raid(), [raid(moonkin), raid(), raid()]).added, []);
  // Boss debuffs the same: Vindication over your Demoralizing Shout. Up for part of your kill, it's yours that goes up.
  const [shout, vindication] = [(to: number) => aura(11556, 'Demoralizing Shout', [0, to]), aura(440667, 'Vindication', [0, 100])];
  const theirs = [envOf(vindication), envOf(vindication), envOf(vindication)];
  assert.deepEqual(withTopRaidBuffs(envOf(shout(100)), theirs).added, []);
  assert.deepEqual(withTopRaidBuffs(envOf(shout(50)), theirs).added, ['Demoralizing Shout (50% → 100% of the kill)']);
});

test('the debuffs what-if has those up for part of the kill up for all of it', () => {
  const up = withDebuffsUp(envOf(sunder([0, 44]), elements([0, 100])));
  assert.deepEqual(up.added, ['Sunder Armor (44% → 100% of the kill)']);
  assert.deepEqual(setsOf(up.env, 100), [['curseOfElements+sunderArmor', 100]]);
  assert.deepEqual(withDebuffsUp(envOf(sunder([0, 95]))).added, []);
});

const result = (values: number[], casts: number, uptimeSecondsAvg?: number): SimDps => ({
  avg: values.reduce((s, v) => s + v, 0) / values.length,
  stdev: 3,
  values,
  player: { actions: [{ id: { spellId: 1 }, targets: [{ casts, damage: casts * 10 }] }], auras: uptimeSecondsAvg === undefined ? [] : [{ id: { spellId: 9 }, uptimeSecondsAvg }], pets: [{ name: 'Cat', actions: [{ id: { spellId: 2 }, targets: [{ casts }] }] }] },
});

test('the sets’ sims become one: averages by iterations, totals added up', () => {
  const merged = mergeSims([{ result: result([100, 102, 104], 6, 20), iterations: 3 }, { result: result([200], 2), iterations: 1 }]);
  assert.equal(merged.avg, (306 + 200) / 4);
  assert.equal(merged.player.actions.length, 1);
  assert.equal(merged.player.actions[0].targets.reduce((s, t) => s + t.casts!, 0), 8);
  assert.equal(merged.player.pets![0].actions[0].targets.reduce((s, t) => s + t.casts!, 0), 8);
  assert.equal(merged.player.auras[0].uptimeSecondsAvg, 15);
  // A shorter sim's whole iterations round the sets' shares: the weights say what they are.
  assert.equal(mergeSims([{ result: result([100], 1), iterations: 1, weight: 70 }, { result: result([200], 1), iterations: 1, weight: 30 }]).avg, 130);
  // The gap between the sets isn't noise.
  assert.ok(meanSe(merged.values)! < 1);
  assert.ok(Math.abs(merged.values!.reduce((s, v) => s + v, 0) / 4 - merged.avg) < 1e-9);
});

test('split sims take over the random numbers from each other, so they still pair with an unsplit one', async () => {
  // DPS of iteration i depends on its random numbers alone, and Sunder adds 200.
  const run = async (request: unknown): Promise<SimDps> => {
    const { simOptions, raid } = request as { simOptions: { iterations: number; randomSeed: string }; raid: { debuffs: { sunderArmor?: boolean } } };
    const from = Number(simOptions.randomSeed);
    return result(Array.from({ length: simOptions.iterations }, (_, i) => 1000 + (((from + i) * 37) % 101) + (raid.debuffs.sunderArmor ? 200 : 0)), 1);
  };
  const player = setupFromRaw(JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')), fury);
  const sim = (env: ReturnType<typeof envOf>, iterations = 400, within?: number) => simWithDebuffs(run, { spec: fury, player, env, durationSec: 100, encounter: { id: 1, name: 'Boss' }, iterations, ...(within ? { within } : {}), allValues: true });
  const [whole, part] = [await sim(envOf(sunder([0, 100]))), await sim(envOf(sunder([20, 80])))];
  assert.equal(part.values!.length, 400);
  assert.ok(Math.abs(whole.avg - part.avg - 80) < 1e-9, String(whole.avg - part.avg));
  assert.ok(pairedSe(whole.values, part.values)! < 0.5 * meanSe(whole.values)!);
  // A shorter sim within one that long takes the first of each debuff set, so every iteration has its twin.
  const short = await sim(envOf(sunder([20, 80])), 200, 400);
  assert.equal(short.values!.length, 200);
  const seeds = (s: SimDps) => s.seeds!.flatMap(([first, n]) => Array.from({ length: n }, (_, i) => first + i));
  const all = new Set(seeds(part));
  assert.ok(seeds(short).every((seed) => all.has(seed)));
  // Of the same setup the two then agree, though their own averages don't.
  assert.ok(Math.abs(short.avg - part.avg) > 0.01);
  assert.ok(Math.abs(seededDelta(part, short)!.dps) < 1e-9);
});

test('a tank sim is split by what lowers the boss’s damage too', () => {
  const env = envOf(sunder([0, 50]), aura(11581, 'Thunder Clap', [0, 50]), aura(20346, 'Judgement of Light', [0, 50]), aura(14325, "Hunter's Mark", [0, 50]));
  assert.deepEqual(Object.keys(forTank(tankSimSpecs.Warrior, env).partialDebuffs!).sort(), ['sunderArmor', 'thunderClap']);
  // Curse of the Elements is next to nothing for a warrior's threat, not for a paladin's.
  assert.deepEqual(Object.keys(forTank(tankSimSpecs.Warrior, envOf(elements([0, 50]))).partialDebuffs!), []);
  assert.deepEqual(Object.keys(forTank(tankSimSpecs.Paladin, envOf(elements([0, 50]))).partialDebuffs!), ['curseOfElements']);
});

test('a tank’s opener has the debuffs of its own ten seconds, from the first attack', () => {
  const raw = JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8'));
  // First attack at 3 s: Sunder from 8 s is up for its last half, Thunder Clap from 20 s not at all, Faerie Fire ran out before it.
  raw.debuffTimes = [sunder([8, 90]), aura(11581, 'Thunder Clap', [20, 95]), aura(9907, 'Faerie Fire', [0, 3]), elements([1, 95])];
  const opener = openerEnvironment(raw, tankSimSpecs.Warrior, 3);
  assert.deepEqual(opener.partialDebuffs!.sunderArmor.bands, [[0.5, 1]]);
  assert.deepEqual(setsOf(opener, 1000).sort(), [['curseOfElements+sunderArmor', 500], ['curseOfElements', 500]]);
  assert.deepEqual(setsOf(openerEnvironment(raw, tankSimSpecs.Warrior, 20), 10), [['curseOfElements+sunderArmor+thunderClap', 10]]);
});

test('threat and damage taken are averaged over the sets by iterations', () => {
  const tank = (tps: number, dtps: number): SimDps => ({ ...result([1], 1), player: { ...result([1], 1).player, threat: { avg: tps }, dtps: { avg: dtps } } });
  const merged = mergeSims([{ result: tank(1000, 400), iterations: 3 }, { result: tank(600, 800), iterations: 1 }]);
  assert.deepEqual([merged.player.threat!.avg, merged.player.dtps!.avg], [900, 500]);
});
