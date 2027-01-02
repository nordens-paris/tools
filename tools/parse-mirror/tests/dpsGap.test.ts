import assert from 'node:assert/strict';
import { test } from 'node:test';

import { biggestAbilityGap, changesNothing, gapNoise, gapParts, luckVerdict, playByAbility, poorFit, simScale } from '../shared/dpsGap.ts';
import type { SimPlayerResult } from '../shared/types.ts';

const player = (rank: number | undefined, actualDps: number, simDps: number, luckDps: number, simDpsOnYourTime = simDps) =>
  ({ name: `p${rank ?? 'you'}`, rank, actualDps, simDps, simDpsOnYourTime, luck: { luckDps } }) as SimPlayerResult;

test('the four parts add up to the real difference', () => {
  const you = player(undefined, 1400, 1500, -20);
  const rows = [you, player(1, 1900, 1700, 120, 1650), player(2, 1750, 1600, 60, 1580), player(3, 1800, 1750, 90, 1700)];
  const k = simScale(rows);
  for (const e of rows.filter((r) => r.rank)) {
    const sum = Object.values(gapParts(e, you, k)).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(sum - (e.actualDps - you.actualDps)) < 1e-9);
  }
});

test('gear is split from raid buffs, and kill length from adds, when the sims in between are there', () => {
  const you = player(undefined, 1000, 1000, 0);
  // 1500 in their own sim: +70 gear, +30 when they used their cooldowns, +50 their raid, +20 their kill's length, +330 the adds they hit.
  const them = { ...player(1, 1500, 1500, 0, 1150), simDpsYourCooldowns: 1070, simDpsYourBuffs: 1100, simDpsYourAdds: 1170 };
  const { gear, cooldowns, buffs, kill, adds, play } = gapParts(them, you, 1);
  assert.deepEqual([gear, cooldowns, buffs, kill, adds, play], [70, 30, 50, 20, 330, 0]);
  // Without them (no adds on either kill), each step stays with the one before.
  const bare = gapParts(player(1, 1500, 1500, 0, 1150), you, 1);
  assert.deepEqual([bare.gear, bare.cooldowns, bare.buffs, bare.kill, bare.adds], [150, 0, 0, 350, 0]);
});

test('luck is normal within the player’s own chance range, not a fixed share', () => {
  const luck = (luckDps: number, critSeDps?: number, avoidSeDps?: number) => luckVerdict({ luckDps, luckPct: luckDps / 10, critSeDps, avoidSeDps });
  // 1000 DPS: ±59 by chance alone (1.96 × 30), so 5% is normal and 6% isn't.
  assert.deepEqual([luck(50, 30), luck(60, 30), luck(-60, 30)], ['normal', 'lucky', 'unlucky']);
  // Misses widen the range, and a steady spec has a narrow one.
  assert.deepEqual([luck(60, 30, 10), luck(25, 10)], ['normal', 'lucky']);
  // Without a range it's 3%.
  assert.deepEqual([luck(29), luck(31), luck(-31)], ['normal', 'lucky', 'unlucky']);
});

test('a sim scale far from 100% is a poor fit, but not one from too few players', () => {
  const group = (share: number, n = 3) => [player(undefined, 1000, 1000, 0), ...Array.from({ length: n }, (_, i) => player(i + 1, 2000 * share, 2000, 0))];
  assert.deepEqual([0.8, 0.9, 1.1].map((s) => poorFit(group(s))), [0.8, undefined, undefined]);
  assert.equal(poorFit(group(1.2)), 1.2);
  assert.equal(poorFit(group(0.5, 2)), undefined);
});

test('time dead is a part of its own, not play', () => {
  // Everyone plays exactly to their setup, and you were dead for what is 600 of your sim's 1500 DPS.
  const dead = (p: SimPlayerResult, deadSimDps: number, deadSec = 48) => ({ ...p, durationSec: 120, deadSec, deadSimDps });
  const you = dead(player(undefined, 900, 1500, 0), 600);
  const rows = [you, player(1, 1800, 1800, 0, 1700), player(2, 1700, 1700, 0), dead(player(3, 1500, 1600, 0), 100)];
  assert.equal(simScale(rows), 1);
  const [first, , third] = rows.filter((r) => r.rank).map((e) => gapParts(e, you, 1));
  assert.deepEqual(first, { gear: 200, cooldowns: 0, buffs: 0, kill: 100, adds: 0, hits: 0, dead: 600, play: 0, luck: 0 });
  // They died too: only the difference is time dead, and the parts still add up.
  assert.deepEqual(third, { gear: 100, cooldowns: 0, buffs: 0, kill: 0, adds: 0, hits: 0, dead: 500, play: 0, luck: 0 });
  assert.equal(Object.values(third).reduce((s, v) => s + v, 0), 1500 - 900);
  assert.equal(gapNoise([player(undefined, 1, 1, 0), ...rows.slice(1, 3)], player(undefined, 1, 1, 0)).parts.dead.se, 0);
  // Play by ability: casts per minute of the 72 s alive, on both sides.
  const cast = { ...you, abilities: [{ name: 'Bloodthirst', realDps: 900, simDps: 900, casts: 12, simCasts: 12, luckDps: 0 }] };
  const row = playByAbility([cast, ...rows.slice(1)], cast, 1)!.rows[0];
  assert.deepEqual([row.perMinute, row.simPerMinute, row.play], [10, 10, 0]);
});

test('a sim that reads high for everyone is not play', () => {
  // Everyone plays exactly to their setup, and the sim says 5% more than anyone can do.
  const at = (rank: number | undefined, real: number, luck: number) => player(rank, real + luck, real / 0.95, luck);
  const you = at(undefined, 1400, 0);
  const rows = [you, at(1, 1800, 100), at(2, 1700, 50), at(3, 1650, 80)];
  const k = simScale(rows);
  assert.ok(Math.abs(k - 0.95) < 1e-9);
  for (const e of rows.filter((r) => r.rank)) assert.ok(Math.abs(gapParts(e, you, k).play) < 1e-9);
});

test('a player whose sim misses a weapon stays out of the scale', () => {
  const you = player(undefined, 1400, 1500, 0);
  const rows = [you, player(1, 1800, 1800, 0), player(2, 1700, 1700, 0), player(3, 1650, 1650, 0)];
  // Simmed without a main hand: 868 real out of a 356 sim.
  const partial = { ...player(4, 868, 356, 0), partialSim: true as const };
  assert.equal(simScale([...rows, partial]), 1);
  assert.equal(gapNoise([...rows, partial], you).parts.gear.se, gapNoise(rows, you).parts.gear.se);
});

test('casts missing for want of procs are luck, on that spell and the one cast in its place', () => {
  // The sim: 4 Shadow Bolts of 20 DPS each and 10 Wracks of 30. One proc of four came: three bolts fewer, and 1.5 Wracks more, 15 DPS lost.
  const abilities = [
    { name: 'Shadow Bolt', realDps: 20, simDps: 80, casts: 1, simCasts: 4, luckDps: 0, proc: 'Shadow Trance', procCasts: -3 },
    { name: 'Wrack', realDps: 345, simDps: 300, casts: 11.5, simCasts: 10, luckDps: 0, procCasts: 1.5 },
  ];
  const you = { ...player(undefined, 365, 380, -15), durationSec: 60, abilities };
  const t = playByAbility([you], you, 1)!;
  for (const row of t.rows) {
    for (const v of [row.play, row.castsPart!, row.perCastPart!]) assert.ok(Math.abs(v) < 1e-9, row.name);
    assert.deepEqual([row.castsPct, row.perCastPct], [1, 1]);
  }
  assert.deepEqual(t.rows.map((r) => r.luckDps).sort((a, b) => a - b), [-60, 45]);
  assert.ok(Math.abs(t.total.play) < 1e-9);
});

test('no top players leaves the sim unscaled', () => {
  assert.equal(simScale([player(undefined, 1400, 1500, 0)]), 1);
});

const withAbilities = (p: SimPlayerResult, abilities: NonNullable<SimPlayerResult['abilities']>, durationSec = 120) => ({ ...p, durationSec, abilities });

test('play by ability and the other row add up to the Play tile', () => {
  const you = withAbilities(player(undefined, 1400, 1500, -20), [
    { name: 'Shadow Bolt', realDps: 1100, simDps: 1200, casts: 50, simCasts: 55, luckDps: -15 },
    { name: 'Corruption', realDps: 200, simDps: 210, casts: 6, simCasts: 6, luckDps: 0 },
    { name: 'Tiny', realDps: 5, simDps: 5, casts: 1, simCasts: 1, luckDps: 0 },
  ]);
  const top = [
    withAbilities(player(1, 1900, 1700, 120, 1650), [
      { name: 'Shadow Bolt', realDps: 1500, simDps: 1350, casts: 70, simCasts: 66, luckDps: 100 },
      { name: 'Curse of Doom', realDps: 300, simDps: 250, casts: 2, simCasts: 2, luckDps: 0 },
    ]),
    withAbilities(player(2, 1750, 1600, 60, 1580), [{ name: 'Shadow Bolt', realDps: 1400, simDps: 1300, casts: 64, simCasts: 62, luckDps: 50 }]),
  ];
  const rows = [you, ...top];
  const k = simScale(rows);
  const t = playByAbility(rows, you, k)!;
  const tilePlay = top.reduce((s, e) => s + gapParts(e, you, k).play, 0) / top.length;
  const sum = t.rows.reduce((s, r) => s + r.gap, 0) + t.other.gap;
  assert.ok(Math.abs(sum - tilePlay) < 1e-9);
  assert.ok(Math.abs(t.total.gap - tilePlay) < 1e-9);
  // Under 2% of everyone's DPS: folded into other.
  assert.ok(!t.rows.some((r) => r.name === 'Tiny'));
  assert.deepEqual(t.other.names, ['Tiny']);
  // Your casts part and per-cast part add up to your real − luck − sim on the ability.
  for (const r of t.rows.filter((x) => x.castsPart !== undefined)) assert.ok(Math.abs(r.castsPart! + r.perCastPart! - (r.realDps - r.luckDps - r.simDps)) < 1e-9);
  // Curse of Doom: only one top player used it, so the group's average play on it is half theirs.
  // Their 20 DPS of luck not on any ability is shared out by damage: 300 of 1800.
  const cod = t.rows.find((r) => r.name === 'Curse of Doom')!;
  assert.ok(Math.abs(cod.groupPlay - (300 - (20 * 300) / 1800 - k * 250) / 2) < 1e-9);
  assert.equal(cod.castsPart, undefined);
  // Shares of the sim: only that player's, since your sim doesn't use it.
  assert.equal(cod.castsPct, undefined);
  assert.equal(cod.groupCastsPct, 1);
});

test('a cast that matches the sim is no play, and knock-on and proc luck comes off the abilities', () => {
  // Everything is on the two abilities; 60 of the 100 DPS luck is procs and knock-on, not direct.
  const you = withAbilities(player(undefined, 2600, 2400, 100), [
    { name: 'Shadow Bolt', realDps: 2500, simDps: 2290, casts: 48, simCasts: 48, luckDps: 40 },
    { name: 'Curse of Doom', realDps: 100, simDps: 110, casts: 1, simCasts: 1, luckDps: 0 },
  ]);
  const top = withAbilities(player(1, 3000, 2900, 200), [{ name: 'Shadow Bolt', realDps: 3000, simDps: 2900, casts: 60, simCasts: 60, luckDps: 200 }]);
  const rows = [you, top];
  // One player is too few to scale the sim by (simScale gives 1); a scale below 1 shows casts don't use it.
  const k = 0.95;
  const t = playByAbility(rows, you, k)!;
  const sb = t.rows.find((r) => r.name === 'Shadow Bolt')!;
  const cod = t.rows.find((r) => r.name === 'Curse of Doom')!;
  // 2500 / 2600 of the 60 spread luck lands on Shadow Bolt.
  assert.ok(Math.abs(sb.luckDps - (40 + (60 * 2500) / 2600)) < 1e-9);
  // One cast against the sim's one: nothing from casts, despite k, and 100% of the sim's casts.
  assert.equal(cod.castsPart, 0);
  assert.equal(cod.castsPct, 1);
  assert.ok(Math.abs(cod.perCastPct! - (100 - (60 * 100) / 2600) / 110) < 1e-9);
  assert.ok(Math.abs(sb.perCastPct! - (2500 - sb.luckDps) / 2290) < 1e-9);
  // Overall: casts × per cast = real − luck over the sim, on the abilities the sim uses.
  const o = t.overall;
  assert.ok(Math.abs(o.casts.you! - 1) < 1e-9);
  assert.ok(Math.abs(o.casts.you! * o.perCast.you! - (2600 - 100) / 2400) < 1e-9);
  assert.deepEqual(o.perCast.range, [o.perCast.group, o.perCast.group]);
  // All luck is on the abilities, so other is empty.
  assert.ok(Math.abs(t.other.play) < 1e-9);
});

test('the gap noise is only what is measured with noise: the sims and the luck estimates', () => {
  const luck = (luckDps: number, estimateSeDps: number) => ({ luckDps, estimateSeDps }) as SimPlayerResult['luck'];
  const you = { ...player(undefined, 1400, 1500, -20), luck: luck(-20, 4), noise: { simSe: 3, gearSe: 0, killSe: 0 } };
  const same = [1, 2, 3, 4].map((r) => ({ ...player(r, 1800, 1700, 50, 1650), luck: luck(50, 3), noise: { simSe: 3, gearSe: 1, killSe: 2 } }));
  const k = simScale([you, ...same]);
  // Without the server's group noise: the conservative bound from each player's standard errors.
  const bound = gapNoise([you, ...same], you);
  assert.ok(Math.abs(bound.parts.gear.se - k * 1) < 1e-9);
  assert.ok(Math.abs(bound.parts.kill.se - k * 2) < 1e-9);
  assert.ok(Math.abs(bound.parts.luck.se - 5) < 1e-9);
  assert.ok(Math.abs(bound.parts.play.se - Math.hypot(k * 6, 5)) < 1e-9);
  // With it, that's used instead.
  const exact = { ...you, noise: { ...you.noise, group: { gearSe: 0.5, killSe: 0.7, playSe: 2 } } };
  const n = gapNoise([exact, ...same], exact);
  assert.ok(Math.abs(n.parts.gear.se - k * 0.5) < 1e-9);
  assert.ok(Math.abs(n.parts.play.se - Math.hypot(k * 2, 5)) < 1e-9);
  // Top players who differ a lot from each other don't widen it: they are the comparison.
  const spread = [1, 2, 3, 4].map((r) => ({ ...player(r, 1600 + r * 100, 1700, r * 30, 1650), luck: luck(r * 30, 3), noise: { simSe: 3, gearSe: 1, killSe: 2 } }));
  assert.ok(Math.abs(gapNoise([you, ...spread], you).parts.luck.se - 5) < 1e-9);
});

test('the biggest ability gap says why only when that part matters', () => {
  const row = { name: 'Heroic Strike', realDps: 0, simDps: 0, luckDps: 0, play: 0, groupPlay: 200, gap: 200 };
  const you = player(undefined, 3000, 3000, 0);
  const t = (r: object) => ({ overall: { casts: {}, perCast: {} }, rows: [{ ...row, ...r }], other: { play: 0, groupPlay: 0, gap: 0, names: [] }, total: { play: 0, groupPlay: 0, gap: 0 } });
  assert.equal(biggestAbilityGap(t({ castsPart: -120, perCastPart: -10 }), you)?.reason, 'casts');
  assert.equal(biggestAbilityGap(t({ castsPart: 20, perCastPart: -80 }), you)?.reason, 'perCast');
  // A 1 DPS per-cast loss doesn't explain a 200 DPS gap.
  assert.equal(biggestAbilityGap(t({ castsPart: 20, perCastPart: -1 }), you)?.reason, 'group');
  // Under 3% of your DPS: no finding.
  assert.equal(biggestAbilityGap(t({ gap: 50 }), you), undefined);
});

test('the sim is only scaled with three players or more', () => {
  const you = player(undefined, 1000, 1000, 0);
  const two = [you, player(1, 900, 1000, 0), player(2, 900, 1000, 0)];
  assert.equal(simScale(two), 1);
  assert.ok(Math.abs(simScale([...two, player(3, 900, 1000, 0)]) - 0.9) < 1e-9);
});

test('a what-if changes nothing inside the noise, or when it shows as ±0', () => {
  assert.equal(changesNothing({ deltaVsBaseline: 3, deltaSe: 2 }), true);
  assert.equal(changesNothing({ deltaVsBaseline: -3, deltaSe: 2 }), true);
  assert.equal(changesNothing({ deltaVsBaseline: 5, deltaSe: 2 }), false);
  assert.equal(changesNothing({ deltaVsBaseline: 0.4 }), true);
  assert.equal(changesNothing({ deltaVsBaseline: -6 }), false);
});
