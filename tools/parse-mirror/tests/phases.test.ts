// What a boss's own buffs and the player's hits say about a kill: when it took more damage or none, a second boss next
// to it, and when the raid's totems were up.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAX_ADD_TARGETS, addLanes, addsOf } from '../server/analysis/adds.ts';
import { bossTurns, debuffsPerBoss, mainBossArmor, mainBossDebuffs, phaseTurns, secondBosses } from '../server/analysis/severalBosses.ts';
import { oldChiliDamage } from '../server/analysis/chili.ts';
import { enemiesHit } from '../server/analysis/enemies.ts';
import { BOSS_PHASES } from '../server/game.ts';
import { addsInPhases, bossBreaks, damageWindows, executeShare, lostControl } from '../server/analysis/phases.ts';
import { raidTotems, windfuryBands, windfuryUptime } from '../server/analysis/totems.ts';
import { debuffSets, detectedWithUptimes, forDamageOf, forTank } from '../server/sim/debuffSplit.ts';
import { buildEnvironment, windfuryShare, withTopRaidBuffs, withWindfuryUp } from '../server/sim/environment.ts';
import { groupGapSe } from '../server/sim/noise.ts';
import { addsAsIn, buildRequest, encounterOf, hitsAdds, onCurrentTarget } from '../server/sim/request.ts';
import { specs } from '../server/specs/index.ts';
import type { AuraUptime } from '../shared/types.ts';
import type { WclEvent, WclFight, WclFightsResponse } from '../server/wcl/types.ts';

const START = 1_000_000;
const BOSS = 50;
const ADD = 60;
const hit = (sec: number, targetID = BOSS, amount = 500): WclEvent => ({ type: 'damage', timestamp: START + sec * 1000, sourceID: 1, targetID, amount, ability: { guid: 1, name: 'Melee', type: 1 } });
const every = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const aura = (guid: number, ...bands: [number, number][]) => ({ guid, bands: bands.map(([a, b]) => ({ startTime: START + a * 1000, endTime: START + b * 1000 })) });
const spec = (className: string, specName: string) => specs.find((s) => s.className === className && s.specName === specName)!;

test('Nythus’s own buffs are its damage windows; another boss has none', () => {
  const auras = [aura(1270643, [56, 86]), aura(1270648, [86, 96]), aura(99, [0, 150])];
  assert.deepEqual(damageWindows(3348, auras, [], new Set([BOSS]), START, START + 150_000), [
    { name: 'Unstable Dream', from: 56, to: 86, multiplier: 1.15, speed: 1.2 },
    { name: 'Dreamless Waking', from: 86, to: 96, multiplier: 2 },
  ]);
  // A kill inside the window ends it.
  assert.equal(damageWindows(3348, auras, [], new Set([BOSS]), START, START + 90_000).at(-1)!.to, 90);
  assert.deepEqual(damageWindows(3337, auras, [], new Set([BOSS]), START, START + 150_000), []);
});

test('Gharalis can’t be damaged from the last real hit to Unstable Possession', () => {
  const hits = [...every(0, 60, 2).map((t) => hit(t)), hit(63, BOSS, 1), hit(65, BOSS, 1), ...every(64, 84, 2).map((t) => hit(t, ADD)), ...every(86, 150, 2).map((t) => hit(t))];
  const windows = (h: WclEvent[], to = 150) => damageWindows(3345, [aura(1287664, [85, to])], h, new Set([BOSS]), START, START + to * 1000).map((w) => [w.from, w.to, w.multiplier]);
  assert.deepEqual(windows(hits), [[60, 85, 0], [85, 150, 1.2]]);
  // Without the phase (a kill where the boss was hit right up to the buff) there's only the buff.
  assert.deepEqual(windows([...every(0, 150, 2).map((t) => hit(t))]), [[85, 150, 1.2]]);
  // A player who died long before says nothing about it.
  assert.deepEqual(windows(every(0, 20, 2).map((t) => hit(t))), [[85, 150, 1.2]]);
  // Immune again at the end: the buff's window stops where that starts.
  const again = [...hits.filter((e) => e.timestamp <= START + 130_000), hit(135, ADD), hit(140, ADD), hit(149, ADD)];
  assert.deepEqual(windows(again), [[60, 85, 0], [85, 130, 1.2], [130, 150, 0]]);
});

test('Gharalis and Kathris take turns: she is a second boss only while he is immune, and never an add', () => {
  const KATHRIS = 51;
  const windows = [{ name: 'Kathris is out', from: 46, to: 80, multiplier: 0 }, { name: 'Unstable Possession', from: 80, to: 120, multiplier: 1.2 }, { name: 'Kathris is out', from: 120, to: 150, multiplier: 0 }];
  // Hits on him while he's immune do 1 damage. She's there from 54 to 78 s and from 125 s; a stray hit on her in between counts for nothing.
  const hits = [...every(0, 46, 2).map((t) => hit(t)), hit(48, BOSS, 1), ...every(54, 78, 2).map((t) => hit(t, KATHRIS)), ...every(80, 120, 2).map((t) => hit(t)), hit(100, KATHRIS), ...every(125, 149, 2).map((t) => hit(t, KATHRIS))];
  const args = { damageEvents: hits, start: START, end: START + 150_000 };
  const turns = phaseTurns({ ...args, main: new Set([BOSS]), others: new Set([KATHRIS]), windows });
  assert.deepEqual(turns.map((t) => [(t.from - START) / 1000, (t.to - START) / 1000, t.bosses.length]), [[0, 54, 1], [54, 80, 2], [80, 125, 1], [125, 150, 2]]);
  const second = secondBosses({ ...args, bosses: new Set([BOSS, KATHRIS]), turns });
  assert.deepEqual(second, [{ name: 'Boss 2', boss: true, spawnSec: 54, diesSec: 80 }, { name: 'Boss 2', boss: true, spawnSec: 125 }]);
  // Without a hit on him, or without a phase, there's nothing to take turns with.
  assert.deepEqual(phaseTurns({ ...args, damageEvents: [hit(60, KATHRIS)], main: new Set([BOSS]), others: new Set([KATHRIS]), windows }), []);
  assert.equal(phaseTurns({ ...args, main: new Set([BOSS]), others: new Set([KATHRIS]), windows: [] }).length, 1);

  // In the gap she goes with the kill: only real adds are swapped for yours.
  const kill = (durationSec: number, secondBosses: object[], adds: object[] = []) => ({ fight: { durationSec }, secondBosses, adds }) as never;
  const inTurn = second.map((b) => ({ ...b, inTurn: true }));
  assert.equal(hitsAdds(kill(150, inTurn)), false);
  assert.equal(hitsAdds(kill(150, inTurn, [{ name: 'Imp', spawnSec: 1 }])), true);
  assert.deepEqual(addsAsIn(kill(150, inTurn), kill(75, [{ ...inTurn[0], spawnSec: 9 }], [{ name: 'Imp', spawnSec: 10 }])), [...inTurn, { name: 'Imp', spawnSec: 20 }]);
});

test('the execute phase goes by the boss’s health where it healed up again', () => {
  const hp = (...points: [number, number][]) => points.map(([t, pct]) => ({ t, pct, boss: 'b' }));
  // Down for good: the first Execute says it all.
  assert.equal(executeShare(hp([0, 100], [50, 50], [80, 19], [85, 15], [90, 10], [95, 5]), [], [], 100), undefined);
  // Under 20% for 10 s, back up for 50 s, under 20% again for the last 10 s: 20 of 100 s.
  const twice = hp([0, 100], ...every(5, 25, 5).map((t): [number, number] => [t, 60]), [30, 18], [35, 15], ...every(40, 85, 5).map((t): [number, number] => [t, 50]), [90, 15], [95, 5]);
  assert.equal(executeShare(twice, [], [], 100), 0.2);
  // Out of reach for the last 40 s: what counts then is the add, under 20% for its last 10.
  const add = hp(...every(60, 85, 5).map((t): [number, number] => [t, 70]), [90, 15], [95, 5]);
  assert.equal(executeShare(hp(...every(0, 55, 5).map((t): [number, number] => [t, 100 - t])), add, [{ name: 'x', from: 60, to: 100, multiplier: 0 }], 100), 0.1);
});

test('a second boss is a target while both were hit', () => {
  const both = [...every(0, 100, 2).map((t) => hit(t, 50)), ...every(20, 60, 2).map((t) => hit(t, 51))];
  const args = { bosses: new Set([50, 51, 52]), start: START, end: START + 100_000 };
  assert.deepEqual(secondBosses({ damageEvents: both, ...args }), [{ name: 'Boss 2', boss: true, spawnSec: 20, diesSec: 60 }]);
  // To the end of the kill: no death. One after the other: no second target.
  assert.deepEqual(secondBosses({ damageEvents: [...both, ...every(60, 99, 2).map((t) => hit(t, 51))], ...args }), [{ name: 'Boss 2', boss: true, spawnSec: 20 }]);
  assert.deepEqual(secondBosses({ damageEvents: [...every(0, 50, 2).map((t) => hit(t, 50)), ...every(51, 100, 2).map((t) => hit(t, 51))], ...args }), []);
  // A stray hit on a third one doesn't count, and neither do adds.
  assert.deepEqual(secondBosses({ damageEvents: [...both, hit(30, 52, 5), ...every(0, 100, 2).map((t) => hit(t, ADD))], ...args }).length, 1);
});

test('each of several bosses has its own armor and debuffs', () => {
  const [SUNDER, ELEMENTS] = [11597, 1311680];
  const args = { bosses: new Set([50, 51, 52]), start: START, end: START + 100_000 };
  const armored = (t: number, target: number, amount: number, armor: number) => ({ ...hit(t, target, amount), armor, resourceActor: 2 });
  const event = (t: number, type: string, targetID: number, guid: number) => ({ timestamp: START + t * 1000, type, targetID, ability: { guid, name: '' } }) as WclEvent;
  // 50 all kill, 51 next to it from 20 to 60 s with no armor debuffs, then 52 for the last seconds.
  const damageEvents = [...every(0, 100, 2).map((t) => armored(t, 50, 1000, 1481)), ...every(20, 60, 2).map((t) => armored(t, 51, 500, 3731)), ...every(80, 90, 2).map((t) => armored(t, 52, 900, 3022))];
  const debuffs = [event(5, 'applydebuff', 50, SUNDER), event(30, 'removedebuff', 51, ELEMENTS), event(35, 'applydebuff', 51, ELEMENTS), event(10, 'applydebuff', 51, SUNDER), event(25, 'removedebuff', 51, SUNDER)];
  const perBoss = debuffsPerBoss(debuffs, args.start, args.end);
  const turns = bossTurns({ damageEvents, ...args });
  assert.deepEqual(turns.map((t) => [(t.from - START) / 1000, (t.to - START) / 1000, t.bosses.map((b) => Number.parseInt(b, 10))]), [
    [0, 20, [50]], [20, 60, [50, 51]], [60, 80, [50]], [80, 90, [50, 52]], [90, 100, [50]],
  ]);
  // Both times are one target in the sim, with one armor between those of the two. Sunder was on for 5 of the 50 s.
  const [first, second] = secondBosses({ damageEvents, ...args, turns, perBoss });
  assert.deepEqual([first.spawnSec, first.diesSec, second.spawnSec, second.diesSec], [20, 60, 80, 90]);
  assert.deepEqual([first.debuffs, second.debuffs], [[ELEMENTS], [ELEMENTS]]);
  assert.ok(first.armor === second.armor && first.armor! > 3022 && first.armor! < 3731, `${first.armor}`);
  // Only what was on the first boss is the first one's.
  const main = mainBossDebuffs(turns, perBoss, args.start, args.end);
  assert.deepEqual(main.get(SUNDER), [[START + 5000, args.end]]);
  assert.deepEqual(main.get(ELEMENTS), []);
  // One after the other: the armor of both, by their time, and each one's debuffs in its own.
  const after = bossTurns({ damageEvents: [...every(0, 50, 2).map((t) => hit(t, 50)), ...every(50, 100, 2).map((t) => hit(t, 51))], ...args });
  assert.equal(mainBossArmor(after, (actor) => (actor === 50 ? 3022 : 3731)), 3377);
  assert.deepEqual(mainBossDebuffs(after, perBoss, args.start, args.end).get(ELEMENTS), [[START + 50_000, args.end]]);
});

test('Windfury Totem was up while the raid got its hits', () => {
  const swings = every(0, 200, 1);
  // The raid's hits stop at 50 s and never come back; the player keeps swinging.
  const early = every(2, 50, 3);
  assert.deepEqual(windfuryBands(early, early.slice(0, 5), swings, 200), [[0, 50]]);
  // All fight, with the odd pause.
  assert.deepEqual(windfuryBands(every(2, 198, 4), every(2, 198, 16), swings, 200), [[0, 200]]);
  // A gap in which nobody could hit the boss isn't the totem's fault.
  const pause = (ts: number[]) => ts.filter((t) => t < 80 || t > 120);
  assert.deepEqual(windfuryBands(pause(every(2, 198, 4)), pause(every(2, 198, 16)), pause(swings), 200), [[0, 200]]);
  // Everyone else got it, the player didn't after 60 s: out of its range.
  assert.deepEqual(windfuryBands(every(2, 198, 4), every(2, 58, 8), swings, 200), [[0, 58]]);
  // One or two hits are another totem's in passing.
  assert.deepEqual(windfuryBands([5, 9], [5, 9], swings, 200), []);
  assert.equal(windfuryUptime([], 0, 200), undefined);
  assert.equal(windfuryUptime([[0, 50]], 5, 200)!.uptimePct, 25);
});

test('a shaman’s casts show when the other totems were up', () => {
  const raid = (...shamans: number[]) => ({ friendlies: shamans.map((id) => ({ id, name: `Shaman ${id}`, icon: 'Shaman-Restoration', fights: [{ id: 5 }] })) }) as unknown as WclFightsResponse;
  const fight = { id: 5, start_time: START, end_time: START + 400_000 } as WclFight;
  const cast = (sec: number, name: string, sourceID = 2): WclEvent => ({ type: 'cast', timestamp: START + sec * 1000, sourceID, ability: { guid: 0, name } });
  const up = (events: WclEvent[], shamans = raid(2), windfury: [number, number][] = []) =>
    Object.fromEntries(raidTotems(shamans, fight, 1, events, windfury, { physical: true }).map((t) => [t.name, t.bands]));
  // Nothing in the log: assumed, all fight.
  assert.deepEqual(up([]), { 'Strength of Earth': [[0, 400]], 'Grace of Air': [[0, 400]] });
  // Earthbind takes Strength of Earth's place at 100 s, and only a new cast brings it back.
  assert.deepEqual(up([cast(100, 'Earthbind Totem'), cast(200, 'Strength of Earth Totem')])['Strength of Earth'], [[0, 100], [200, 400]]);
  // Set down at the pull: it wasn't there before, and stands 300 s.
  assert.deepEqual(up([cast(5, 'Strength of Earth Totem')])['Strength of Earth'], [[5, 305]]);
  // Dead shamans' totems go; so do recalled ones. The other shaman's stay.
  const died: WclEvent = { type: 'death', timestamp: START + 60_000, targetID: 2 };
  assert.deepEqual(up([cast(5, 'Strength of Earth Totem'), died])['Strength of Earth'], [[5, 60]]);
  assert.deepEqual(up([cast(5, 'Strength of Earth Totem'), cast(90, 'Totemic Recall')])['Strength of Earth'], [[5, 90]]);
  // Totemic Call only moves them.
  assert.deepEqual(up([cast(5, 'Strength of Earth Totem'), cast(90, 'Totemic Call')])['Strength of Earth'], [[5, 305]]);
  assert.deepEqual(up([cast(5, 'Strength of Earth Totem'), died], raid(2, 3))['Strength of Earth'], [[0, 400]]);
  // Windfury's hits with no cast behind them are the unknown air totem; with a cast, the other shaman's Grace of Air can be up.
  assert.equal(up([], raid(2), [[0, 400]])['Grace of Air'], undefined);
  assert.deepEqual(up([cast(3, 'Windfury Totem')], raid(2, 3), [[3, 300]])['Grace of Air'], [[0, 400]]);
});

const totem = (name: string, id: number, ...bands: [number, number][]): AuraUptime => ({ id, name, uses: 1, uptimePct: bands.reduce((s, [a, b]) => s + b - a, 0), bands, fromShaman: true });

test('a totem up for part of the kill is up in that share of the iterations', () => {
  const env = buildEnvironment([totem('Windfury Totem', 10614, [0, 30]), totem('Strength of Earth', 25362, [0, 60])], [], { durationSec: 100, weaponTotems: { windfury: 9, flametongue: 0, swings: 30 } });
  const sets = debuffSets(forDamageOf(spec('Warrior', 'Fury'), env), 100).map((s) => [Object.entries(s.raidBuffs ?? {}).map(([k, v]) => `${k}=${v}`).sort().join('+'), s.iterations]);
  assert.deepEqual(Object.fromEntries(sets), { '': 40, 'strengthOfEarthTotem=2': 30, 'strengthOfEarthTotem=2+windfuryTotem=true': 30 });
  assert.deepEqual(detectedWithUptimes(env), ['Windfury Totem (30% of the kill)', 'Strength of Earth Totem (60% of the kill)']);
  // Casters and tanks don't split by them: up 40% (30% for Strength of Earth) counts as up.
  for (const e of [forDamageOf(spec('Mage', 'Fire'), env), forTank(spec('Warrior', 'Fury'), env)]) assert.equal(debuffSets(e, 100).length, 1);
  assert.equal(env.raidBuffs.windfuryTotem, undefined);
  assert.equal(Math.round(windfuryShare(env) * 100), 30);
  assert.equal(windfuryShare(withWindfuryUp(env)), 1);
  assert.deepEqual(Object.keys(withWindfuryUp(env).partialBuffs!), ['strengthOfEarthTotem']);
  // The group had it all fight.
  const theirs = buildEnvironment([totem('Windfury Totem', 10614, [0, 100])], [], { durationSec: 100 });
  const topped = withTopRaidBuffs(env, [theirs, theirs, theirs]);
  assert.deepEqual(topped.added, ['Windfury Totem (30% → 100% of the kill)']);
  assert.equal(windfuryShare(topped.env), 1);
});

test('Onyxia’s fear is time the sims sit out, for as long as the log has it', () => {
  const debuff = (type: string, sec: number, targetID = 1, guid = 22686) => ({ type, timestamp: START + sec * 1000, sourceID: BOSS, targetID, ability: { guid, name: 'Bellowing Roar' } }) as WclEvent;
  const events = [
    debuff('applydebuff', 100),
    debuff('removedebuff', 103.5),
    // Someone else's, and another debuff.
    debuff('applydebuff', 120, 2),
    debuff('applydebuff', 130, 1, 99),
    // Dispelled at once; one they died in; one the kill ended in.
    debuff('applydebuff', 140),
    debuff('removedebuff', 140.7),
    debuff('applydebuff', 160),
    { type: 'death', timestamp: START + 162_000, targetID: 1 } as WclEvent,
    debuff('applydebuff', 198),
  ];
  const feared = lostControl(251084, events, 1, START, START + 200_000);
  assert.deepEqual(feared, [{ from: 100, to: 103.5 }, { from: 140, to: 140.7 }, { from: 160, to: 162 }, { from: 198, to: 200 }]);
  assert.deepEqual(lostControl(3348, events, 1, START, START + 200_000), []);
  // Asked for with the player's fears, and not past the end of a shorter sim.
  const hunter = spec('Hunter', 'Marksmanship');
  const player = { name: 'X', race: 'RaceOrc', gear: [], consumes: [], flags: {}, talents: '', specOptions: {}, aplFile: 'hunter-turret.apl.json', timing: { cooldowns: [] } } as never;
  const req = buildRequest({ spec: hunter, player, env: buildEnvironment([], [], { durationSec: 150 }), durationSec: 150, encounter: { id: 251084, name: 'Onyxia', feared }, iterations: 1 });
  const fears = (req.raid!.parties![0].players![0] as { loggedFears?: unknown }).loggedFears;
  assert.deepEqual(fears, [{ fromSec: 100, toSec: 103.5 }, { fromSec: 140, toSec: 140.7 }]);
  // What a boss kept everyone from doing holds the pet too.
  const { feared: both } = encounterOf({ fight: { encounter: { id: 3487, name: 'x' }, held: [{ from: 47, to: 53 }] }, feared: [{ from: 60, to: 62 }] } as never);
  assert.deepEqual(both, [{ from: 47, to: 53, all: true }, { from: 60, to: 62 }]);
});

test('an add that comes twice is there twice, and only while the boss isn’t', () => {
  const on = (sec: number) => ({ type: 'damage', timestamp: sec * 1000, sourceID: 1, targetID: 9, amount: 100, ability: { guid: 5, name: 'Shot' } }) as never;
  const { adds } = addsOf({ damageEvents: [50, 60, 70, 140, 150].map(on), deaths: [], bosses: new Set([8]), enemies: [{ id: 9, name: 'Kathris' }] as never, source: 1, start: 0, end: 152_000, totalDamage: 1000 });
  assert.deepEqual(adds, [{ name: 'Kathris', spawnSec: 50, diesSec: 71 }, { name: 'Kathris', spawnSec: 140 }]);
  // Whirlwinds kept hitting her from 30 to 120 s; the boss was out of reach from 45 to 80 s and from 130 s.
  const windows = [{ name: 'Immune', from: 45, to: 80, multiplier: 0 }, { name: 'More', from: 80, to: 130, multiplier: 1.2 }, { name: 'Immune', from: 130, to: 152, multiplier: 0 }];
  assert.deepEqual(addsInPhases([{ name: 'Kathris', spawnSec: 30, diesSec: 120 }, { name: 'Kathris', spawnSec: 140 }, { name: 'Imp', spawnSec: 90, diesSec: 100 }], windows, 152), [
    { name: 'Kathris', spawnSec: 44, diesSec: 80 },
    { name: 'Imp', spawnSec: 90, diesSec: 100 },
    { name: 'Kathris', spawnSec: 140 },
  ]);
  assert.deepEqual(addsInPhases([{ name: 'Imp', spawnSec: 90 }], [], 152), [{ name: 'Imp', spawnSec: 90 }]);
});

test('with a boss that goes away, a rotation checks its DoTs on the target it’s on', () => {
  const rotation = { list: [{ dotIsActive: { targetUnit: { type: 'Target' } } }, { dotIsActive: { targetUnit: { type: 'Target', index: 1 } } }] };
  assert.deepEqual(onCurrentTarget(rotation), { list: [{ dotIsActive: { targetUnit: { type: 'CurrentTarget' } } }, { dotIsActive: { targetUnit: { type: 'Target', index: 1 } } }] });
});

test('the boss’s phases go into the sims, tanks’ too, cut at the kill they are simmed on', () => {
  const player = { name: 'x', race: 'RaceOrc', gear: [], consumes: [], flags: {}, talents: '', specOptions: {}, aplFile: 'warrior-fury.apl.json', skipSpells: [], timing: { cooldowns: [] } } as never;
  const windows = [{ name: 'faster', from: 10, to: 40, multiplier: 1.15, speed: 1.2 }, { name: 'a', from: 50, to: 80, multiplier: 2 }, { name: 'b', from: 95, to: 99, multiplier: 0 }];
  const target = (extra = {}) => buildRequest({ spec: spec('Warrior', 'Fury'), player, env: buildEnvironment([], []), durationSec: 70, encounter: { id: 3348, name: 'Nythus', windows }, iterations: 1, ...extra }).encounter!.targets![0];
  assert.deepEqual(target().damageWindows, [{ fromSec: 10, toSec: 40, multiplier: 1.15, raidSpeed: 1.2 }, { fromSec: 50, toSec: 70, multiplier: 2 }]);
  assert.equal(target({ tank: { swingSpeed: 2, dualWield: false, minBaseDamage: 1 } }).damageWindows?.length, 2);
});

test('the steps between two players’ sims can have fewer iterations than their own', () => {
  const values = (n: number, add: number) => Array.from({ length: n }, (_, i) => 1000 + add + ((i * 37) % 50));
  const group = [
    { own: values(20, 5), onYourTime: values(10, 2), yourCooldowns: values(10, 6), yourBuffs: values(10, 3), yourAdds: values(10, 4) },
    { own: values(20, 9), onYourTime: values(10, 1), yourBuffs: values(10, 3) },
  ];
  const se = groupGapSe(values(40, 0), group)!;
  assert.ok(Object.values(se).every((v) => Number.isFinite(v)));
  // More iterations than their own sims, or not the same number for everyone, can't be paired.
  assert.equal(groupGapSe(values(40, 0), [{ ...group[0], onYourTime: values(9, 1) }, group[1]]), undefined);
});

test('adds that come after one another share a target, so late waves still fit', () => {
  const add = (spawnSec: number, diesSec?: number, more: { name?: string; boss?: true } = {}) => ({ name: 'Whelp', spawnSec, ...(diesSec === undefined ? {} : { diesSec }), ...more });
  const spawns = (adds: ReturnType<typeof add>[], apart?: Parameters<typeof addLanes>[1]) => addLanes(adds, apart).map((lane) => lane.map((a) => a.spawnSec));
  assert.deepEqual(spawns([add(30, 40), add(0, 20), add(10, 30)]), [[0, 30], [10]]);
  // One that lives to the end keeps its target, and a second boss never shares one with an add.
  assert.deepEqual(spawns([add(0), add(50, 60)]), [[0], [50]]);
  assert.deepEqual(spawns([add(0, 10, { name: 'Boss', boss: true }), add(20, 30)]), [[0], [20]]);
  assert.deepEqual(spawns([add(0, 10), add(20, 30)], (a) => String(a.spawnSec)), [[0], [20]]);
  // Four waves of 30 whelps: 120 adds on 30 targets. More at once than there are targets: the rest are left out.
  const waves = [0, 60, 120, 180].flatMap((t) => Array.from({ length: 30 }, () => add(t, t + 40)));
  assert.deepEqual([addLanes(waves).length, addLanes(waves).flat().length], [30, 120]);
  assert.equal(addLanes(Array.from({ length: 60 }, () => add(0, 10))).length, MAX_ADD_TARGETS);
});

test('two living adds with one number are told apart, a healed one isn’t', () => {
  const on = (sec: number, hitPoints: number, x: number, guid = 5) =>
    ({ type: 'damage', timestamp: sec * 1000, sourceID: 1, targetID: 9, targetInstance: 2, amount: 100, resourceActor: 2, hitPoints, maxHitPoints: 1000, x, y: 0, ability: { guid, name: 'Consecration' } }) as never;
  const death = (sec: number) => ({ type: 'death', timestamp: sec * 1000, targetID: 9, targetInstance: 2 }) as never;
  const ids = (events: never[], deaths: never[] = []) => { const of = enemiesHit(events, deaths); return events.map((e) => of.get(e)); };
  // One tick on both, then each by its health.
  assert.deepEqual(ids([on(1, 900, 0), on(1, 500, 400), on(2, 480, 0), on(2.5, 850, 400)]), ['9.2', '9.2#2', '9.2#2', '9.2']);
  // Full health again without a death: healed. Two hits of one swing's moment in one place: one enemy.
  assert.deepEqual(ids([on(1, 400, 0), on(5, 1000, 700), on(5, 900, 700)]), ['9.2', '9.2', '9.2']);
  // After its death it's another one, a killing blow and its death event being one death.
  assert.deepEqual(ids([on(1, 400, 0), on(5, 1000, 0)], [death(3)]), ['9.2', '9.2#2']);
  assert.deepEqual(ids([on(1, 400, 0), on(1, 300, 200), on(3, 0, 200), on(5, 390, 0)], [death(3.1)]), ['9.2', '9.2#2', '9.2#2', '9.2']);
  // In the sim it dies and comes back.
  const { adds } = addsOf({ damageEvents: [on(50, 400, 0), on(60, 100, 0), on(64, 1000, 0), on(70, 700, 0)], deaths: [death(60.4)], bosses: new Set([8]), enemies: [{ id: 9, name: 'Treant' }] as never, source: 1, start: 0, end: 152_000, totalDamage: 1000 });
  assert.deepEqual(adds, [{ name: 'Treant', spawnSec: 50, diesSec: 60.4 }, { name: 'Treant', spawnSec: 64, diesSec: 71 }]);
});

test('Dragonbreath Chili of before its hotfix is known by its hits', () => {
  const bite = (amount: number, more: object = {}) => ({ type: 'damage', timestamp: 0, sourceID: 1, targetID: 9, amount, hitType: 1, ability: { guid: 15851, name: 'Dragonbreath Chili' }, ...more }) as never;
  assert.equal(oldChiliDamage([bite(65), bite(75), bite(120, { hitType: 2 })], 1), 0);
  assert.equal(oldChiliDamage([bite(700), bite(700)], 1), 1400 - 140);
  assert.equal(oldChiliDamage([bite(700, { sourceID: 2 })], 1), 0);
});

test('what a boss forces on everyone is sat out, for as long as the others did', () => {
  const hp = [{ t: 0, boss: 'Sonya', pct: 100 }, { t: 40, boss: 'Sonya', pct: 74.5 }, { t: 80, boss: 'Sonya', pct: 49 }, { t: 120, boss: 'Sonya', pct: 24 }];
  const gaps = [{ start: 42, duration: 10, sharedSec: 7 }, { start: 82, duration: 6, sharedSec: 0 }, { start: 100, duration: 0 + 5, sharedSec: 5 }, { start: 20, duration: 8, sharedSec: 8 }, { start: 125, duration: 4, sharedSec: 9 }];
  // Hers come at 75, 50 and 25% health. One nobody else had stays the player's own, and so does one at another time.
  assert.deepEqual(bossBreaks(3490, gaps, hp, 160), [{ from: 42, to: 49 }, { from: 100, to: 105 }, { from: 125, to: 129 }]);
  // Del'lynar's go by the clock, and her last one lasts to the end of the kill.
  assert.deepEqual(bossBreaks(3487, [{ start: 47, duration: 8, sharedSec: 6 }, { start: 80, duration: 5, sharedSec: 5 }, { start: 151, duration: 9, sharedSec: 9 }], [], 160), [{ from: 47, to: 53 }, { from: 151, to: 160 }]);
  assert.deepEqual(bossBreaks(3348, gaps, hp, 160), []);
});

test('hits on Sonya count for nothing while her Avatar is out', () => {
  assert.deepEqual(BOSS_PHASES[3490].buffs.map((b) => [b.id, b.multiplier]), [[1292836, 0]]);
});

test('adds are known by NPC ID: caster armor for the casters, and mounts in any language', () => {
  const player = { name: 'x', race: 'RaceOrc', gear: [], consumes: [], flags: {}, talents: '', specOptions: {}, aplFile: 'warrior-fury.apl.json', skipSpells: [], timing: { cooldowns: [] } } as never;
  const adds = [{ name: 'Охотница', npc: 254160, spawnSec: 5, diesSec: 20 }, { name: 'Treant', npc: 1, spawnSec: 21, diesSec: 40 }, { name: 'Blackthorne Huntress', spawnSec: 41 }];
  const targets = buildRequest({ spec: spec('Warrior', 'Fury'), player, env: buildEnvironment([], []), durationSec: 70, encounter: { id: 3485, name: 'x', adds }, iterations: 1 }).encounter!.targets!.slice(1) as { name: string; stats: number[]; mounted?: boolean }[];
  assert.deepEqual(targets.map((t) => [t.name, t.stats[27], !!t.mounted]), [['Охотница', 3022, true], ['Treant', 3566, false], ['Blackthorne Huntress', 3566, true]]);
});
