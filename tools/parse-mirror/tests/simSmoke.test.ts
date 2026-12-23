// Runs the built WoWSims Forever WebAssembly in Node, as the browser worker does (web/public/sim/worker.js), on a
// real Fury request (Jace Wayne on General Drakkisath, from scripts/dev/sim-one.ts). npm run update-wowsims runs
// this after every build: a sim release that renames a request field or breaks the wasm fails here, not in a
// visitor's browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';

import { simRatesByName } from '../server/sim/luck.ts';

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
  // MAX_SIM_ADDS adds: a row per ability and add was 0.7 MB for Fury and 2.3 MB for Retribution, over the server's 1 MB.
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
