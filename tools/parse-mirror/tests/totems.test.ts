// Totems the log has no buff for: read from the stats on everyone's casts, from ticks and from casts.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { manaTicksAsBuffs, tickBands } from '../server/analysis/collect.ts';
import { raidTotemRows, totemsOnKill } from '../server/analysis/raidTotems.ts';
import { bandsOf, playerBands, raidBands, statSamples, totemCasts, upAtPull } from '../server/analysis/totemStats.ts';
import { totemCastsOf } from '../server/analysis/totems.ts';
import type { WclActor, WclCombatantInfo, WclEvent, WclFight } from '../server/wcl/types.ts';

const SEC = 100;
const fight = { id: 7, start_time: 0, end_time: SEC * 1000 } as WclFight;
const actor = (id: number, icon: string) => ({ id, name: `P${id}`, icon, fights: [{ id: 7 }] }) as unknown as WclActor;
const event = (type: string, sourceID: number, t: number, guid: number, name: string, more: object = {}) =>
  ({ type, sourceID, timestamp: t * 1000, ability: { guid, name, type: 1, abilityIcon: `${guid}.jpg` }, ...more }) as unknown as WclEvent;
/** A cast every 2 s with the caster's stats at that time. */
const casts = (id: number, stats: (t: number) => { armor: number; attackPower: number }) =>
  Array.from({ length: SEC / 2 }, (_, i) => event('cast', id, i * 2 + 1, 1, 'Strike', { resourceActor: 1, ...stats(i * 2 + 1) }));
const during = (from: number, to: number) => (t: number) => t >= from && t < to;
const samplesOf = (stats: (t: number) => { armor: number; attackPower: number }) => statSamples(casts(1, stats), 1, 0);

test('a stat totem shows as its exact step in the stats, whatever else comes and goes', () => {
  const up = during(20, 60);
  // A proc of 200 attack power over both states; a warrior gets two attack power per strength.
  const proc = during(40, 80);
  const warrior = samplesOf((t) => ({ armor: 5000, attackPower: 1000 + (up(t) ? 84 : 0) + (proc(t) ? 200 : 0) }));
  assert.deepEqual(bandsOf(totemCasts('Strength of Earth', warrior, 'Warrior-Fury'), SEC), [[21, 61]]);
  // The same step isn't a rogue's (42), and armor says nothing about strength.
  assert.deepEqual(totemCasts('Strength of Earth', warrior, 'Rogue-Combat'), []);
  assert.deepEqual(totemCasts('Grace of Air', warrior, 'Warrior-Fury'), []);
  const mage = samplesOf((t) => ({ armor: 900 + (up(t) ? 154 : 0), attackPower: 50 }));
  assert.deepEqual(bandsOf(totemCasts('Grace of Air', mage, 'Mage-Fire'), SEC), [[21, 61]]);
  // Unchanged all fight: nothing to say.
  assert.deepEqual(totemCasts('Grace of Air', samplesOf(() => ({ armor: 900, attackPower: 50 })), 'Mage-Fire'), []);
  // Someone else's stats (resourceActor 2) are no sample.
  assert.deepEqual(statSamples([event('cast', 1, 5, 1, 'Heal', { resourceActor: 2, armor: 1, attackPower: 1 })], 1, 0), []);
});

test('cloth wearers show at the pull whether a stat totem stood', () => {
  const mage = (strength: number, agility: number) => ({ icon: 'Mage-Fire', strength, agility });
  assert.equal(upAtPull('Strength of Earth', [mage(50, 60)]), false);
  assert.equal(upAtPull('Strength of Earth', [mage(50, 60), mage(95, 60)]), true, 'one still running in is out of its range');
  assert.equal(upAtPull('Grace of Air', [mage(50, 150)]), true);
  // Between the two, or no cloth: it can't be told.
  assert.equal(upAtPull('Strength of Earth', [mage(78, 60)]), undefined);
  assert.equal(upAtPull('Strength of Earth', [{ icon: 'Warrior-Fury', strength: 400 }]), undefined);
});

test('the raid had the totem while enough of its players did', () => {
  const steps = (from: number, to: number) => [{ t: 1, on: false }, { t: from, on: true }, { t: to, on: false }];
  assert.deepEqual(raidBands([steps(20, 60), steps(30, 70)], undefined, SEC), [[20, 70]]);
  assert.deepEqual(raidBands([steps(20, 60), steps(30, 70)], undefined, SEC, 2), [[30, 60]]);
  // One of many who stepped moved out of range: it stayed as at the pull.
  assert.deepEqual(raidBands([steps(20, 60), [], [], []], true, SEC), [[0, SEC]]);
  assert.deepEqual(raidBands([[], []], false, SEC), []);
  assert.equal(raidBands([[], []], undefined, SEC), undefined);
  // A player whose stats never moved had it with the raid, unless they cast in both states.
  const raid: [number, number][] = [[0, 50]];
  const flat = (from: number, to: number) => samplesOf(() => ({ armor: 1, attackPower: 1 })).filter((s) => s.t >= from && s.t < to);
  assert.deepEqual(playerBands([], flat(0, 40), raid, SEC), raid);
  assert.deepEqual(playerBands([], flat(0, 100), raid, SEC), []);
});

test('Mana Spring is up while it ticks, one lost tick allowed, and your own totem is left out', () => {
  assert.deepEqual(tickBands([4, 6, 10, 30, 32], 2, 31), [[2, 10], [28, 31]]);
  assert.deepEqual(tickBands([], 2, SEC), []);
  const ticks = (sourceID: number) => Array.from({ length: 25 }, (_, i) => event('resourcechange', sourceID, 2 + i * 2, 10494, 'Mana Spring', { targetID: 3, resourceChange: 10, resourceChangeType: 0 }));
  const spring = manaTicksAsBuffs(ticks(2), 3, 0, SEC * 1000).find((b) => b.name === 'Mana Spring')!;
  assert.deepEqual([spring.bands, Math.round(spring.uptimePct)], [[[0, 50]], 50]);
  assert.equal(manaTicksAsBuffs(ticks(3), 3, 0, SEC * 1000).length, 0);
});

test('a totem stands from its cast until the next of its element, a recall, the shaman’s death or its time', () => {
  const cast = (t: number, name: string) => event('cast', 2, t, 999_000 + t, name);
  const { known, unknown, uses } = totemCastsOf([{ id: 2 }], fight, [cast(20, 'Stoneskin Totem'), cast(40, 'Tremor Totem'), cast(50, 'Stoneskin Totem'), { type: 'death', targetID: 2, timestamp: 70_000 } as WclEvent]);
  assert.deepEqual(known.get('Stoneskin Totem'), [[20, 40], [50, 70]]);
  assert.deepEqual(known.get('Tremor Totem'), [[40, 50]]);
  assert.equal(uses.get('Stoneskin Totem'), 2);
  // One set down before the pull may have stood until the first cast.
  assert.deepEqual([unknown.earth, unknown.air], [[[0, 20]], [[0, SEC]]]);
  // This early it was set down for the pull: nothing stood before it.
  assert.deepEqual(totemCastsOf([{ id: 2 }], fight, [cast(5, 'Stoneskin Totem')]).unknown.earth, []);
});

const info = (sourceID: number, strength: number, agility: number) => ({ sourceID, strength, agility }) as unknown as WclCombatantInfo & { sourceID: number };

test('a raid’s totems on a kill, each with how it is known', () => {
  const up = during(0, 50);
  const players = [actor(1, 'Shaman-Restoration'), actor(2, 'Warrior-Fury'), actor(3, 'Rogue-Combat'), actor(4, 'Mage-Fire')];
  const infos = [info(4, 95, 60)];
  const events = [
    ...casts(2, (t) => ({ armor: 5000, attackPower: 1000 + (up(t) ? 84 : 0) })),
    ...casts(3, (t) => ({ armor: 2000, attackPower: 800 + (up(t) ? 42 : 0) })),
    ...casts(4, () => ({ armor: 900, attackPower: 50 })),
    ...Array.from({ length: 50 }, (_, i) => event('damage', 2 + (i % 2), i * 2, 10610, 'Windfury Attack', { targetID: 9 })),
    ...Array.from({ length: 25 }, (_, i) => event('resourcechange', 1, 2 + i * 2, 10494, 'Mana Spring', { targetID: 4 })),
    event('cast', 1, 50, 10408, 'Stoneskin Totem'),
  ].sort((a, b) => a.timestamp - b.timestamp);
  const totems = totemsOnKill(fight, events, players, infos);
  const seen = (name: string) => { const t = totems[name]; return [t.from, Math.round(t.up)]; };
  assert.deepEqual(seen('Windfury Totem'), ['hits', 100]);
  assert.equal(totems['Windfury Totem'].reached, 2);
  assert.deepEqual(seen('Strength of Earth Totem'), ['stats', 51]);
  assert.deepEqual(seen('Mana Spring Totem'), ['ticks', 50]);
  assert.deepEqual(seen('Stoneskin Totem'), ['casts', 50]);
  assert.equal(totems['Stoneskin Totem'].atLeast, true);
  assert.deepEqual(totemsOnKill(fight, events, players.slice(1), infos), {}, 'no shaman, no totems');

  const kill = { fight, events, players, infos };
  const rows = raidTotemRows([kill])!;
  assert.deepEqual(rows.map((r) => r.name).slice(0, 2), ['Windfury Totem', 'Strength of Earth Totem']);
  // One shaman has one air totem: Grace of Air isn't expected next to Windfury. With two it is.
  const grace = (k: typeof kill) => raidTotemRows([{ ...k, infos: [info(4, 95, 150)] }])!.find((r) => r.name === 'Grace of Air Totem')?.kills[7];
  assert.deepEqual([grace(kill)?.up, grace(kill)?.target], [100, undefined]);
  assert.equal(grace({ ...kill, players: [...players, actor(5, 'Shaman-Enhancement')] })?.target, 90);
  assert.equal(raidTotemRows([{ ...kill, players: players.slice(1) }]), undefined);
});

test('Mana Tide shows how often it was used, the one from before the pull too', () => {
  const players = [actor(1, 'Shaman-Restoration'), actor(4, 'Mage-Fire')];
  const tide = (from: number) => [0, 3, 6, 9].map((t) => event('resourcechange', 1, from + t, 1325257, 'Mana Tide', { targetID: 4 }));
  const cast = (t: number) => event('cast', 1, t, 1325256, 'Mana Tide Totem');
  const used = (events: WclEvent[]) => totemsOnKill(fight, events, players, [])['Mana Tide Totem']?.uses;
  assert.equal(used([cast(20), ...tide(23)]), 1);
  assert.equal(used([...tide(2), cast(60), ...tide(63)]), 2);
  assert.equal(used([...tide(2)]), 1);
  assert.equal(totemsOnKill(fight, [event('resourcechange', 1, 2, 10494, 'Mana Spring', { targetID: 4 })], players, [])['Mana Spring Totem'].uses, undefined);
});
