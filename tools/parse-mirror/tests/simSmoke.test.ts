// Runs the built WoWSims Forever WebAssembly in Node, as the browser worker does (web/public/sim/worker.js), on a
// real Fury request (Jace Wayne on General Drakkisath, from scripts/dev/sim-one.ts). npm run update-wowsims runs
// this after every build: a sim release that renames a request field or breaks the wasm fails here, not in a
// visitor's browser.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';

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
