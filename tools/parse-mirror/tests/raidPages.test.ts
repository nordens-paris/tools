import assert from 'node:assert/strict';
import { test } from 'node:test';

import { guildSummary } from '../server/analysis/guild.ts';
import { progressSummary } from '../server/analysis/progress.ts';
import { raidSummary } from '../server/analysis/raid.ts';
import type { WclParse } from '../server/wcl/types.ts';

const KILL_MS = 100_000;
const talents = { balance: [40, 0, 21], restoration: [11, 0, 50] };

/** A raid of three kills with a mage, a druid who plays `druid` on each kill, and a priest who only has a class in the log. */
function raid(druid: (keyof typeof talents)[]) {
  const kills = druid.map((_, i) => ({ id: i + 1, boss: 3300 + i, name: `Boss ${i + 1}`, kill: true, start_time: i * 200_000, end_time: i * 200_000 + KILL_MS, zoneID: 2981 }));
  const actor = (id: number, name: string, icon: string) => ({ id, name, icon, type: icon.split('-')[0], server: 'Test', fights: kills.map((k) => ({ id: k.id })) });
  const fights = { title: 'Raid', start: 1_700_000_000_000, zone: 3002, fights: kills, friendlies: [actor(1, 'Mage', 'Mage-Fire'), actor(2, 'Druid', 'Druid'), actor(3, 'Priest', 'Priest')], enemies: [], friendlyPets: [] };
  const info = (t: number, sourceID: number, points: number[]) => ({ timestamp: t, type: 'combatantinfo', sourceID, gear: [], auras: [], talents: points.map((id) => ({ id })) });
  const log = kills.flatMap((k, i) => [info(k.start_time, 1, [0, 61, 0]), info(k.start_time, 2, talents[druid[i]]), info(k.start_time, 3, [21, 40, 0])]);
  const at = (start: number) => druid[kills.findIndex((k) => k.start_time === start)];
  const client = {
    fights: async () => fights,
    events: async (_view: string, _report: string, start: number, end: number) => log.filter((e) => e.timestamp >= start && e.timestamp <= end),
    table: async (_view: string, _report: string, { start }: { start: number }) => ({
      entries: [
        { id: 1, name: 'Mage', icon: 'Mage-Fire', total: 90_000 },
        { id: 2, name: 'Druid', icon: at(start) === 'balance' ? 'Druid-Balance' : 'Druid-Restoration', total: at(start) === 'balance' ? 80_000 : 500 },
      ],
      totalTime: KILL_MS,
      auras: [],
    }),
    buffs: async () => ({ totalTime: KILL_MS, auras: [] }),
    bossDebuffs: async () => ({ totalTime: KILL_MS, auras: [] }),
    reportPercentiles: async () => kills.flatMap((k) => ['Mage', 'Druid', 'Priest'].map((name) => ({ fight: k.id, name, server: 'Test', percentile: 50 }))),
    parses: async () => [],
    rankings: async () => ({ rankings: [] }),
  };
  return client as never;
}

test('raid page: a DPS player on most kills stays one, whatever role they ended the raid in', async () => {
  const dpsOf = async (druid: (keyof typeof talents)[]) => {
    const g = await guildSummary(raid(druid), 'report');
    return Object.fromEntries(g.players.map((p) => [p.name, [p.dps, Object.values(p.fights)[0].percentile]]));
  };
  assert.deepEqual(await dpsOf(['balance', 'balance', 'restoration']), { Druid: [true, 50], Mage: [true, 50], Priest: [false, undefined] });
  // And someone who healed most of it isn't one, nor does their DPS parse show.
  assert.deepEqual(await dpsOf(['balance', 'restoration', 'restoration']), { Druid: [false, undefined], Mage: [true, 50], Priest: [false, undefined] });
});

test('raid page of one player: every kill, and their place among the DPS there', async () => {
  const r = await raidSummary(raid(['balance', 'balance', 'restoration']), 'report', 1);
  assert.deepEqual(r.bosses.map((b) => [b.name, b.dps, b.raidRank?.rank, b.raidRank?.of]), [
    ['Boss 1', 900, 1, 2],
    ['Boss 2', 900, 1, 2],
    ['Boss 3', 900, 1, 1],
  ]);
  assert.deepEqual(r.peers.players.map((p) => p.name), ['Druid']);
});

test('progress: DPS kills only for a DPS player, healing kills for a healer', async () => {
  const parse = (spec: string, i: number, percentile = 50): WclParse => ({ encounterID: 3300 + i, encounterName: `Boss ${i}`, spec, percentile, outOf: 100, total: spec === 'Balance' ? 900 : 40, startTime: i * 1e9, duration: KILL_MS, reportID: 'report', fightID: i, ilvlKeyOrPatch: 60 }) as never;
  const client = (dps: WclParse[], hps: WclParse[]) => ({ ...(raid(['balance']) as object), parses: async (_n: string, _s: string, _r: string, _z: number, metric: string) => (metric === 'hps' ? hps : dps) }) as never;
  const specs = (p: Awaited<ReturnType<typeof progressSummary>>) => [p.metric, p.bosses.flatMap((b) => b.kills.map((k) => k.spec))];
  assert.deepEqual(specs(await progressSummary(client([parse('Balance', 1), parse('Restoration', 2), parse('Balance', 3)], [parse('Restoration', 2)]), 'report', 2)), ['dps', ['Balance', 'Balance']]);
  assert.deepEqual(specs(await progressSummary(client([parse('Balance', 1), parse('Restoration', 2), parse('Restoration', 3)], [parse('Restoration', 2), parse('Restoration', 3)]), 'report', 2)), ['hps', ['Restoration', 'Restoration']]);
});

test('progress: a kill with its percentile from one report is not waiting for it from the other', async () => {
  const parse = (reportID: string, startTime: number, percentile: number) => ({ encounterID: 3301, encounterName: 'Boss 1', spec: 'Balance', percentile, outOf: percentile ? 100 : 0, total: 900, startTime, duration: KILL_MS, reportID, fightID: 1, ilvlKeyOrPatch: 60 });
  const client = (parses: unknown[]) => ({ ...(raid(['balance']) as object), parses: async (_n: string, _s: string, _r: string, _z: number, metric: string) => (metric === 'hps' ? [] : parses) }) as never;
  const pending = async (...parses: unknown[]) => (await progressSummary(client(parses), 'report', 2)).pendingKills;
  assert.equal(await pending(parse('a', 1e9, 50), parse('b', 1e9 + 5_000, 0)), undefined);
  assert.equal(await pending(parse('a', 1e9, 50), parse('b', 2e9, 0)), 1);
});
