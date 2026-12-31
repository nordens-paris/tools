// Auras read from their events as Warcraft Logs' tables read them, and what a DPS analysis asks for in one request.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { auraBands, auraTable } from '../server/analysis/auraEvents.ts';
import { collectPlayerFight } from '../server/analysis/collect.ts';
import { demonicSacrificeOf } from '../server/specs/warlock.ts';
import { rogueCombat } from '../server/specs/rogue.ts';
import { specForIcon } from '../server/specs/index.ts';
import type { WclEvent } from '../server/wcl/types.ts';

const warriorFury = specForIcon('Warrior-Fury')!;

const event = (timestamp: number, type: string, guid: number, more: object = {}) => ({ timestamp, type, sourceID: 1, targetID: 9, ability: { guid, name: `Aura ${guid}`, abilityIcon: 'i.jpg' }, ...more }) as WclEvent;

test('an aura is up from the pull when its first event takes it off or refreshes it', () => {
  assert.deepEqual(auraBands([event(1300, 'removedebuff', 5)], 1000, 2000), [[1000, 1300]]);
  assert.deepEqual(auraBands([event(1300, 'refreshdebuff', 5)], 1000, 2000), [[1000, 2000]]);
  assert.deepEqual(auraBands([event(1300, 'applydebuff', 5), event(1500, 'removedebuffstack', 5), event(1600, 'removedebuff', 5)], 1000, 2000), [[1300, 1600]]);
  // Events outside the fight say nothing.
  assert.deepEqual(auraBands([event(500, 'applydebuff', 5), event(2500, 'removedebuff', 5)], 1000, 2000), []);
});

test('a debuff on several targets counts the time it was on any of them', () => {
  const table = auraTable(
    [
      event(1100, 'applydebuff', 5),
      event(1200, 'applydebuff', 5, { targetID: 10, targetInstance: 1 }),
      event(1250, 'applydebuff', 5, { targetID: 10, targetInstance: 2 }),
      event(1300, 'removedebuff', 5),
      event(1350, 'removedebuff', 5, { targetID: 10, targetInstance: 1 }),
      event(1400, 'removedebuff', 5, { targetID: 10, targetInstance: 2 }),
      event(1800, 'applydebuff', 5),
      event(1500, 'applydebuff', 6),
    ],
    1000,
    2000,
  );
  assert.equal(table.totalTime, 1000);
  assert.deepEqual(table.auras, [
    { guid: 5, name: 'Aura 5', abilityIcon: 'i.jpg', totalUptime: 500, totalUses: 4, bands: [{ startTime: 1100, endTime: 1400 }, { startTime: 1800, endTime: 2000 }] },
    { guid: 6, name: 'Aura 6', abilityIcon: 'i.jpg', totalUptime: 500, totalUses: 1, bands: [{ startTime: 1500, endTime: 2000 }] },
  ]);
});

/** A client that answers the fight's own request with `log` and everything else with nothing, and lists what was asked. */
function fakeClient(log: WclEvent[], others: object[] = []) {
  const asked: string[] = [];
  const fight = { id: 1, boss: 3337, name: 'Boss', kill: true, start_time: 200_000, end_time: 300_000 };
  const client = {
    fights: async () => ({ fights: [fight], friendlies: [{ id: 1, name: 'Me', type: 'Rogue', icon: 'Rogue-Combat', server: 'PvP', fights: [{ id: 1 }] }, ...others], enemies: [], friendlyPets: [] }),
    events: async (view: string, _r: string, start: number, _e: number, params: { filter?: string }) => {
      asked.push(`events/${view} ${params.filter ?? ''}`);
      return view === 'summary' && start > 0 ? log : [];
    },
    table: async (view: string) => (asked.push(`table/${view}`), { totalTime: 100_000, entries: [], auras: [] }),
    buffs: async () => (asked.push('table/buffs'), { totalTime: 100_000, auras: [] }),
    bossDebuffs: async (_r: string, _s: number, _e: number, name?: string) => (asked.push(`table/debuffs ${name ?? 'all'}`), { totalTime: 100_000, auras: [] }),
  };
  return { client: client as never, asked };
}

test("a player's own debuffs, Death Wish and damage taken come with the fight's events", async () => {
  const cast = { timestamp: 200_100, type: 'cast', sourceID: 1, ability: { guid: 20572, name: 'Blood Fury' } } as WclEvent;
  const rupture = { guid: 11275, name: 'Rupture' };
  const rogue = fakeClient([
    cast,
    event(225_000, 'applydebuff', 0, { ability: rupture }),
    event(275_000, 'removedebuff', 0, { ability: rupture }),
    // Someone else's.
    event(200_000, 'applydebuff', 0, { ability: rupture, sourceID: 2 }),
  ]);
  const got = await collectPlayerFight(rogue.client, rogueCombat, 'TestReport000001', 1, 1);
  assert.deepEqual(got.fight.ownDebuffs.map((d) => [d.name, d.uptimePct]), [['Rupture', 50]]);
  assert.ok(got.ownAuras.includes('Rupture'));
  assert.deepEqual(rogue.asked.filter((a) => a.startsWith('table/debuffs')), ['table/debuffs all']);
  // A rogue's request leaves out what only warriors need.
  assert.ok(!rogue.asked.some((a) => a.includes('type="damage"')));

  const hit = (timestamp: number, name: string, more: object) => ({ timestamp, type: 'damage', sourceID: 9, targetID: 1, ability: { guid: 1_000_000 + name.length, name }, ...more }) as WclEvent;
  const fury = fakeClient([
    cast,
    // Two minutes before the pull are asked for too (totems): not part of the fight.
    hit(150_000, 'Trash', { amount: 99_999 }),
    hit(210_000, 'Cleave', { amount: 1000, absorbed: 200 }),
    hit(220_000, 'Fire', { amount: 900, overkill: 100 }),
    event(210_000, 'applydebuff', 0, { ability: { guid: 12328, name: 'Death Wish' }, targetID: 1 }),
    event(240_000, 'removedebuff', 0, { ability: { guid: 12328, name: 'Death Wish' }, targetID: 1 }),
  ]);
  const war = await collectPlayerFight(fury.client, warriorFury, 'TestReport000001', 1, 1);
  const wish = war.fight.buffs.find((b) => b.name === 'Death Wish');
  assert.deepEqual([wish?.uptimePct, wish?.uses, wish?.starts], [30, 1, [10]]);
  // 2,200 damage with absorbs and overkill, twice 60% of 2.5 rage per 243.6 (no melee swings), over 100 s.
  assert.equal(war.fight.rageFromDamageTaken?.mainSource, 'Cleave');
  assert.ok(Math.abs(war.fight.rageFromDamageTaken!.perMinute - ((2200 * 2.5 * 1.2) / 243.6) * 0.6) < 0.2, String(war.fight.rageFromDamageTaken!.perMinute));
  assert.ok(!fury.asked.some((a) => a.startsWith('table/damage-taken')));
});

test('a druid who changed spec during the raid still brings Leader of the Pack, by their talents on the kill', async () => {
  const druid = { id: 2, name: 'Cat', type: 'Druid', icon: 'Druid', server: 'PvP', fights: [{ id: 1 }] };
  const info = (...points: number[]) => ({ timestamp: 200_000, type: 'combatantinfo', sourceID: 2, gear: [], auras: [], talents: points.map((id) => ({ id })) }) as unknown as WclEvent;
  const crit = async (log: WclEvent[]) => {
    const got = await collectPlayerFight(fakeClient(log, [druid]).client, rogueCombat, 'TestReport000001', 1, 1);
    return got.fight.buffs.filter((b) => ['Leader of the Pack', 'Moonkin Aura'].includes(b.name)).map((b) => [b.name, b.uptimePct]);
  };
  assert.deepEqual(await crit([info(0, 45, 6)]), [['Leader of the Pack', 100]]);
  assert.deepEqual(await crit([info(45, 0, 6)]), [['Moonkin Aura', 100]]);
  assert.deepEqual(await crit([info(6, 0, 45)]), []);
});

test('the Demonic Sacrifice check asks for plain hits of two DoTs the warlock used, on bosses only', async () => {
  const filters: string[] = [];
  const client = { events: async (_v: string, _r: string, _s: number, _e: number, params: { filter: string }) => (filters.push(params.filter), []) };
  const talents = '0-0-0';
  const fight = { talents, buffs: [], casts: [{ name: 'Wrack' }, { name: 'Bane of Agony' }, { name: 'Siphon Life' }] };
  const { talentRank } = await import('../server/data/talents.ts');
  // The talent string with Demonic Sacrifice in it, wherever the tree has it.
  for (let i = 0; i < 30; i++) {
    const t = `0-${'0'.repeat(i)}1-0`;
    if (talentRank('Warlock', t, 'Demonic Sacrifice') > 0) fight.talents = t;
  }
  assert.notEqual(fight.talents, talents);
  const out = await demonicSacrificeOf({ client, report: 'r', fights: { fights: [] }, fightId: 1, actorName: 'Me', fight } as never);
  assert.equal(out.demonicSacrifice?.state, 'assumed');
  const dots = filters.find((f) => f.includes('hitType'));
  // By the deepest tree this one is a Demonology build that burns: with no Immolate cast, the build's DoTs are asked for.
  assert.match(dots ?? '', /^encounterid > 0 and source\.name="Me" and ability\.name in \("[^)]*"\) and hitType = 1$/);
});
