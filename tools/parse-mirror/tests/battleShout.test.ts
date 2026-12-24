// Battle Shout on a kill: who had it, and which gaps came from being out of range (server/analysis/battleShout.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { battleShoutOn } from '../server/analysis/battleShout.ts';
import { raidBuffCoverage, raidBuffRows, shoutDetails, withKillSpecs } from '../server/analysis/raidAudit.ts';
import type { WclActor, WclEvent, WclFight } from '../server/wcl/types.ts';

const START = 1_000_000;
const kill = { id: 7, start_time: START, end_time: START + 200_000 } as WclFight;
const players = [
  { id: 1, name: 'Tank', icon: 'Warrior-Protection' },
  { id: 2, name: 'Rogue', icon: 'Rogue-Combat' },
  { id: 3, name: 'Cat', icon: 'Druid-Feral' },
  { id: 4, name: 'Ret', icon: 'Paladin-Retribution' },
] as WclActor[];
/** An event of the warrior's shout, `sec` after the pull. */
const on = (type: 'applybuff' | 'refreshbuff' | 'removebuff', sec: number, ...targets: number[]) =>
  targets.map((targetID): WclEvent => ({ timestamp: START + sec * 1000, type, sourceID: 1, targetID, ability: { guid: 11551, name: 'Battle Shout' } }));
const death = (sec: number, targetID: number, extra = {}): WclEvent => ({ timestamp: START + sec * 1000, type: 'death', targetID, ...extra });
const read = (log: WclEvent[], brought = true) => {
  const s = battleShoutOn(log, kill, players, brought);
  const secs = (m: Map<number, number>) => Object.fromEntries([...m].map(([id, ms]) => [id, ms / 1000]));
  return { up: secs(s.up), range: secs(s.outOfRange), missed: s.missed };
};

test('a late shout that reaches everyone is not a range problem', () => {
  const r = read(on('applybuff', 50, 1, 2, 3, 4));
  assert.deepEqual(r, { up: { 1: 150, 2: 150, 3: 150, 4: 150 }, range: {}, missed: [] });
});

test('a shout that reaches only the warrior: the others lost it to range until the next one', () => {
  const log = [...on('applybuff', 20, 1), ...on('refreshbuff', 120, 1), ...on('applybuff', 120, 2, 3, 4)];
  const r = read(log);
  assert.deepEqual(r.up, { 1: 180, 2: 80, 3: 80, 4: 80 });
  // From the shout at 20 s, not from the pull: before it nobody had shouted.
  assert.deepEqual(r.range, { 2: 100, 3: 100, 4: 100 });
  assert.deepEqual(r.missed, [{ atSec: 20, reached: 1, of: 4 }]);
  const details = shoutDetails(log, kill, players);
  assert.equal(details.outOfRange!.pct, 37.5);
  // The warrior kept it up for all but the first 20 s.
  assert.equal(details.onCaster, 90);
  const [row] = raidBuffRows([kill], new Map([[7, raidBuffCoverage(log, kill, players)]]), players, new Map([[7, details]]));
  assert.deepEqual([row.name, row.uptime[7], row.onCaster, row.outOfRange], ['Battle Shout', 52.5, { 7: 90 }, { 7: details.outOfRange }]);
  assert.equal(shoutDetails(log, kill, players.slice(1)).onCaster, undefined);
});

test('a shout someone missed while an older one was still on costs only after that runs out', () => {
  const r = read([...on('refreshbuff', 60, 1, 2, 3), ...on('removebuff', 150, 4)]);
  assert.deepEqual(r.up, { 1: 200, 2: 200, 3: 200, 4: 150 });
  assert.deepEqual(r.range, { 4: 50 });
});

test('time after a death is not lost to range, nor is a dead player missed', () => {
  // The rogue dies with it at 80 s; the druid dies at 30 s without it; the shout at 100 s reaches the rest.
  const r = read([...on('applybuff', 10, 1, 2, 4), ...on('removebuff', 80, 2), death(80.05, 2), death(30, 3), ...on('refreshbuff', 100, 1, 4)]);
  assert.deepEqual(r.up, { 1: 190, 2: 70, 3: 0, 4: 190 });
  // The druid was alive for 20 s after the shout at 10 s missed them.
  assert.deepEqual(r.range, { 3: 20 });
  assert.deepEqual(r.missed, [{ atSec: 10, reached: 3, of: 4 }]);
});

test('a player who changed spec during the raid counts by the spec of the kill', () => {
  // The player list has only the class for them; the damage table has what they played.
  const raid = [players[0], { id: 5, name: 'Bear', icon: 'Druid' }, { id: 6, name: 'Tree', icon: 'Druid' }, { id: 7, name: 'Holy', icon: 'Paladin' }, players[3]] as WclActor[];
  const damage = { entries: [{ id: 5, icon: 'Druid-Guardian' }, { id: 7, icon: 'Paladin-Holy' }, { id: 4, icon: 'Paladin-Protection' }] } as never;
  const there = withKillSpecs(raid, damage);
  assert.deepEqual(there.map((p) => p.icon), ['Warrior-Protection', 'Druid-Guardian', 'Druid', 'Paladin-Holy', 'Paladin-Retribution']);
  // Half the kill on the warrior and the paladin, none on the bear.
  const log = [...on('applybuff', 100, 1, 4)];
  assert.equal(raidBuffCoverage(log, kill, raid)['Battle Shout'], 50);
  assert.equal(Math.round(raidBuffCoverage(log, kill, there)['Battle Shout']), 33);
  assert.deepEqual(shoutDetails(log, kill, there).outOfRange?.shouts, [{ atSec: 100, reached: 2, of: 3 }]);
});

test('without events: had it, unless the log says otherwise', () => {
  assert.deepEqual(read([]).up, { 1: 200, 2: 200, 3: 200, 4: 200 });
  assert.deepEqual(read([], false).up, { 1: 0, 2: 0, 3: 0, 4: 0 });
  // Died without losing it, so they never had it. A Feign Death says nothing.
  assert.equal(read([death(90, 2)]).up[2], 0);
  assert.equal(read([death(90, 2, { feign: true })]).up[2], 200);
  // It ran out for the others: a player last seen without it, or long ago, didn't have it...
  const ranOut = on('removebuff', 54, 1, 3);
  assert.equal(read([...on('removebuff', -100, 2), ...ranOut]).up[2], 0);
  assert.equal(read([...on('refreshbuff', -400, 2), ...ranOut]).up[2], 0);
  // ...one shouted at just before the pull did, and so did one whose buff is refreshed soon after the kill.
  assert.equal(read([...on('refreshbuff', -100, 2), ...ranOut]).up[2], 200);
  assert.equal(read([...on('refreshbuff', -400, 2), ...ranOut, ...on('refreshbuff', 230, 2)]).up[2], 200);
  assert.equal(read([...on('refreshbuff', -400, 2), ...ranOut, ...on('applybuff', 230, 2)]).up[2], 0);
});
