// What the pages say: parses and times as text, and why there is nobody to compare a tank with.
import type { GearItem, HealerAnalysis, HealerRow, TankAnalysis } from '../shared/types.ts';
import type { ReportInfo } from '../web/src/api.ts';
import { raidTitle } from '../server/raids.ts';
import { toLookAt, type AnyFinding } from '../web/src/findingGroups.ts';
import { fightsOf, playerIn, playersOn } from '../web/src/fightNav.ts';
import { clicked, sortRaid } from '../web/src/raidSort.ts';
import { ApiError } from '../web/src/api.ts';
import { slotRows } from '../web/src/gearRows.ts';
import { pageError } from '../web/src/pageError.ts';
import { healerTabs, roleTab, tankTabs } from '../web/src/roleTabs.ts';
import { behindOn } from '../web/src/components/healer/HealerTables.tsx';
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findTankPeers } from '../server/analysis/tank/peers.ts';
import { runTankSims } from '../server/sim/tank.ts';
import { tankSpecs } from '../server/specs/tanks.ts';
import { consumeStatus } from '../web/src/consumeStatus.ts';
import { fmtParse, fmtTimeDiff, gapTone, parseChange, signTone } from '../web/src/format.ts';

test('a parse is rounded down, so it never says more than its colour', () => {
  assert.deepEqual([94.6, 99.9, 100, 0.4].map(fmtParse), ['94', '99', '100', '0']);
});

test('a change that shows as ±0 has no colour, and parses change by the numbers shown', () => {
  assert.deepEqual([-0.3, 0.2, -1, 2].map((n) => signTone(n)), ['neutral', 'neutral', 'bad', 'good']);
  assert.equal(parseChange(83.1, 50.9), -33);
});

test('a gap is red and green by the same rule', () => {
  // Casts per minute: Wrack, Corruption, Bane of Agony; then a spell hardly anyone casts.
  assert.deepEqual([[8.4, 9.6], [3.4, 3.6], [3.4, 2.8], [0.1, 0.2]].map(([you, median]) => gapTone(you, median)), ['bad', 'neutral', 'good', 'neutral']);
});

test('sharing one elixir isn’t the same as having both', () => {
  const choices = new Map([['Mongoose', 7], ['Phalanx', 6], ['Giants', 1]]);
  assert.deepEqual(consumeStatus(['Mongoose'], choices, 7, 7), { status: 'partly', missing: [['Phalanx', 6]] });
  const status = (mine: string[], n = 7) => consumeStatus(mine, n ? choices : new Map(), n ? 7 : 0, n).status;
  assert.deepEqual([status(['Mongoose', 'Phalanx']), status(['Giants']), status([]), status(['Giants'], 0)], ['same', 'different', 'missing', 'none']);
});

test('a consumable that only gives health isn’t missing DPS', () => {
  const health = new Set(['Rum', 'Fortitude']);
  const status = (mine: string[], choices: [string, number][], n = 10) => consumeStatus(mine, new Map(choices), n, n, health).status;
  assert.equal(status([], [['Rum', 9]]), 'health');
  assert.equal(status(['Mongoose'], [['Mongoose', 10], ['Fortitude', 8]]), 'health');
  assert.equal(status(['Mongoose'], [['Mongoose', 10], ['Fortitude', 8], ['Shadow Power', 9]]), 'partly');
});

test('a difference in time is m:ss with its sign', () => {
  assert.deepEqual([97, -5.2, 0.3].map(fmtTimeDiff), ['+1:37', '−0:05', '±0:00']);
});

test('without tank peers, the text says whether any raid was looked at', async () => {
  const spec = tankSpecs.find((s) => s.plural === 'bear tanks')!;
  const raid = { reportID: 'x', fightID: 1, deaths: 0, duration: 150_000, tanks: 9 };
  const textWith = async (rankings: object[]) => {
    const client = { raidRankings: async () => ({ rankings, hasMorePages: false }), rankings: async () => ({ rankings: [], hasMorePages: false }) };
    const query = { encounterId: 3337, spec, role: 'main', swingShare: 0.9, tanks: 2, durationSec: 150, report: 'y', you: { name: 'You' } };
    return (await findTankPeers(client as never, query as never)).group.description;
  };
  assert.match(await textWith([]), /no raid rankings for this boss yet/);
  assert.match(await textWith([raid]), /None of the clean raids ranked on this boss/);
  // Looked at, but it can't be read.
  assert.equal(await textWith([{ ...raid, tanks: 2 }]), 'No bear tanks were found in clean raids like yours on this boss.');
});

test('a tank sim that can’t fetch your log gives that reason, not missing gear', async () => {
  const stored = { analysis: {}, simInput: { className: 'Druid', boss: {}, players: [{ you: true, name: 'You', report: 'x', fight: 1, metrics: { source: 1 } }] } };
  const client = { fights: async () => Promise.reject(new Error('rate limited')) };
  await assert.rejects(runTankSims(stored as never, client as never, (() => {}) as never, 100), /rate limited/);
});

test('with no peers there is no Peers tab to open', () => {
  const peers = [{}] as HealerAnalysis['peers'];
  assert.ok(healerTabs({ peers }).includes('Peers'));
  assert.ok(!healerTabs({ peers: [] }).includes('Peers'));
  const tank = (n: number, className: string) => tankTabs({ you: { className }, peers: Array(n).fill({}) } as unknown as TankAnalysis);
  assert.ok(tank(3, 'Druid').includes('Peers') && tank(3, 'Druid').includes('Sim'));
  assert.ok(!tank(0, 'Druid').includes('Peers') && tank(0, 'Druid').includes('Sim'));
  assert.ok(!tank(3, 'Shaman').includes('Sim'));
});

test('only judged rows you are clearly behind on count as behind', () => {
  const row = (you: number | null, median: number | null, higherIsBetter?: boolean) => ({ key: 'x', label: 'x', format: 'pct', you, median, peers: [], higherIsBetter }) as unknown as HealerRow;
  assert.equal(behindOn([row(0.5, 0.8, true), row(0.8, 0.5, true), row(0.79, 0.8, true), row(0.5, 0.8), row(0.5, null, true)]), 1);
});

test('a failed page says what the visitor can do about it', () => {
  const at = (message: string, hasKey = false, status = 502) => pageError(new ApiError(message, false, status), hasKey, 0);
  const blocked = at("Warcraft Logs is blocking this server's address after too many requests, whatever the API key, for another 12 min.");
  assert.match(blocked.text, /about 12 minutes/);
  assert.deepEqual([blocked.retry, !!blocked.key], [true, false]);
  // A limit on one key: another key gets around it, but not for rankings, which the server always asks for itself.
  assert.equal(at('Warcraft Logs is rate limiting report requests for another 1 min.').key, true);
  assert.match(at('Warcraft Logs is rate limiting report requests for another 1 min.').text, /about 1 minute,/);
  assert.ok(!at('Warcraft Logs is rate limiting report requests for another 1 min.', true).key);
  assert.ok(!at('Warcraft Logs is rate limiting rankings requests for another 3 min.').key);
  // Asked for something that doesn't exist: asking again gives the same.
  assert.equal(at('Player 99 not found in this report', false, 400).retry, false);
  const shut = at('Warcraft Logs report/fights/AAAAbbbbCCCCdddd failed (400): { "status": 400, "error": "This report does not exist or is private." }');
  assert.deepEqual([shut.title, shut.retry], ['This log can’t be opened', false]);
  assert.equal(pageError(new Error('Warcraft Logs report/fights failed (400).'), false).retry, false);
  assert.equal(at('Warcraft Logs report/fights/AAAAbbbbCCCCdddd failed (500): x').retry, true);
  assert.equal(pageError(new TypeError('Failed to fetch'), false).title, 'No connection');
  assert.equal(pageError(new ApiError('Add it under “API key”.', true, 403), false).key, true);
  assert.equal(at('boom').text, 'boom');
});

test('an item only one of seven wears isn’t the group’s pick', () => {
  const item = (id: number, slot: string) => ({ id, slot, name: `Item ${id}`, icon: '', itemLevel: 60, quality: 4, gems: [] }) as unknown as GearItem;
  const group = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ gear: [item(n, 'Shoulder'), item(n < 5 ? 100 : n, 'Head')] }));
  const rows = (mine: GearItem[], them: typeof group) => slotRows(mine, them);
  const [head, shoulder] = rows([item(50, 'Head'), item(51, 'Shoulder')], group);
  assert.deepEqual([head.popular?.item.id, head.popular?.n, head.theirs], [100, 4, undefined]);
  assert.deepEqual([shoulder.popular, shoulder.theirs?.length, shoulder.mine?.id], [undefined, 7, 51]);
  // Wearing what one of them wears doesn't make it the pick either.
  assert.equal(rows([item(3, 'Shoulder')], group).find((r) => r.slot === 'Shoulder')!.popular, undefined);
  // Next to one or two players, each item is the comparison.
  assert.equal(rows([item(51, 'Shoulder')], group.slice(0, 1)).find((r) => r.slot === 'Shoulder')!.popular?.item.id, 1);
});

test('a two-hander leaves no off hand to compare', () => {
  const item = (id: number, slot: string, extra = {}) => ({ id, slot, name: `Item ${id}`, icon: '', itemLevel: 60, quality: 4, gems: [], ...extra }) as unknown as GearItem;
  const group = [1, 2, 3].map(() => ({ gear: [item(10, 'Main Hand'), item(11, 'Off Hand')] }));
  const slots = (mine: GearItem[]) => slotRows(mine, group).map((r) => r.slot);
  assert.deepEqual(slots([item(1, 'Main Hand', { twoHand: true })]), ['Main Hand']);
  assert.ok(slots([item(1, 'Main Hand')]).includes('Off Hand'));
});

test('the raid table sorts by a heading, and the other way on the next click', () => {
  const rows = [{ n: 'Bo', v: 40 }, { n: 'Al', v: undefined }, { n: 'Di', v: 90 }, { n: 'Cy', v: 40 }];
  const order = (sort: ReturnType<typeof clicked>) => sortRaid(rows, sort, (r) => r.n, (r) => r.v).map((r) => r.n).join(' ');
  const once = clicked(undefined, 7);
  assert.equal(order(once), 'Di Bo Cy Al');
  // Someone who wasn't there stays last either way.
  assert.equal(order(clicked(once, 7)), 'Bo Cy Di Al');
  assert.deepEqual(clicked(clicked(once, 7), 7), once);
  assert.deepEqual(clicked(clicked(once, 7), 8), { by: 8, flip: false });
  assert.equal(order(clicked(undefined, 'name')), 'Al Bo Cy Di');
});

test('the menus on a fight page list who and what can be opened', () => {
  const player = (id: number, name: string, icon: string, fights: number[], supported = true) => ({ id, name, icon, fights, supported });
  const info: ReportInfo = {
    title: '',
    fights: [{ id: 1, name: 'A', kill: true, durationSec: 1 }, { id: 2, name: 'B', kill: false, durationSec: 1 }, { id: 3, name: 'B', kill: true, durationSec: 1 }],
    players: [player(1, 'Zed', 'Warrior-Fury', [1, 2, 3]), player(2, 'Ann', 'Mage-Frost', [1]), player(3, 'Pal', 'Paladin-Holy', [1]), player(4, 'Tan', 'Warrior-Protection', [1]), player(5, 'Gone', 'Mage-Fire', [3]), player(6, 'Odd', 'Unknown', [1], false)],
  };
  assert.deepEqual(playersOn(info, 1).map((g) => [g.label, g.players.map((p) => p.name)]), [['DPS', ['Ann', 'Zed']], ['Tanks', ['Tan']], ['Healers', ['Pal']]]);
  const { kills, wipes } = fightsOf(info, 1, 1);
  assert.deepEqual([kills.map((f) => f.id), wipes.map((f) => f.id)], [[1, 3], [2]]);
  assert.deepEqual(playersOn(undefined, 1), []);
});

test('links to the healer and tank tabs that became part of another still open it', () => {
  const tank = { kind: 'tank', you: { className: 'Warrior' }, peers: [] } as unknown as TankAnalysis;
  const healer = { kind: 'healer', peers: [] } as unknown as HealerAnalysis;
  for (const old of ['Survivability', 'Swings', 'Mitigation', 'Cooldowns', 'Survival']) assert.equal(roleTab(tank, old), 'Survival');
  assert.deepEqual([roleTab(tank, 'Threat'), roleTab(tank, 'Peers'), roleTab(tank)], ['Threat', 'Overview', 'Overview']);
  for (const [old, now] of [['Overheal', 'Spells'], ['Deaths', 'Response'], ['Spells', 'Spells']]) assert.equal(roleTab(healer, old), now);
  // Another player's tab, after switching in the player menu.
  assert.deepEqual([roleTab(healer, 'Mana'), roleTab(healer, 'Cooldowns')], ['Mana', 'Overview']);
});

test('a log named after one of its raids is called by all of them', () => {
  assert.equal(raidTitle('Hyjal Summit', [3337, 3349, 251084]), 'Hyjal Summit + Onyxia');
  assert.equal(raidTitle('Hyjal Summit', [3337]), 'Hyjal Summit');
  // Someone's own name for it, and a log without raid bosses.
  assert.equal(raidTitle('Wednesday raid', [3337, 251084]), 'Wednesday raid');
  assert.equal(raidTitle('Hyjal Summit', [1]), 'Hyjal Summit');
});

test('the number on Overview counts each kind of finding once, without the context', () => {
  const f = (severity: string, key?: string) => ({ severity, area: 'Consumes', title: key ?? 't', detail: '', ...(key ? { group: { key, item: 'x', note: 'n' } } : {}) }) as unknown as AnyFinding;
  assert.equal(toLookAt([f('medium', 'consumes'), f('low', 'consumes'), f('high'), f('low'), f('info')]), 3);
  assert.equal(toLookAt([]), 0);
});

test('a kill in another log opens for the same character', () => {
  const p = (id: number, name: string, icon: string, fights: number[]) => ({ id, name, icon, fights, supported: true });
  const info = { title: '', fights: [], players: [p(1, 'Ann', 'Mage-Fire', [4]), p(2, 'Ann', 'Warrior-Arms', [4, 5]), p(3, 'Bo', 'Mage-Fire', [5])] };
  assert.equal(playerIn(info, 4, 'Ann', 'Warrior-Fury'), 2);
  assert.equal(playerIn(info, 5, 'Ann', 'Mage-Fire'), 2);
  assert.equal(playerIn(info, 4, 'Bo', 'Mage-Fire'), undefined);
});
