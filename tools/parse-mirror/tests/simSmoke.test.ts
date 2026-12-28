// Runs the built WoWSims Forever WebAssembly in Node, as the browser worker does (web/public/sim/worker.js), on a
// real Fury request (Jace Wayne on General Drakkisath, from scripts/dev/sim-one.ts). npm run update-wowsims runs
// this after every build: a sim release that renames a request field or breaks the wasm fails here, not in a
// visitor's browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';

import { buildEnvironment } from '../server/sim/environment.ts';
import { simRatesByName } from '../server/sim/luck.ts';
import { buildRequest } from '../server/sim/request.ts';
import { specs } from '../server/specs/index.ts';

const CONSECRATION = 20924;

const g = globalThis as unknown as { Go: new () => { importObject: WebAssembly.Imports; run(i: WebAssembly.Instance): Promise<void> }; wasmready?: () => void; raidSimJson?: (req: string) => string | null };

async function loadSim() {
  vm.runInThisContext(readFileSync('web/public/sim/wasm_exec.js', 'utf8'));
  const ready = new Promise<void>((resolve) => (g.wasmready = resolve));
  const go = new g.Go();
  const { instance } = await WebAssembly.instantiate(gunzipSync(readFileSync('web/public/sim/wowsim.wasm.gz')), go.importObject);
  void go.run(instance);
  await ready;
  return g.raidSimJson!;
}

const request = JSON.parse(readFileSync('tests/fixtures/fury-request.json', 'utf8'));

test('the WebAssembly sim runs a Fury request', async () => {
  const sim = await loadSim();
  const raw = sim(JSON.stringify(request));
  assert.ok(raw, 'raidSimJson returned nothing: the request no longer parses');
  const out = JSON.parse(raw);
  assert.equal(out.error?.message, undefined);
  const player = out.raidMetrics.parties[0].players[0];
  assert.ok(player.dps.avg > 300 && player.dps.avg < 3000, `DPS ${player.dps.avg}`);
  // The rotation still casts the core abilities (an APL whose spell IDs changed casts nothing).
  const casts = (id: number) => (player.actions ?? []).filter((a: { id: { spellId?: number } }) => a.id.spellId === id).reduce((s: number, a: { targets: { casts?: number }[] }) => s + a.targets.reduce((t, x) => t + (x.casts ?? 0), 0), 0);
  assert.ok(casts(23894) > 0, 'no Bloodthirst');
  assert.ok(casts(1680) > 0, 'no Whirlwind');
});

test('an unknown request field is reported, not silently dropped', async () => {
  const sim = await loadSim();
  const raw = sim(JSON.stringify({ ...request, notAField: 1 }));
  // The error-text patch (wowsims-patches) returns the parse error; without it the sim returns null.
  const out = raw ? JSON.parse(raw) : undefined;
  assert.match(out?.error?.message ?? '', /notAField|unknown field/i);
});

test('timed adds (wowsims-patches/timed-adds.patch) come and go at their times and take damage', async () => {
  const sim = await loadSim();
  const boss = request.encounter.targets[0];
  // Two adds from 10 s to 25 s: Whirlwind hits them while they're up, and the sim's damage goes up.
  const add = (spawn: number, dies: number) => ({
    id: 99990,
    name: 'Add',
    level: boss.level,
    mobType: boss.mobType,
    stats: boss.stats,
    disabledAtStart: true,
    targetInputs: [
      { inputType: 'Number', label: 'Spawns at', numberValue: spawn },
      { inputType: 'Number', label: 'Dies at', numberValue: dies },
    ],
  });
  const withAdds = { ...request, encounter: { ...request.encounter, targets: [boss, add(10, 25), add(10, 25)] } };
  const run = (req: unknown) => {
    const out = JSON.parse(sim(JSON.stringify(req))!);
    assert.equal(out.error?.message, undefined);
    return out.raidMetrics.parties[0].players[0];
  };
  const alone = run(request);
  const player = run(withAdds);
  const onAdds = (player.actions ?? []).reduce(
    (s: number, a: { targets: { unitIndex?: number; damage?: number }[] }) => s + a.targets.filter((t) => (t.unitIndex ?? 0) > 0).reduce((x, t) => x + (t.damage ?? 0), 0),
    0,
  );
  assert.ok(onAdds > 0, 'no damage on the adds');
  assert.ok(player.dps.avg > alone.dps.avg, `${player.dps.avg} with adds vs ${alone.dps.avg} without`);
  // Adds that never spawn inside the fight take nothing.
  const late = run({ ...request, encounter: { ...request.encounter, targets: [boss, add(500, 600)] } });
  assert.ok(Math.abs(late.dps.avg - alone.dps.avg) < 1, `${late.dps.avg} with an add after the fight vs ${alone.dps.avg}`);
});

test('logged hits (wowsims-patches/logged-hits.patch) give their rage and Enrage, and nothing else', async () => {
  const sim = await loadSim();
  const run = (loggedHits?: object[]) => {
    const [party, ...parties] = request.raid.parties;
    const [player, ...players] = party.players;
    const req = { ...request, raid: { ...request.raid, parties: [{ ...party, players: [{ ...player, ...(loggedHits ? { loggedHits } : {}) }, ...players] }, ...parties] } };
    const out = JSON.parse(sim(JSON.stringify(req))!);
    assert.equal(out.error?.message, undefined);
    const got = out.raidMetrics.parties[0].players[0];
    type Metric = { id: { spellId?: number; otherId?: string }; type?: string; gain?: number; uptimeSecondsAvg?: number };
    const iterations = request.simOptions.iterations;
    return {
      dps: got.dps.avg as number,
      rage: (got.resources as Metric[]).filter((r) => r.type === 'ResourceTypeRage' && r.id.otherId === 'OtherActionDamageTaken').reduce((s, r) => s + r.gain!, 0) / iterations,
      enrage: (got.auras as Metric[]).find((a) => a.id.spellId === 12880)?.uptimeSecondsAvg ?? 0,
    };
  };
  const alone = run();
  const rage = Array.from({ length: 20 }, (_, i) => ({ atSec: 2 + i, rage: 6 }));
  const fed = run(rage);
  assert.ok(Math.abs(fed.rage - alone.rage - 120) < 0.01, `${fed.rage} rage with 120 logged, ${alone.rage} without`);
  assert.ok(fed.dps > alone.dps, `${fed.dps} with rage from hits, ${alone.dps} without`);
  assert.ok(Math.abs(fed.enrage - alone.enrage) < 0.01, 'rage alone starts no Enrage');
  // Up for as long as in the log, also longer than one Enrage lasts, and a crit's does more.
  const enraged = run([{ atSec: 5, enrageSec: 20 }]);
  const crit = run([{ atSec: 5, enrageSec: 20, enrageCrit: true }]);
  assert.ok(Math.abs(enraged.enrage - alone.enrage - 20) < 0.1, `Enrage up ${enraged.enrage} s, ${alone.enrage} without`);
  assert.ok(crit.dps > enraged.dps && enraged.dps > alone.dps, `${crit.dps}, ${enraged.dps}, ${alone.dps}`);
});

test('logged fears (wowsims-patches/logged-fears.patch) keep the player from acting for as long as they last', async () => {
  const sim = await loadSim();
  // Only swings: Death Wish, Recklessness and Berserker Rage make a warrior immune, here as in the game.
  const swings = [{ action: { waitUntil: { condition: { const: { val: 'false' } } } } }];
  const immune = [{ action: { autocastOtherCooldowns: {} } }];
  const run = (priorityList: object[], loggedFears?: object[]) => {
    const [party, ...parties] = request.raid.parties;
    const [player, ...players] = party.players;
    const rotation = { type: 'TypeAPL', priorityList };
    const req = { ...request, raid: { ...request.raid, parties: [{ ...party, players: [{ ...player, rotation, ...(loggedFears ? { loggedFears } : {}) }, ...players] }, ...parties] } };
    const out = JSON.parse(sim(JSON.stringify(req))!);
    assert.equal(out.error?.message, undefined);
    return out.raidMetrics.parties[0].players[0].dps.avg as number;
  };
  const fears = [{ fromSec: 10, toSec: 15 }, { fromSec: 20, toSec: 25 }];
  const alone = run(swings);
  const share = 10 / request.encounter.duration;
  const lost = 1 - run(swings, fears) / alone;
  assert.ok(lost > share * 0.6 && lost < share * 1.4, `10 s of fear cost ${(lost * 100).toFixed(1)}% of the DPS, ${(share * 100).toFixed(1)}% of the time`);
  assert.equal(run(swings, []), alone);
  assert.equal(run(immune, fears), run(immune));
  // One that held everyone is no fear: being immune to those doesn't help.
  const held = fears.map((f) => ({ ...f, holdsAll: true }));
  assert.ok(run(immune, held) < run(immune) * 0.97);
});

test('logged Sunders (wowsims-patches/logged-sunders.patch) land when they did and run out', async () => {
  const sim = await loadSim();
  // Without the player's own abilities: only swings, and what the raid brings.
  const run = (debuffs: object) => {
    const [party, ...parties] = request.raid.parties;
    const [player, ...players] = party.players;
    const rotation = { type: 'TypeAPL', priorityList: [{ action: { autocastOtherCooldowns: {} } }] };
    const req = { ...request, raid: { ...request.raid, debuffs, parties: [{ ...party, players: [{ ...player, rotation }, ...players] }, ...parties] } };
    const out = JSON.parse(sim(JSON.stringify(req))!);
    assert.equal(out.error?.message, undefined);
    const sunder = out.encounterMetrics.targets[0].auras.find((a: { id: { spellId?: number } }) => a.id.spellId === 11597);
    return { dps: out.raidMetrics.parties[0].players[0].dps.avg as number, up: (sunder?.uptimeSecondsAvg ?? 0) as number };
  };
  const [none, two, five, all] = [run({}), run({ sunderArmor: true, loggedSunders: [2, 10] }), run({ sunderArmor: true, loggedSunders: [2, 2, 2, 2, 10] }), run({ sunderArmor: true })];
  assert.equal(none.up, 0);
  // From 2 s to 30 s after the last one.
  assert.ok(Math.abs(two.up - 38) < 0.1 && Math.abs(five.up - 38) < 0.1, `${two.up} s, ${five.up} s`);
  assert.ok(none.dps < two.dps && two.dps < five.dps && five.dps < all.dps, [none, two, five, all].map((r) => r.dps).join(', '));
});

test("the worker's upload stays small with many adds and keeps every ability's totals", async () => {
  const sim = await loadSim();
  const boss = request.encounter.targets[0];
  const add = (i: number) => ({
    id: 99990,
    name: 'Add',
    level: boss.level,
    mobType: boss.mobType,
    stats: boss.stats,
    disabledAtStart: true,
    targetInputs: [
      { inputType: 'Number', label: 'Spawns at', numberValue: 5 + i },
      { inputType: 'Number', label: 'Dies at', numberValue: 25 + i },
    ],
  });
  // MAX_ADD_TARGETS adds: a row per ability and add was 0.7 MB for Fury and 2.3 MB for Retribution, over the server's 1 MB.
  const targets = [boss, ...Array.from({ length: 40 }, (_, i) => add(i))];
  const out = JSON.parse(sim(JSON.stringify({ ...request, encounter: { ...request.encounter, targets }, simOptions: { ...request.simOptions, iterations: 50 } }))!);
  assert.equal(out.error?.message, undefined);
  const player = out.raidMetrics.parties[0].players[0];
  const worker = vm.createContext({ self: {}, importScripts: () => {} }) as { slim: (p: unknown) => typeof player };
  vm.runInContext(readFileSync('web/public/sim/worker.js', 'utf8'), worker);
  const sent = JSON.parse(JSON.stringify(worker.slim(player)));
  assert.ok(JSON.stringify(sent).length < 100_000, `${JSON.stringify(sent).length} bytes`);
  const [full, slim] = [simRatesByName(player, true), simRatesByName(sent, true)];
  assert.ok(full.size > 5, `${full.size} abilities`);
  assert.deepEqual([...slim.keys()], [...full.keys()]);
  for (const [name, rates] of full)
    for (const [key, value] of Object.entries(rates)) {
      const got = (slim.get(name) as unknown as Record<string, number>)[key];
      assert.ok(Math.abs(got - value) <= 1e-9 * Math.max(1, Math.abs(value)), `${name} ${key}: ${got} vs ${value}`);
    }
});

test('a second boss has debuffs of its own (wowsims-patches/timed-adds.patch)', async () => {
  const sim = await loadSim();
  const spec = specs.find((x) => x.className === 'Paladin' && x.specName === 'Retribution')!;
  const player = { name: 'X', race: 'RaceHuman', gear: [], consumes: [], flags: {}, talents: '', specOptions: { options: { classOptions: {} } }, aplFile: 'paladin-retribution-holy-shock.apl.json', timing: { cooldowns: [] } } as never;
  // Consecration's Holy damage on both bosses; Curse of the Elements raises it.
  const damage = (onFirst: boolean, debuffs?: number[]) => {
    const env = buildEnvironment([], onFirst ? [{ id: 1311680, name: 'Curse of the Elements', uptimePct: 100, uses: 1 }] : [], { durationSec: 40 });
    const req = buildRequest({ spec, player, env, durationSec: 40, encounter: { id: 1, name: 'Boss', adds: [{ name: 'Boss 2', boss: true, spawnSec: 0, ...(debuffs ? { debuffs } : {}) }] }, iterations: 50 });
    Object.assign(req.raid!.parties![0].players![0], { rotation: { type: 'TypeAPL', priorityList: [{ action: { castSpell: { spellId: { spellId: CONSECRATION, rank: 5 } } } }] } });
    const out = JSON.parse(sim(JSON.stringify(req))!);
    assert.equal(out.error?.message, undefined);
    const actions = out.raidMetrics.parties[0].players[0].actions as { id: { spellId?: number }; targets: { damage?: number }[] }[];
    const holy = actions.filter((a) => a.id.spellId);
    return [0, 1].map((i) => holy.reduce((s, a) => s + (a.targets[i]?.damage ?? 0), 0));
  };
  const [none, first, second] = [damage(false), damage(true), damage(false, [1311680])];
  assert.ok(none[0] > 0 && none[1] > 0);
  assert.ok(first[0] > none[0] * 1.05 && Math.abs(first[1] / none[1] - 1) < 0.03, `first: ${first} against ${none}`);
  assert.ok(second[1] > none[1] * 1.05 && Math.abs(second[0] / none[0] - 1) < 0.03, `second: ${second} against ${none}`);
});

test('a phase that makes the raid faster (wowsims-patches/damage-windows.patch) speeds up its swings, and only then', async () => {
  const sim = await loadSim();
  const spec = specs.find((x) => x.className === 'Paladin' && x.specName === 'Retribution')!;
  const player = { name: 'X', race: 'RaceHuman', gear: [], consumes: [], flags: {}, talents: '', specOptions: { options: { classOptions: {} } }, aplFile: 'paladin-retribution.apl.json', timing: { cooldowns: [] } } as never;
  const swings = (windows: { name: string; from: number; to: number; multiplier: number; speed?: number }[]) => {
    const req = buildRequest({ spec, player, env: buildEnvironment([], [], { durationSec: 200 }), durationSec: 200, encounter: { id: 1, name: 'Boss', windows }, iterations: 20 });
    Object.assign(req.raid!.parties![0].players![0], { rotation: { type: 'TypeAPL', priorityList: [] } });
    const out = JSON.parse(sim(JSON.stringify(req))!);
    assert.equal(out.error?.message, undefined);
    const actions = out.raidMetrics.parties[0].players[0].actions as { id: { otherId?: string }; targets: { casts?: number }[] }[];
    return actions.filter((a) => a.id.otherId === 'OtherActionAttack').flatMap((a) => a.targets).reduce((n, t) => n + (t.casts ?? 0), 0);
  };
  const usual = swings([]);
  assert.ok(usual > 0);
  const near = (got: number, want: number) => assert.ok(Math.abs(got / usual - want) < 0.02, `${got / usual} times the swings, not ${want}`);
  near(swings([{ name: 'a', from: 50, to: 150, multiplier: 1.15 }]), 1);
  near(swings([{ name: 'a', from: 50, to: 150, multiplier: 1.15, speed: 1.2 }]), 1.1);
  // One still going when the fight ends leaves nothing behind for the next iteration.
  near(swings([{ name: 'a', from: 100, to: 200, multiplier: 1.15, speed: 1.2 }]), 1.1);
});

test("Consecration's bonus (wowsims-patches/consecration-bonus.patch) is on up to 16 enemies", async () => {
  const sim = await loadSim();
  const spec = specs.find((x) => x.className === 'Paladin' && x.specName === 'Retribution')!;
  const player = { name: 'X', race: 'RaceHuman', gear: [], consumes: [], flags: {}, talents: '', specOptions: { options: { classOptions: {} } }, aplFile: 'paladin-retribution-holy-shock.apl.json', timing: { cooldowns: [] } } as never;
  const adds = Array.from({ length: 24 }, () => ({ name: 'Add', spawnSec: 0 }));
  const req = buildRequest({ spec, player, env: buildEnvironment([], [], { durationSec: 20 }), durationSec: 20, encounter: { id: 1, name: 'Boss', adds }, iterations: 1 });
  const priorityList = [{ action: { castSpell: { spellId: { spellId: CONSECRATION, rank: 5 } } } }];
  const [party] = req.raid!.parties!;
  Object.assign(party.players![0], { rotation: { type: 'TypeAPL', priorityList } });
  const out = JSON.parse(sim(JSON.stringify(req))!);
  assert.equal(out.error?.message, undefined);
  const done = (out.raidMetrics.parties[0].players[0].actions as { id: { spellId?: number }; targets: { damage?: number; hits?: number; ticks?: number }[] }[]).filter((a) => a.targets.some((t) => t.damage));
  const each = done.find((a) => a.id.spellId === 1280349)!.targets.flatMap((t) => t.damage || []);
  const least = Math.min(...each);
  assert.equal(each.length, 25);
  assert.equal(each.filter((d) => d > 2 * least).length, 16);
});
