// Cooldowns the sim uses when the player did (spec.sim.timedCooldowns), over every spec and rotation.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';

import { loadRotation, type SimPlayerSetup } from '../server/sim/request.ts';
import { specs } from '../server/specs/index.ts';
import { rogueCombat } from '../server/specs/rogue.ts';
import { tankSimSpecs } from '../server/specs/tank-sim.ts';
import { warriorArms } from '../server/specs/warrior-arms.ts';
import type { SpecConfig } from '../server/specs/types.ts';

type Item = { hide?: boolean; action: Record<string, unknown> & { condition?: unknown } };
const AT = 100;

/** The visible lines of a rotation that cast a spell, by themselves or in a sequence, with the cooldown timed at `atSec`. */
function linesFor(spec: SpecConfig, aplFile: string, spellId: number, atSec?: number): Item[] {
  const player = { aplFile, gear: [], specOptions: {}, timing: { cooldowns: [{ spellId, atSec }] } } as unknown as SimPlayerSetup;
  const casts = (node: unknown): boolean =>
    !!node && typeof node === 'object' && ((node as { castSpell?: { spellId?: { spellId?: number } } }).castSpell?.spellId?.spellId === spellId || Object.entries(node).some(([k, v]) => k !== 'condition' && casts(v)));
  return (loadRotation(spec, player).priorityList as Item[]).filter((i) => !i.hide && casts(i.action));
}

/** Rotation files by the start of their name, for each spec's class. */
const files = readdirSync('data/wowsims').filter((f) => f.endsWith('.apl.json'));
const own = (spec: SpecConfig) => (typeof spec.sim.aplFile === 'string' ? [spec.sim.aplFile] : files.filter((f) => f.startsWith(`${spec.className.toLowerCase()}-${spec.className === 'Warrior' ? 'fury' : ''}`)));

test('no rotation casts a timed cooldown before the player did, or at all when they never did', () => {
  let checked = 0;
  for (const spec of [...specs, ...Object.values(tankSimSpecs)]) {
    for (const aplFile of own(spec)) {
      for (const c of spec.sim.timedCooldowns ?? []) {
        const what = `${spec.key}, ${aplFile}: ${c.name}`;
        const used = linesFor(spec, aplFile, c.spellId, AT);
        assert.ok(used.length > 0, `${what} is cast`);
        for (const line of used) assert.ok(JSON.stringify(line.action.condition).includes('"currentTime":{}},"rhs":{"const":{"val":"100.0s"}}'), `${what} waits: ${JSON.stringify(line)}`);
        for (const line of linesFor(spec, aplFile, c.spellId)) assert.deepEqual(line.action.condition, { const: { val: 'false' } }, `${what} is never cast`);
        checked++;
      }
    }
  }
  assert.ok(checked > 20, String(checked));
});

test("a sequence with a cooldown never used keeps its racial, and Arms' stance swap for it goes", () => {
  const BLADE_FLURRY = 13877;
  const BLOOD_FURY = 20572;
  const player = (aplFile: string, spellId: number) => ({ aplFile, gear: [], specOptions: {}, timing: { cooldowns: [{ spellId }] } }) as unknown as SimPlayerSetup;
  const sequences = (spec: SpecConfig, aplFile: string, spellId: number) =>
    (loadRotation(spec, player(aplFile, spellId)).priorityList as Item[]).filter((i) => !i.hide && i.action.strictSequence).map((i) => JSON.stringify(i.action.strictSequence));
  const rogue = sequences(rogueCombat, 'rogue.apl.json', BLADE_FLURRY);
  assert.ok(rogue.includes(JSON.stringify({ actions: [{ castSpell: { spellId: { spellId: BLOOD_FURY } } }] })), rogue.join('\n'));
  // Berserker Stance on its own would only cost rage. Its other swaps stay.
  const berserkerOnly = JSON.stringify({ actions: [{ castSpell: { spellId: { spellId: 2458 } } }] });
  const arms = sequences(warriorArms, 'warrior-arms.apl.json', 1719);
  assert.ok(arms.length > 0 && !arms.includes(berserkerOnly));
});

test("Arms' own spread of Recklessness over the kill gives way to the player's time", () => {
  const lines = linesFor(warriorArms, 'warrior-arms.apl.json', 1719, AT);
  assert.ok(lines.some((l) => l.action.strictSequence));
  for (const l of lines) assert.ok(!JSON.stringify(l.action.condition).includes('multipleCdUsages'));
});
