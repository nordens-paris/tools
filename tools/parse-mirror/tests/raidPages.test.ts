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
    combatantInfos: async (_report: string, start: number, end: number) => log.filter((e) => e.timestamp >= start && e.timestamp <= end),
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

test('a kill a DPS player healed has no DPS and no parse, on the raid page and on their own', async () => {
  const roles: (keyof typeof talents)[] = ['balance', 'restoration', 'balance'];
  const druid = (await guildSummary(raid(roles), 'report')).players.find((p) => p.name === 'Druid')!;
  assert.equal(druid.dps, true);
  assert.deepEqual(Object.values(druid.fights).map((f) => [f.dps, f.percentile]), [[800, 50], [undefined, undefined], [800, 50]]);

  const parse = (i: number, spec: string) => ({ encounterID: 3300 + i, spec, percentile: 40 + i, outOf: 100, total: 1, startTime: 1_700_000_000_000 + i * 200_000, duration: KILL_MS });
  const earlier = { ...parse(0, 'Restoration'), percentile: 99, startTime: 1_600_000_000_000 };
  const client = { ...(raid(roles) as object), parses: async () => [parse(0, 'Balance'), parse(1, 'Restoration'), parse(2, 'Balance'), earlier] } as never;
  const own = await raidSummary(client, 'report', 2, 'browser');
  assert.deepEqual(own.bosses.map((b) => [b.dps, b.percentile, b.raidRank?.rank]), [[800, 40, 2], [undefined, undefined, undefined], [800, 42, 2]]);
  // Nor is an earlier healing kill their best or previous DPS parse.
  assert.deepEqual([own.bosses[0].bestPercentile, own.bosses[0].previous], [40, undefined]);
});

test('the gear check looks at a DPS player’s latest DPS kill, not at their healing gear', async () => {
  const roles: (keyof typeof talents)[] = ['balance', 'balance', 'restoration'];
  const base = raid(roles) as unknown as { events: (...a: unknown[]) => Promise<{ sourceID: number; timestamp: number }[]>; combatantInfos: (...a: unknown[]) => Promise<{ sourceID: number; timestamp: number }[]> };
  // No enchant on the wrists as Balance, and none on the chest in the healing gear.
  const gear = (slot: number, id: number) => Object.assign(Array.from({ length: 19 }, () => ({ id: 0 })), { [slot]: { id } });
  const dressed = async (from: Promise<{ sourceID: number; timestamp: number }[]>) =>
    (await from).map((e) => (e.sourceID === 2 ? { ...e, gear: e.timestamp < 400_000 ? gear(8, 16830) : gear(4, 16833) } : e));
  const client = { ...base, events: (...a: unknown[]) => dressed(base.events(...a)), combatantInfos: (...a: unknown[]) => dressed(base.combatantInfos(...a)) } as never;
  const slots = (issues: { kind: string; slot?: string }[]) => issues.filter((i) => i.kind === 'enchant').map((i) => i.slot);
  const everyone = (await guildSummary(client, 'report')).players;
  assert.deepEqual(slots(everyone.find((p) => p.name === 'Druid')!.gearIssues), ['Wrist']);
  const own = await raidSummary(client, 'report', 2, 'browser');
  assert.deepEqual(slots(own.gearIssues), ['Wrist']);
  // Hit is checked on the Balance kill on both pages.
  assert.deepEqual(everyone.find((p) => p.name === 'Druid')!.gearIssues.filter((i) => i.kind === 'hit'), own.gearIssues.filter((i) => i.kind === 'hit'));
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

test('progress: a kill a DPS player tanked is left out, and a tank keeps theirs', async () => {
  const parse = (spec: string, i: number): WclParse => ({ encounterID: 3300 + i, encounterName: `Boss ${i}`, spec, percentile: 50, outOf: 100, total: 900, startTime: i * 1e9, duration: KILL_MS, reportID: 'report', fightID: i, ilvlKeyOrPatch: 60 }) as never;
  const specs = async (...played: string[]) => {
    const client = { ...(raid(['balance']) as object), parses: async (_n: string, _s: string, _r: string, _z: number, metric: string) => (metric === 'hps' ? [] : played.map(parse)) } as never;
    return (await progressSummary(client, 'report', 2)).bosses.flatMap((b) => b.kills.map((k) => k.spec));
  };
  assert.deepEqual(await specs('Retribution', 'Protection', 'Retribution'), ['Retribution', 'Retribution']);
  assert.deepEqual(await specs('Protection', 'Protection'), ['Protection', 'Protection']);
});

test('progress: a kill with its percentile from one report is not waiting for it from the other', async () => {
  const parse = (reportID: string, startTime: number, percentile: number) => ({ encounterID: 3301, encounterName: 'Boss 1', spec: 'Balance', percentile, outOf: percentile ? 100 : 0, total: 900, startTime, duration: KILL_MS, reportID, fightID: 1, ilvlKeyOrPatch: 60 });
  const client = (parses: unknown[]) => ({ ...(raid(['balance']) as object), parses: async (_n: string, _s: string, _r: string, _z: number, metric: string) => (metric === 'hps' ? [] : parses) }) as never;
  const pending = async (...parses: unknown[]) => (await progressSummary(client(parses), 'report', 2)).pendingKills;
  assert.equal(await pending(parse('a', 1e9, 50), parse('b', 1e9 + 5_000, 0)), undefined);
  assert.equal(await pending(parse('a', 1e9, 50), parse('b', 2e9, 0)), 1);
});
