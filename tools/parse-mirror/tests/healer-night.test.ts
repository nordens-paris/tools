import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fetchHealerNight, runsOf } from '../scripts/healer-night.ts';
import type { WclReader } from '../server/wcl/reader.ts';
import type { WclEvent, WclFight, WclFightsResponse } from '../server/wcl/types.ts';

const fight = (id: number, boss: number, start: number, kill = true) => ({ id, boss, name: `Boss ${boss}`, start_time: start, end_time: start + 100, kill }) as unknown as WclFight;

test('kills are fetched together unless a wipe on one of their bosses lies between', () => {
  const [a, b, c] = [fight(1, 3337, 0), fight(3, 3338, 400), fight(5, 3339, 800)];
  const ids = (runs: WclFight[][]) => runs.map((r) => r.map((f) => f.id));
  assert.deepEqual(ids(runsOf([c, a, b], [a, b, c])), [[1, 3, 5]]);
  // A wipe on another boss doesn't matter: the filter leaves it out.
  assert.deepEqual(ids(runsOf([a, b, c], [a, fight(2, 3340, 200, false), b, c])), [[1, 3, 5]]);
  assert.deepEqual(ids(runsOf([a, b, c], [a, b, fight(4, 3339, 600, false), c])), [[1, 3], [5]]);
});

test('a night is split into its kills, and tanks found from the hits and the talents at the pull', async () => {
  const kills = [fight(1, 251084, 0), fight(2, 3338, 1000)];
  const on = [{ id: 1 }, { id: 2 }];
  const fights = { lang: 'en', fights: kills, friendlies: [{ id: 7, name: 'Tank', type: 'Paladin', icon: 'Paladin', fights: on }, { id: 8, name: 'Healer', type: 'Priest', icon: 'Priest-Holy', fights: on }] } as unknown as WclFightsResponse;
  const swing = (timestamp: number, amount: number) => ({ timestamp, type: 'damage', sourceID: 50, targetID: 7, sourceIsFriendly: false, targetIsFriendly: true, ability: { name: 'Melee', guid: 1 }, amount, absorbed: 10 });
  const log = [
    { timestamp: 0, type: 'combatantinfo', sourceID: 7, talents: [{ id: 0 }, { id: 31 }, { id: 5 }] },
    swing(50, 90),
    { timestamp: 60, type: 'heal', sourceID: 8, targetID: 7, targetIsFriendly: true, ability: { name: 'Heal', guid: 2054 }, amount: 50 },
    swing(500, 1000),
    swing(1050, 190),
  ] as unknown as WclEvent[];
  const filters: string[] = [];
  const client = {
    events: async (view: string, _r: string, _s: number, _e: number, params: { filter: string }) => (filters.push(params.filter), view === 'summary' ? log : []),
    table: async () => ({ entries: [{ id: 7, name: 'Tank', icon: 'Paladin', type: 'Paladin', total: 1 }] }),
  } as unknown as WclReader;
  const [onyxia, second] = await fetchHealerNight(client, 'r', kills, fights);
  assert.deepEqual(onyxia.meleeTaken.map((m) => [m.id, m.icon, m.total]), [[7, 'Paladin-Protection', 100]]);
  assert.equal(onyxia.healing.length, 1);
  // The swing between the kills counts for neither.
  assert.deepEqual(second.meleeTaken.map((m) => m.total), [200]);
  assert.equal(second.healing.length, 0);
  // Onyxia by the game's own encounter ID, not Warcraft Logs' 251084.
  assert.match(filters[0], /encounterID in \(1084, 3338\)/);
});
