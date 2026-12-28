import assert from 'node:assert/strict';
import { test } from 'node:test';

import { abilityRows } from '../server/sim/abilities.ts';
import { computeLuck } from '../server/sim/luck.ts';
import { groupGapSe, meanSe, pairedSe, seedSe, seededDelta } from '../server/sim/noise.ts';
import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import type { SimDps, SimPlayerMetrics } from '../server/sim/runner.ts';

const close = (a: number | undefined, b: number, tol = 1e-9) => assert.ok(a !== undefined && Math.abs(a - b) < tol, `${a} ≈ ${b}`);

test('paired standard error uses the per-iteration differences', () => {
  // Sim b is sim a plus 10 DPS plus a little noise of its own: the shared noise cancels.
  const a = [1000, 1200, 900, 1100, 1050, 950];
  const own = [1, -1, 2, -2, 0, 0];
  const b = a.map((v, i) => v + 10 + own[i]);
  const sd = Math.sqrt(own.reduce((s, x) => s + x * x, 0) / (own.length - 1));
  close(pairedSe(a, b), sd / Math.sqrt(a.length));
  // Treated as independent sims the same difference would look far noisier.
  assert.ok(Math.hypot(meanSe(a)!, meanSe(b)!) > 20 * pairedSe(a, b)!);
});

test('a compared player with half your iterations: the error is that of the two averages as shown', () => {
  // Many runs of two sims sharing most of their noise, 40 iterations against 20: how far the shown difference
  // (all 40 against 20) really spreads is what pairedSe has to say.
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const normal = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const gaps: number[] = [];
  const predicted: number[] = [];
  const pairedOnly: number[] = [];
  for (let run = 0; run < 4000; run++) {
    const you = Array.from({ length: 40 }, () => 1000 + 50 * normal());
    const them = you.slice(0, 20).map((v) => v + 100 + 10 * normal());
    gaps.push(avg(them) - avg(you));
    predicted.push(pairedSe(you, them)! ** 2);
    pairedOnly.push(pairedSe(you.slice(0, 20), them)! ** 2);
    if (!run) close(pairedSe(them, you), pairedSe(you, them)!);
  }
  const m = avg(gaps);
  const real = Math.sqrt(avg(gaps.map((g) => (g - m) ** 2)));
  const said = Math.sqrt(avg(predicted));
  assert.ok(Math.abs(said / real - 1) < 0.05, `${said} against ${real}`);
  // Pairing only the shared iterations would claim far less noise than there is.
  assert.ok(Math.sqrt(avg(pairedOnly)) < real / 2);
});

test('no per-iteration values give no standard error', () => {
  assert.equal(pairedSe(undefined, [1, 2]), undefined);
  assert.equal(pairedSe([1, 2, 3], [1]), undefined);
  assert.equal(meanSe([5]), undefined);
});

test('direct luck has a binomial standard error in DPS', () => {
  // The sim crits 25% of its 100 landed hits and misses 5 of 105; crits do 1000 more than a hit.
  const sim = {
    actions: [{ id: { spellId: 23894 }, targets: [{ hits: 75, crits: 25, misses: 5, damage: 175000, critDamage: 75000, tickDamage: 0 }] }],
    auras: [],
  } as unknown as SimPlayerMetrics;
  const raw = {
    fight: { durationSec: 100, simComparableDps: 400 },
    outcomes: [{ name: 'Bloodthirst', total: 40000, landed: 20, crits: 5, avoided: 0, normalAvg: 1000, critAvg: 2000 }],
  } as unknown as PlayerFightRaw;
  const luck = computeLuck(raw, sim).summary;
  // Crits: 20 landed × 0.25 × 0.75 = 3.75 crits², × 1000² damage, over 100 s.
  close(luck.critSeDps, (Math.sqrt(3.75) * 1000) / 100);
  // Misses: 20 attempts × (5/105) × (100/105), × 2000² (average landed hit), over 100 s.
  const p = 5 / 105;
  close(luck.avoidSeDps, (Math.sqrt(20 * p * (1 - p)) * 2000) / 100);
});

test('ability rows match the log and the sim by name, with casts or hits', () => {
  const sim = {
    actions: [
      // Immolate: the cast with its direct hit (tag 0) and the DoT ticks (tag 1).
      { id: { spellId: 25309, tag: 0 }, targets: [{ casts: 20, hits: 15, crits: 5, damage: 30000 }] },
      { id: { spellId: 25309, tag: 1 }, targets: [{ casts: 0, damage: 20000, tickDamage: 20000 }] },
      // Main- and off-hand white swings (tags 14 and 15 in WoW Forever's sim).
      { id: { otherId: 'OtherActionAttack', tag: 14 }, targets: [{ hits: 60, misses: 20, damage: 40000 }] },
      { id: { otherId: 'OtherActionAttack', tag: 15 }, targets: [{ hits: 30, misses: 10, damage: 10000 }] },
      // An extra swing under another attack tag: Melee too, and its casts don't make Melee a cast.
      { id: { otherId: 'OtherActionAttack', tag: 3 }, targets: [{ casts: 10, hits: 10, damage: 10000 }] },
    ],
    auras: [],
  } as unknown as SimPlayerMetrics;
  const raw = {
    fight: { durationSec: 50, casts: [{ name: 'Immolate', casts: 8 }] },
    outcomes: [
      { name: 'Immolate', total: 20000, landed: 8, crits: 2, avoided: 0, normalAvg: 1000, critAvg: 1500 },
      { name: 'Melee', total: 20000, landed: 50, crits: 5, avoided: 10, normalAvg: 400, critAvg: 800 },
    ],
  } as unknown as PlayerFightRaw;
  const luck = { abilities: [{ name: 'Immolate', luckDps: 5 }] } as unknown as Parameters<typeof abilityRows>[3];
  const rows = abilityRows(raw, sim, 2, luck);
  const immolate = rows.find((r) => r.name === 'Immolate')!;
  // Per iteration: 25,000 damage over 50 s, 10 casts.
  close(immolate.simDps, 500);
  close(immolate.simCasts, 10);
  assert.equal(immolate.casts, 8);
  assert.equal(immolate.byHits, undefined);
  assert.equal(immolate.luckDps, 5);
  const melee = rows.find((r) => r.name === 'Melee')!;
  assert.equal(melee.byHits, true);
  assert.equal(melee.casts, 60);
  close(melee.simCasts, 65);
  close(melee.simDps, 600);
});

test('with adds in the sim, ability rows count the log\'s damage and hits on the adds too', () => {
  // A Hellfire tick hits every target: the sim's action sums them, the log's outcome is on the boss alone.
  const sim = {
    actions: [{ id: { spellId: 11682 }, targets: [{ casts: 60, hits: 60, damage: 30000 }, { casts: 120, hits: 120, damage: 60000 }] }],
    auras: [],
  } as unknown as SimPlayerMetrics;
  const raw = {
    fight: { durationSec: 100, casts: [{ name: 'Hellfire', casts: 4 }] },
    outcomes: [{ name: 'Hellfire Effect', total: 10000, landed: 20, crits: 0, avoided: 0, normalAvg: 500, critAvg: 0 }],
    addAbilities: { 'Hellfire Effect': { damage: 50000, hits: 110, ticks: 0 } },
  } as unknown as PlayerFightRaw;
  const rows = abilityRows(raw, sim, 1, { abilities: [] } as unknown as Parameters<typeof abilityRows>[3]);
  const effect = rows.find((r) => r.name === 'Hellfire Effect')!;
  assert.equal(effect.byHits, true);
  close(effect.realDps, 600);
  assert.equal(effect.casts, 130);
  close(effect.simDps, 900);
  close(effect.simCasts, 180);
});

test("a bleed the log shows only as damage (Deep Wound) compares the log's hits with the sim's ticks", () => {
  // WoW Forever's sim casts Deep Wound's bleed (412609) once per crit with no hit of its own; the damage is ticks.
  const sim = {
    actions: [{ id: { spellId: 412609 }, targets: [{ casts: 30, ticks: 40, damage: 4000, tickDamage: 4000 }] }],
    auras: [],
  } as unknown as SimPlayerMetrics;
  const raw = {
    fight: { durationSec: 40, casts: [] },
    outcomes: [{ name: 'Deep Wound', total: 1600, landed: 16, crits: 0, avoided: 0, normalAvg: 100, critAvg: 0 }],
  } as unknown as PlayerFightRaw;
  const row = abilityRows(raw, sim, 2, { abilities: [] } as unknown as Parameters<typeof abilityRows>[3]).find((r) => r.name === 'Deep Wound')!;
  assert.equal(row.byHits, true);
  assert.equal(row.casts, 16);
  close(row.simCasts, 20);
});

test('group noise averages the paired differences to you per iteration', () => {
  const you = [1000, 1100, 900, 1050];
  // Two top players whose sims move with yours plus a little of their own.
  const a = { onYourTime: you.map((v, i) => v + 100 + [1, -1, 0, 0][i]), own: you.map((v, i) => v + 150 + [0, 2, -2, 0][i]) };
  const b = { onYourTime: you.map((v, i) => v + 200 + [0, 0, 1, -1][i]), own: you.map((v, i) => v + 260 + [1, 0, 0, -1][i]) };
  const g = groupGapSe(you, [a, b])!;
  const se = (d: number[]) => {
    const m = d.reduce((s, x) => s + x, 0) / d.length;
    return Math.sqrt(d.reduce((s, x) => s + (x - m) ** 2, 0) / (d.length - 1)) / Math.sqrt(d.length);
  };
  close(g.gearSe, se(you.map((v, i) => (a.onYourTime[i] + b.onYourTime[i]) / 2 - v)));
  close(g.killSe, se(you.map((_, i) => (a.own[i] - a.onYourTime[i] + b.own[i] - b.onYourTime[i]) / 2)));
  close(g.playSe, se(you.map((v, i) => (a.own[i] + b.own[i]) / 2 - v)));
  // With more iterations of yours the group's stay paired with your first ones.
  const longer = groupGapSe([...you, 1020, 980], [a, b])!;
  close(longer.killSe, g.killSe);
  close(longer.gearSe, pairedSe([...you, 1020, 980], you.map((_, i) => (a.onYourTime[i] + b.onYourTime[i]) / 2))!);
  // A group sim with fewer than the others, or without its iterations: no group noise.
  assert.equal(groupGapSe(you, [a, { own: b.own.slice(1), onYourTime: b.onYourTime.slice(1) }]), undefined);
  assert.equal(groupGapSe(you, [a, { own: b.own }]), undefined);
});

test('a poison the log shows only as ticks (Deadly Poison) compares ticks; its applications do no damage', () => {
  // The sim applies Deadly Poison IV (landed hits without damage) and the damage is ticks; the log has only ticks.
  const sim = {
    actions: [{ id: { spellId: 11354 }, targets: [{ casts: 30, hits: 30, ticks: 28, damage: 2800, tickDamage: 2800 }] }],
    auras: [],
  } as unknown as SimPlayerMetrics;
  const raw = {
    fight: { durationSec: 40, casts: [] },
    outcomes: [{ name: 'Deadly Poison IV', total: 1400, landed: 0, ticks: 14, crits: 0, avoided: 0, normalAvg: 0, critAvg: 0 }],
  } as unknown as PlayerFightRaw;
  const row = abilityRows(raw, sim, 2, { abilities: [] } as unknown as Parameters<typeof abilityRows>[3]).find((r) => r.name === 'Deadly Poison IV')!;
  assert.equal(row.byHits, true);
  assert.equal(row.casts, 14);
  close(row.simCasts, 14);
});

test('a spell the log cast but the sim never did compares casts, not hits', () => {
  const sim = { actions: [{ id: { spellId: 11275 }, targets: [{ casts: 0, damage: 0 }] }], auras: [] } as unknown as SimPlayerMetrics;
  const raw = {
    fight: { durationSec: 40, casts: [{ name: 'Rupture', casts: 2 }] },
    outcomes: [{ name: 'Rupture', total: 1300, landed: 0, ticks: 8, crits: 0, avoided: 0, normalAvg: 0, critAvg: 0 }],
  } as unknown as PlayerFightRaw;
  const row = abilityRows(raw, sim, 2, { abilities: [] } as unknown as Parameters<typeof abilityRows>[3]).find((r) => r.name === 'Rupture')!;
  assert.equal(row.byHits, undefined);
  assert.equal(row.casts, 2);
  assert.equal(row.simCasts, 0);
});

test('a shorter sim is held against its twins in the longer one', () => {
  const sim = (values: number[], seeds?: [number, number][]) => ({ avg: 0, stdev: 0, values, ...(seeds ? { seeds } : {}) }) as unknown as SimDps;
  const long = [1000, 1400, 900, 1300, 1100, 700, 1250, 850];
  // Iterations 0-1 and 4-5 again, 50 DPS more each: exactly 50 apart, though the longer sim's average differs.
  const short = seededDelta(sim(long), sim([1050, 1450, 1150, 750], [[0, 2], [4, 2]]))!;
  close(short.dps, 50);
  close(seedSe([short.noise]), 0, 1e-6);
  // Of the same length it's the plain paired error.
  const other = long.map((v, i) => v + (i % 2 ? 12 : 8));
  const same = seededDelta(sim(long), sim(other))!;
  close(same.dps, 10);
  close(seedSe([same.noise]), pairedSe(long, other)!, 1e-6);
  assert.equal(seededDelta(sim(long), sim([1])), undefined);
});
