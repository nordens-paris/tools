import assert from 'node:assert/strict';
import { test } from 'node:test';

import { infernalFindings, infernalWorth, infernoUses, withPrepullInfernal } from '../server/analysis/infernal.ts';
import type { WclFightsResponse } from '../server/wcl/types.ts';
import type { PlayerFight } from '../shared/types.ts';

/** A warlock's kill; with `damage`, an Infernal that did it, cast at `at` (undefined: before the pull), and its `landing`. */
const lock = (durationSec: number, dps: number, damage?: number, at?: number, landing = 0) =>
  ({
    durationSec,
    dps,
    simComparableDps: dps - ((damage ?? 0) + landing) / durationSec,
    pets: damage ? [{ name: '지옥불정령', kind: 'guardian', summon: 'Inferno', damage, sharePct: 0, abilities: [] }] : [],
    cooldowns: at === undefined ? [] : [{ name: 'Inferno', times: [at] }],
  }) as unknown as PlayerFight;
const top = [lock(110, 1200, 12_000, 10), lock(120, 1200, 13_200, 10), lock(130, 1200, 14_400, 10), lock(140, 1200)];

test('an Infernal is worth its damage per second out, over your kill, less its casting time', () => {
  const w = infernalWorth(lock(210, 840), top)!;
  assert.equal(w.users, 3);
  // 120 DPS while out, out for 200 of 210 s; 5 s of casting at 840 DPS.
  assert.ok(Math.abs(w.gross - (120 * 200) / 210) < 1e-9);
  assert.ok(Math.abs(w.cost - 20) < 1e-9);
  // It obeys for 5 minutes: a longer kill gets no more out of it.
  assert.ok(Math.abs(infernalWorth(lock(600, 0), top)!.gross - 60) < 1e-9);
  assert.equal(infernalWorth(lock(210, 840), [lock(120, 1200)]), undefined);
  // Its landing counts once, whatever the kill's length.
  const landed = infernalWorth(lock(210, 840), [lock(120, 1200, 13_200, 10, 4_200)])!;
  assert.ok(Math.abs(landed.gross - (4_200 + 120 * 200) / 210) < 1e-6);
  assert.ok(Math.abs(landed.theirs - 17_400 / 120) < 1e-6);
});

test('no Infernal where the group had one is a finding with its DPS', () => {
  const [f] = infernalFindings(lock(210, 840), top, 'top players', []);
  assert.equal(f.severity, 'high');
  assert.equal(f.fix?.dps, 94);
  assert.match(f.detail, /3 of 4 top players summoned one/);
  // Used, by its damage or its cast: nothing to say. Nor when nobody in the group did.
  assert.deepEqual(infernalFindings(lock(210, 840, 9000), top, 'top players'), []);
  assert.deepEqual(infernalFindings(lock(210, 840, undefined, 5), top, 'top players'), []);
  assert.deepEqual(infernalFindings(lock(210, 840), [lock(120, 1200)], 'top players'), []);
  // One user is too few to measure it well.
  assert.equal(infernalFindings(lock(210, 840), [top[0], top[3], top[3]], 'top players')[0].severity, 'low');
});

test('an Infernal used within the hour before the pull was on cooldown; one after it was a choice', () => {
  const [cooling] = infernalFindings(lock(210, 840), top, 'top players', [{ fight: 'Old Gloomlurker', beforePullSec: 1200 }]);
  assert.equal(cooling.severity, 'info');
  assert.match(cooling.detail, /on Old Gloomlurker 20 min before this pull/);
  const [later] = infernalFindings(lock(210, 840), top, 'top players', [{ fight: 'The Wild King', beforePullSec: -1800 }]);
  assert.equal(later.fix?.dps, 94);
  assert.match(later.detail, /on The Wild King 30 min after this pull/);
  // Over an hour away either way: no bearing on this pull.
  assert.match(infernalFindings(lock(210, 840), top, 'top players', [{ beforePullSec: 4000 }, { beforePullSec: -4000 }])[0].detail, /pick the boss it does most on/);
});

test('Inferno casts are placed on the log’s fights, and one before the pull counts from 0 s', async () => {
  const fights = { fights: [{ id: 1, boss: 3337, name: 'Bandalar', start_time: 60_000, end_time: 260_000 }, { id: 2, boss: 0, name: 'Trash', start_time: 300_000, end_time: 400_000 }] } as unknown as WclFightsResponse;
  let filter = '';
  const client = { events: async (...a: unknown[]) => ((filter = (a[4] as { filter: string }).filter), [{ timestamp: 80_000 }, { timestamp: 310_000 }]) };
  const uses = await infernoUses(client as never, 'x', fights, 1, 'Lock');
  assert.deepEqual(uses, [{ fight: 'Bandalar', beforePullSec: -20 }, { fight: undefined, beforePullSec: -250 }]);
  assert.match(filter, /ability\.id=1122 and source\.name="Lock"/);
  assert.deepEqual(withPrepullInfernal(lock(100, 1, 500))[0].times, [0]);
  assert.equal(withPrepullInfernal(lock(100, 1, 500, 12))[0].times[0], 12);
  assert.deepEqual(withPrepullInfernal(lock(100, 1)), []);
});
