import assert from 'node:assert/strict';
import { test } from 'node:test';

import { infernalFindings, infernalWorth, infernoUses, withPrepullInfernal } from '../server/analysis/infernal.ts';
import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import { loadRotation, type SimPlayerSetup } from '../server/sim/request.ts';
import { withGroupCooldowns } from '../server/sim/whatIfs.ts';
import { warlockAffliction } from '../server/specs/warlock.ts';
import type { WclFightsResponse } from '../server/wcl/types.ts';
import type { PlayerFight } from '../shared/types.ts';

/** The sim's casts of Inferno: before the pull at a time, and in the rotation under a condition. */
const simCasts = (atSec?: number) => {
  const { castSec, prepullSec, spellId } = warlockAffliction.sim.timedCooldowns![0];
  const setup = { aplFile: 'warlock-aff-wrack.apl.json', gear: [], talents: '', specOptions: {}, timing: { cooldowns: [{ spellId, atSec, castSec, prepullSec }] } } as unknown as SimPlayerSetup;
  const rot = loadRotation(warlockAffliction, setup);
  const ours = (x: { action: { castSpell?: { spellId: { spellId?: number } } } }) => x.action.castSpell?.spellId.spellId === 1122;
  return { before: (rot.prepullActions ?? []).filter(ours).map((p) => p.doAtValue), inFight: rot.priorityList.filter(ours).map((i) => JSON.stringify(i.action.condition)) };
};

test('the sim summons the Infernal when the warlock did, and never without one in the log', () => {
  assert.deepEqual(simCasts(), { before: [], inFight: ['{"const":{"val":"false"}}'] });
  // Out from the pull: cast before it, and not again.
  assert.deepEqual(simCasts(0), { before: [{ const: { val: '-10s' } }], inFight: ['{"const":{"val":"false"}}'] });
  // The log has the end of its 2 s cast.
  const mid = simCasts(57.6);
  assert.deepEqual(mid.before, []);
  assert.match(mid.inFight[0], /"OpGe".*"55\.6s"/);
});

test('the cooldown what-if moves an Infernal you used, and leaves one you did not to its own finding', () => {
  const kill = (at?: number) =>
    ({ fight: { durationSec: 200, talents: '', casts: [], buffs: [], pets: [], bossDebuffs: [], cooldowns: at === undefined ? [] : [{ name: 'Inferno', times: [at] }] }, consumes: { list: [], flags: {} }, ownAuras: [] }) as unknown as PlayerFightRaw;
  const group = [kill(0), kill(0), kill(0)];
  assert.deepEqual(withGroupCooldowns(kill(60), group, warlockAffliction)?.changes, ['Inferno: 1:00 → before the pull']);
  assert.equal(withGroupCooldowns(kill(), group, warlockAffliction), undefined);
});

/** A warlock's kill; with `damage`, an Infernal that did it, cast at `at` (undefined: before the pull), and its `landing`. */
const lock = (durationSec: number, dps: number, damage?: number, at?: number, landing = 0) =>
  ({
    durationSec,
    dps,
    abilityDamage: landing ? [{ name: 'Inferno', damage: landing, addDamage: 0, hits: 1, targets: 1 }] : [],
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
  // Summoned before the pull, as most of them did: no casting time lost in the fight.
  const early = infernalWorth(lock(210, 840), [lock(120, 1200, 12_000, 0), lock(120, 1200, 12_000, 0)])!;
  assert.deepEqual([early.cost, Math.round(early.net)], [0, 100]);
  assert.match(infernalFindings(lock(210, 840), [lock(120, 1200, 12_000, 0)], 'top players')[0].detail, /about 100 DPS, summoned before the pull/);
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
  assert.deepEqual([later.severity, later.title, later.fix], ['info', 'You saved your Infernal', undefined]);
  assert.match(later.detail, /on The Wild King 30 min after this pull.*about 94 DPS/);
  // Over an hour away either way: no bearing on this pull.
  assert.match(infernalFindings(lock(210, 840), top, 'top players', [{ beforePullSec: 4000 }, { beforePullSec: -4000 }])[0].detail, /you used none within an hour of this pull/);
});

test('Inferno casts are placed on the log’s fights, and one before the pull counts from 0 s', async () => {
  const fights = { fights: [{ id: 1, boss: 3337, name: 'Bandalar', start_time: 60_000, end_time: 260_000 }, { id: 2, boss: 0, name: 'Trash', start_time: 300_000, end_time: 400_000 }] } as unknown as WclFightsResponse;
  let filter = '';
  const client = { events: async (...a: unknown[]) => ((filter = (a[4] as { filter: string }).filter), [{ timestamp: 80_000 }, { timestamp: 310_000 }]) };
  const uses = await infernoUses(client as never, 'x', fights, 1, { id: 7, name: 'Lock' });
  assert.deepEqual(uses, [{ fight: 'Bandalar', beforePullSec: -20 }, { fight: undefined, beforePullSec: -250 }]);
  assert.match(filter, /ability\.id=1122 and source\.name="Lock"/);
  assert.deepEqual(withPrepullInfernal(lock(100, 1, 500))[0].times, [0]);
  assert.equal(withPrepullInfernal(lock(100, 1, 500, 12))[0].times[0], 12);
  assert.deepEqual(withPrepullInfernal(lock(100, 1)), []);
});

test('an Infernal summoned before a pull has no cast in the log: its fights give it away', async () => {
  const min = (m: number) => m * 60_000;
  const fights = {
    fights: [
      { id: 1, boss: 3337, name: 'Bandalar', start_time: min(3), end_time: min(5) },
      { id: 2, boss: 0, name: 'Trash', start_time: min(6), end_time: min(7) },
      { id: 3, boss: 3339, name: 'Old Gloomlurker', start_time: min(36), end_time: min(38) },
      { id: 4, boss: 3345, name: 'Ala’ro', start_time: min(86), end_time: min(87) },
      { id: 5, boss: 3345, name: 'Ala’ro', start_time: min(95), end_time: min(98) },
    ],
    friendlyPets: [
      { id: 34, name: '지옥불정령', guid: 89, petOwner: 7, fights: [{ id: 1 }, { id: 2 }, { id: 4 }] },
      { id: 35, name: 'Infernal', guid: 89, petOwner: 8, fights: [{ id: 3 }] },
    ],
  } as unknown as WclFightsResponse;
  // Only Ala'ro's was cast during a fight.
  const client = { events: async () => [{ timestamp: min(86.5) }] };
  const uses = (fight: number) => infernoUses(client as never, 'x', fights, fight, { id: 7, name: 'Lock' });
  assert.deepEqual(await uses(3), [{ fight: 'Bandalar', beforePullSec: 33 * 60 }, { fight: 'Ala’ro', beforePullSec: -50.5 * 60 }]);
  assert.equal(infernalFindings(lock(210, 840), top, 'top players', await uses(3))[0].title, 'Your Infernal was on cooldown');
  assert.match(infernalFindings(lock(210, 840), top, 'top players', await uses(5))[0].detail, /on an earlier try 9 min before this pull/);
  // From the earlier try, the other one is a later try.
  const swapped = { events: async () => [{ timestamp: min(96) }] };
  assert.equal((await infernoUses(swapped as never, 'x', { ...fights, friendlyPets: [] } as never, 4, { id: 7, name: 'Lock' }))[0].fight, 'a later try');
});
