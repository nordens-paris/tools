// The pure parts of collecting a player's fight (server/analysis/collect.ts): gear, cast counts, active time and
// gaps, ability outcomes and the racial.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { activeTime, castCounts, gearOf, outcomesOf, racialFromLog, type PlayerFightRaw } from '../server/analysis/collect.ts';
import type { WclEvent } from '../server/wcl/types.ts';

const fury = JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as PlayerFightRaw;

const cast = (t: number, name: string, guid: number, type = 'cast', sourceID = 1) => ({ timestamp: t, type, sourceID, ability: { guid, name, abilityIcon: `${name}.jpg` } }) as WclEvent;
const spec = { gcdAbilities: ['Bloodthirst', 'Whirlwind'], gcdSec: 1.5, gapThresholdSec: 3, channels: { 'Mind Flay': 3 }, trackedCasts: [{ name: 'Execute' }] } as never;

test('gear from combatant info: names, icons and the average item level, as collected on a real kill', () => {
  const { gear, avgItemLevel } = gearOf(fury.combatant);
  // Through JSON, as the fixture went: fields left undefined drop out.
  assert.deepEqual(JSON.parse(JSON.stringify(gear)), fury.fight.gear);
  assert.equal(avgItemLevel, fury.fight.avgItemLevel);
  assert.deepEqual(gearOf(undefined), { gear: [], avgItemLevel: 0 });
});

test('time on the global cooldown stops at the end of the fight', () => {
  // Bloodthirst at 8.0 s and Whirlwind at 9.0 s of a 10 s fight: busy from 8.0 to 10.0, not to 10.5.
  const { activePct } = activeTime([cast(8_000, 'Bloodthirst', 23894), cast(9_000, 'Whirlwind', 1680)], [], spec, 1, 0, 10);
  assert.equal(Math.round(activePct * 10) / 10, 20);
});

test('casts are counted by name; abilities missing from the casts come from the damage table, but not totems', () => {
  const events = [cast(0, 'Bloodthirst', 23894), cast(6_000, 'Bloodthirst', 23894), cast(7_000, 'Whirlwind', 1680), cast(8_000, 'Bloodthirst', 23894, 'cast', 2)];
  const damage = [
    { name: 'Execute', guid: 20662, total: 1, hitCount: 3, missCount: 1 },
    { name: 'Whirlwind', guid: 1680, total: 1, hitCount: 9 },
    { name: 'Windfury Totem', guid: 10610, total: 1, hitCount: 9 },
  ] as never;
  const { casts, castsByName } = castCounts(events, damage, { ...(spec as object), trackedCasts: [{ name: 'Execute' }, { name: 'Windfury Totem' }] } as never, 1, 2);
  assert.deepEqual(
    casts.map((c) => [c.name, c.casts, c.perMinute]),
    [
      ['Execute', 4, 2],
      ['Bloodthirst', 2, 1],
      ['Whirlwind', 1, 0.5],
    ],
  );
  assert.equal(castsByName.get('Whirlwind')!.casts, 1, 'cast events win over the damage table');
});

test('a spell cast at several ranks keeps the one cast most', () => {
  const events = [cast(0, 'Fireball', 10151), cast(3_000, 'Fireball', 133), cast(5_000, 'Fireball', 133), cast(6_000, 'Fire Blast', 10199), cast(7_000, 'Fireball', 133, 'cast', 2)];
  const { castsByName } = castCounts(events, [], spec, 1, 1);
  assert.deepEqual([castsByName.get('Fireball')!.id, castsByName.get('Fireball')!.mainRank, castsByName.get('Fireball')!.casts], [10151, 133, 3]);
  assert.equal(castsByName.get('Fire Blast')!.mainRank, undefined);
});

test('active time: GCDs, cast times and channels merge; long stretches without one are gaps', () => {
  const events = [
    cast(1_000, 'Bloodthirst', 23894),
    // A cast-time spell: busy from begincast to cast.
    cast(2_500, 'Slam', 1464, 'begincast'),
    cast(4_000, 'Slam', 1464),
    // 10 s with nothing, then a channel cut short by the next action.
    cast(14_000, 'Mind Flay', 15407),
    cast(15_000, 'Whirlwind', 1680),
  ];
  const { activePct, gaps, idleSec } = activeTime(events, [], spec, 1, 0, 20);
  // Busy 1–2.5 (GCD), 2.5–4 (Slam), 14–15 (channel up to the next action), 15–16.5 (GCD): 5.5 s of 20.
  assert.equal(Math.round(idleSec * 10) / 10, 14.5);
  assert.equal(Math.round(activePct * 10) / 10, 27.5);
  assert.deepEqual(gaps, [
    { start: 4, duration: 10 },
    { start: 16.5, duration: 3.5 },
  ]);
});

test('active time: an auto attack that logs a cast time is no action', () => {
  const events = [
    cast(1_000, 'Arcane Shot', 14287),
    // Two Auto Shots' wind-ups, one of them inside a channel: neither is time spent acting, nor ends the channel.
    cast(5_000, 'Auto Shot', 75, 'begincast'),
    cast(5_500, 'Auto Shot', 75),
    cast(8_000, 'Volley', 14295),
    cast(9_000, 'Auto Shot', 75, 'begincast'),
    cast(9_500, 'Auto Shot', 75),
  ];
  const hunter = { gcdAbilities: ['Arcane Shot'], gcdSec: 1.5, gapThresholdSec: 3, channels: { Volley: 6 }, autoAttacks: ['Auto Shot'] };
  const { activePct, gaps } = activeTime(events, [], hunter, 1, 0, 20);
  // Busy 1–2.5 (GCD) and 8–14 (the channel): 7.5 s of 20.
  assert.equal(Math.round(activePct * 10) / 10, 37.5);
  assert.deepEqual(gaps, [
    { start: 14, duration: 6 },
    { start: 2.5, duration: 5.5 },
  ]);
});

test('active time: time dead is neither busy nor idle', () => {
  const hit = (t: number) => cast(t, 'Bloodthirst', 23894);
  // Dead from 5 s to the end of 20: 3 s of GCDs in 5 s alive.
  const died = activeTime([hit(0), hit(3_500)], [], spec, 1, 0, 20, { atSec: 5 });
  assert.equal(Math.round(died.activePct), 60);
  assert.equal(died.idleSec, 2);
  assert.deepEqual(died.gaps, []);
  // Back at 10 s: the gap after it counts, and a GCD cut off by the death only up to it.
  const back = activeTime([hit(0), hit(4_000), hit(10_000)], [], spec, 1, 0, 20, { atSec: 5, backAtSec: 10 });
  assert.equal(back.idleSec, 15 - 1.5 - 1 - 1.5);
  assert.deepEqual(back.gaps, [{ start: 11.5, duration: 8.5 }]);
  // Dead again at 13: the rest isn't idle time either.
  const again = activeTime([hit(0), hit(4_000), hit(10_000)], [], spec, 1, 0, 20, { atSec: 5, backAtSec: 10, again: [{ atSec: 13 }] });
  assert.equal(again.idleSec, 8 - 1.5 - 1 - 1.5);
  assert.deepEqual(again.gaps, []);
});

test('active time: Execute missing from the casts counts by its hits', () => {
  const hits = [{ timestamp: 5_000, type: 'damage', sourceID: 1, ability: { guid: 20662, name: 'Execute' } }] as WclEvent[];
  assert.equal(activeTime([], hits, spec, 1, 0, 10).idleSec, 8.5);
  // With Execute in the casts, the hits aren't counted twice.
  assert.equal(activeTime([cast(5_000, 'Execute', 20662)], hits, { ...(spec as object), gcdAbilities: ['Execute'] } as never, 1, 0, 10).idleSec, 8.5);
});

test('outcomes: the player’s abilities, shared ones split by who hit, pets after', () => {
  const entries = [
    { name: 'Bloodthirst', guid: 23894, total: 1000, hitCount: 10, missCount: 1 },
    // Melee shared with a Battle Chicken.
    { name: 'Melee', guid: 1, total: 500, subentries: [{ name: 'Melee', guid: 1, total: 400, hitCount: 20, actor: 1 }, { name: 'Melee', guid: 1, total: 100, hitCount: 8, actor: 9 }] },
    // A pet's own entry: its abilities come in through petOutcomes.
    { name: 'Call Pet', guid: 883, total: 300, composite: true, subentries: [{ name: 'Bite', guid: 17253, total: 300, hitCount: 5 }] },
    { name: 'Nothing', guid: 5, total: 0 },
  ] as never;
  const pet = { name: 'Pet: Bite', landed: 5, avoided: 0, total: 300, pet: true } as never;
  const outcomes = outcomesOf(entries, [pet], { caster: false }, 1, (o) => o, () => undefined);
  assert.deepEqual(
    outcomes.map((o) => [o.name, o.landed, o.pet ?? false]),
    [
      ['Bloodthirst', 10, false],
      ['Melee', 20, false],
      ['Pet: Melee', 8, true],
      ['Pet: Bite', 5, true],
    ],
  );
});

test('the race comes from a racial cast, else one that did damage', () => {
  assert.equal(racialFromLog([{ name: 'Blood Fury' }], []), 'RaceOrc');
  assert.equal(racialFromLog([], [{ name: 'Touch of the Grave' }]), 'RaceUndead');
  assert.equal(racialFromLog([{ name: 'Bloodthirst' }], [{ name: 'Melee' }]), undefined);
});
