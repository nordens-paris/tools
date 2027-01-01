// What a healer is told, and the numbers it rests on: mana, casts, breaks, deaths and the evening.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import healRanks from '../data/wowsims/heal-ranks.json' with { type: 'json' };
import druid from '../data/wowsims/talents/druid.json' with { type: 'json' };
import paladin from '../data/wowsims/talents/paladin.json' with { type: 'json' };
import priest from '../data/wowsims/talents/priest.json' with { type: 'json' };
import shaman from '../data/wowsims/talents/shaman.json' with { type: 'json' };
import { compareSpells, healerFindings, judgedRows } from '../server/analysis/healer/compare.ts';
import type { HealerFightData } from '../server/analysis/healer/data.ts';
import { healerDeaths, healerMetrics, ranLow } from '../server/analysis/healer/metrics.ts';
import { FightModel } from '../server/analysis/healer/model.ts';
import { assignmentText } from '../server/analysis/healer/peers.ts';
import { COOLDOWN_TALENTS, IMPROVED_HEALING, PENANCE_MANA } from '../server/specs/healers.ts';
import { healerScore, hpsWeight, type HealerScoreRef } from '../shared/healerScore.ts';
import type { HealerAnalysis, HealerDeath, HealerMetrics, HealerSpellRow } from '../shared/types.ts';
import { healerEveningOf } from '../web/src/healerEvening.ts';

const HEALER = 1;
const TANK = 2;
const OTHER = 3;
const BOSS = 99;

const player = (id: number, name: string, icon: string) => ({ id, name, icon, type: icon.split('-')[0], fights: [{ id: 1 }] });
const spell = (name: string, guid = 1) => ({ name, guid, abilityIcon: 'x.jpg', type: 2 });
const bar = (amount: number, cost = 0) => ({ resourceActor: 1, classResources: [{ type: 0, amount, max: 10_000, cost }] });

/** A 60 s fight: a healer (a druid, or `icon`), a warrior tank and another healer. */
function model(part: Record<string, unknown>, icon = 'Druid-Restoration', boss = 1) {
  return new FightModel({
    report: 'x',
    fight: { id: 1, name: 'Boss', start_time: 0, end_time: 60_000, boss, kill: true },
    players: [player(HEALER, 'Healer', icon), player(TANK, 'Tank', 'Warrior-Protection'), player(OTHER, 'Other', 'Priest-Holy')],
    healing: [],
    damage: [],
    casts: [],
    buffs: [],
    deaths: [],
    resources: [],
    combatants: [],
    healingDone: [],
    meleeTaken: [{ id: TANK, name: 'Tank', icon: 'Warrior-Protection', total: 100 }],
    ...part,
  } as unknown as HealerFightData);
}
const metrics = (part: Record<string, unknown>, icon?: string, boss?: number) => healerMetrics(model(part, icon, boss), HEALER);
const heal = (t: number, name: string, amount: number, guid = 1, extra: object = {}) => ({ timestamp: t, type: 'heal', sourceID: HEALER, targetID: TANK, amount, ability: spell(name, guid), ...extra });
const cast = (t: number, name: string, extra: object = {}, guid = 1) => ({ timestamp: t, type: 'cast', sourceID: HEALER, targetID: TANK, ability: spell(name, guid), ...extra });

test('the talents behind cooldowns are where the talent trees have them', () => {
  const trees = { Priest: priest, Paladin: paladin, Shaman: shaman, Druid: druid } as Record<string, { talents: { name: string }[] }[]>;
  const at = (cls: string, [tree, index]: [number, number]) => trees[cls][tree].talents[index].name.replace(/ Totem$/, '');
  for (const [cls, cds] of Object.entries(COOLDOWN_TALENTS)) for (const [name, where] of Object.entries(cds)) assert.equal(at(cls, where!), name);
  assert.equal(at('Priest', IMPROVED_HEALING), 'Improved Healing');
});

test('a cooldown needs its talent, when the talents are known', () => {
  const m = (combatant: object) => metrics({ healing: [heal(1_000, 'Rejuvenation', 100)], combatants: [{ sourceID: HEALER, ...combatant }] }).untalented;
  assert.deepEqual(m({ talentsString: '0-0-000000000000' }), ["Nature's Swiftness"]);
  assert.equal(m({ talentsString: '0-0-000000000001' }), undefined);
  assert.equal(m({}), undefined);
  assert.equal(m({ talentsString: '0-0-0', unknownTalents: [1] }), undefined);
});

test('Penance is one cast of three bolts, at the mana the log leaves out', () => {
  const top = 1316991;
  assert.equal((healRanks as Record<string, number>)[top], PENANCE_MANA.length);
  const bolts = [5_000, 6_000, 7_000, 20_000, 21_000, 22_000].map((t) => cast(t, 'Penance', bar(5_000), top));
  const m = (talentsString: string) => metrics({ casts: bolts, healing: bolts.map((b) => heal(b.timestamp, 'Penance', 300, top)), combatants: [{ sourceID: HEALER, talentsString }] }, 'Priest-Discipline');
  const plain = m('0-0000000000-0');
  assert.deepEqual([plain.spells[0].casts, plain.spells[0].mana, plain.mana!.spent], [2, 2 * PENANCE_MANA[3], 2 * PENANCE_MANA[3]]);
  // Improved Healing: 5% a point.
  assert.equal(m('0-0000000003-0').spells[0].mana, 2 * Math.round(PENANCE_MANA[3] * 0.85));
});

test('Innervate’s mana is what the bar gained beyond its usual while it was up', () => {
  const buff = (t: number, type: string) => ({ timestamp: t, type, sourceID: OTHER, targetID: HEALER, ability: spell('Innervate') });
  // 10 mana a second all fight; 5,000 more between 20 and 40 s, 500 of it spent on a cast.
  const casts = [cast(0, 'Rejuvenation', bar(2_000)), cast(20_000, 'Rejuvenation', bar(2_200, 500)), cast(40_000, 'Rejuvenation', bar(6_900)), cast(60_000, 'Rejuvenation', bar(7_100))];
  const part = { casts, healing: [heal(1_000, 'Rejuvenation', 100)], buffs: [buff(20_000, 'applybuff'), buff(40_000, 'removebuff')] };
  assert.deepEqual(metrics(part).manaGained, [{ name: 'Innervate', amount: 5_000 }]);
  assert.deepEqual(metrics({ ...part, buffs: [] }).manaGained, []);
});

test('an Innervate given to someone else says so', () => {
  const healing = [heal(1_000, 'Rejuvenation', 100)];
  const given = (targetID?: number) => metrics({ healing, casts: [cast(40_000, 'Innervate', { ...bar(1_000), targetID })] }).cooldowns.map((c) => [c.name, c.to]);
  assert.deepEqual(given(OTHER), [['Innervate', 'Other']]);
  assert.deepEqual(given(HEALER), [['Innervate', undefined]]);
  assert.deepEqual(given(undefined), [['Innervate', undefined]]);
  assert.deepEqual(given(BOSS), [['Innervate', undefined]]);
  // Pain Suppression is meant for others: only Innervate and Power Infusion are given away.
  assert.deepEqual(metrics({ healing, casts: [cast(40_000, 'Pain Suppression', { targetID: OTHER })] }).cooldowns.map((c) => c.to), [undefined]);
});

test('upkeep starts again at a refresh after the log lost the buff', () => {
  const buff = (t: number, type: string) => ({ timestamp: t, type, sourceID: HEALER, targetID: TANK, ability: spell('Rejuvenation') });
  const up = (...buffs: object[]) => metrics({ healing: [heal(1_000, 'Rejuvenation', 100)], buffs }).upkeep.find((u) => u.name === 'Rejuvenation')!.uptime;
  assert.equal(up(buff(0, 'applybuff'), buff(12_000, 'removebuff'), buff(30_000, 'refreshbuff'), buff(42_000, 'removebuff')), 0.4);
  // Refreshed while up: counted once.
  assert.equal(up(buff(0, 'applybuff'), buff(12_000, 'refreshbuff'), buff(24_000, 'removebuff')), 0.4);
  // First seen at a refresh: up from the pull.
  assert.equal(up(buff(12_000, 'refreshbuff'), buff(24_000, 'removebuff')), 0.4);
});

test('where casts are free there is no healing per mana, and nobody ran low', () => {
  const part = { casts: [cast(1_000, 'Rejuvenation', bar(500, 100))], healing: [heal(1_000, 'Rejuvenation', 1_000)] };
  const [well, other] = [metrics(part, undefined, 3483), metrics(part)];
  assert.deepEqual([well.mana!.free, well.mana!.healPerMana, ranLow(well)], [true, undefined, false]);
  assert.deepEqual([other.mana!.free, other.mana!.healPerMana, ranLow(other)], [undefined, 10, true]);
});

test('a break is when nobody heals and the rest of the raid stops too', () => {
  const raid = (stops: boolean) =>
    Array.from({ length: 60 }, (_, s) => s)
      .filter((s) => !stops || s < 20 || s >= 40)
      .map((s) => ({ timestamp: s * 1_000, type: 'cast', sourceID: TANK, targetID: BOSS, ability: spell('Sunder Armor') }));
  const own = Array.from({ length: 60 }, (_, s) => s).filter((s) => s < 20 || s >= 40).map((s) => cast(s * 1_000, 'Rejuvenation'));
  const m = (stops: boolean) => metrics({ casts: [...raid(stops), ...own].sort((a, b) => a.timestamp - b.timestamp), healing: [heal(1_000, 'Rejuvenation', 100)] });
  const [stopped, idle] = [m(true), m(false)];
  assert.ok(stopped.breakSec! > 18 && stopped.breakSec! < 20.5, `${stopped.breakSec}`);
  assert.ok(stopped.activity > 0.97, `${stopped.activity}`);
  assert.equal(idle.breakSec, undefined);
  assert.ok(idle.activity < 0.7, `${idle.activity}`);
});

test('ranks are listed with their own mana and healing, once more than one was cast', () => {
  const [low, high] = [1064, 10623];
  const both = metrics({ casts: [cast(1_000, 'Chain Heal', bar(5_000, 200), low), cast(4_000, 'Chain Heal', bar(5_000, 400), high)], healing: [heal(1_000, 'Chain Heal', 600, low), heal(4_000, 'Chain Heal', 1_600, high, { overheal: 400 })] }, 'Shaman-Restoration');
  assert.deepEqual(both.spells[0].ranks, [
    { rank: 3, casts: 1, mana: 400, effective: 1_600, overheal: 400 },
    { rank: 1, casts: 1, mana: 200, effective: 600, overheal: 0 },
  ]);
  assert.equal(metrics({ casts: [cast(1_000, 'Chain Heal', {}, low)], healing: [heal(1_000, 'Chain Heal', 600, low)] }, 'Shaman-Restoration').spells[0].ranks, undefined);
});

test('a healer who was dead when someone died is marked', () => {
  const deaths = [{ timestamp: 10_000, type: 'death', targetID: OTHER }, { timestamp: 30_000, type: 'death', targetID: TANK }];
  const healing = [heal(1_000, 'Rejuvenation', 100), { ...heal(2_000, 'Renew', 100), sourceID: OTHER }];
  const rows = healerDeaths(model({ deaths, healing }));
  const flags = (d: HealerDeath) => Object.fromEntries(d.healers.map((h) => [h.name, h.dead]));
  assert.deepEqual(rows.map(flags), [{ Healer: undefined, Other: undefined }, { Healer: undefined, Other: true }]);
});

test('the closest assignments say how many of them do match', () => {
  assert.match(assignmentText('Holy Priest', 'raid', 5, 5), /they're raid healers like you/);
  assert.match(assignmentText('Holy Priest', 'tank', 2, 5), /2 of these 5 are tank healers like you/);
  assert.match(assignmentText('Holy Priest', 'mixed', 0, 5), /these are the closest assignments/);
});

// Findings: a healer like the peers in everything, but for what a test changes.
const row = (name: string, part: Partial<HealerSpellRow> = {}): HealerSpellRow => ({ name, icon: '', casts: 40, mana: 10_000, effective: 50_000, overheal: 12_500, hits: 40, ...part });
const usual = (part: Partial<HealerMetrics> = {}): HealerMetrics => ({
  source: HEALER,
  name: 'Healer',
  specLabel: 'Restoration Shaman',
  role: 'raid',
  durationSec: 200,
  hps: 500,
  shareOfRaid: 0.25,
  effective: 100_000,
  absorbed: 0,
  overhealPct: 0.2,
  mana: { max: 10_000, spent: 20_000, lowest: 0.2, end: 0.2, secBelow10: 0, healPerMana: 5, other: 0, otherSpells: [], curve: [{ t: 0, pct: 1 }, { t: 60, pct: 0.6 }, { t: 150, pct: 0.3 }] },
  manaGained: [],
  manaWasted: 0,
  cooldowns: [{ name: 'Mana potion', atSec: 50, manaPct: 0.6 }],
  spells: [row('Chain Heal'), row('Healing Wave')],
  overheal: { ownChoice: 0.5, othersFilled: 0.5, chainHealBounces: 0, hotTicks: 0, procHeals: 0 },
  cancels: { count: 0, secLost: 0, targetFull: 0 },
  reaction: { drops: 10, answered: 10, timed: 10, medianSec: 2 },
  tankPreheals: { bigHits: 0, covered: 0 },
  saves: 0,
  activity: 0.9,
  idleWhileNeeded: { sec: 2, ofSec: 40 },
  upkeep: [],
  dispels: 0,
  context: { raidHealers: 4, raidDtps: 2_000, healPerRaidDamage: 0.25 },
  ...part,
}) as unknown as HealerMetrics;
const mana = (part: Partial<NonNullable<HealerMetrics['mana']>>) => ({ ...usual().mana!, ...part });
const peersOf = (part: Partial<HealerMetrics> = {}) => Array.from({ length: 5 }, () => ({ ...usual(part), peer: {} })) as unknown as HealerAnalysis['peers'];
const advice = (you: Partial<HealerMetrics>, { peers = {}, deaths = [], elsewhere = false }: { peers?: Partial<HealerMetrics>; deaths?: HealerDeath[]; elsewhere?: boolean } = {}) => {
  const [me, them] = [usual(you), peersOf(peers)];
  return healerFindings(me, them, compareSpells(me, them), deaths, elsewhere);
};
const titles = (...args: Parameters<typeof advice>) => advice(...args).map((f) => f.title);

test('a healer like their peers has nothing to fix', () => {
  assert.deepEqual(titles({}), []);
});

test('no potion is a finding only for someone who ran low', () => {
  assert.deepEqual(titles({ cooldowns: [] }), ['No mana potion used']);
  assert.deepEqual(titles({ cooldowns: [], mana: mana({ lowest: 0.6 }) }), []);
  assert.deepEqual(titles({ cooldowns: [], mana: mana({ free: true, healPerMana: undefined }) }), []);
  const potions = (you: Partial<HealerMetrics>) => judgedRows(usual(you), peersOf()).find((r) => r.key === 'potions')!.higherIsBetter;
  assert.deepEqual([potions({ cooldowns: [] }), potions({ cooldowns: [], mana: mana({ lowest: 0.6 }) })], [true, undefined]);
});

test('tank preheals are compared only when there are enough of them', () => {
  const pre = (preheals: number, prehealEffective: number) => ({ tankPreheal: { preheals, reactive: 1, prehealEffective } }) as Partial<HealerMetrics>;
  const shown = (you: Partial<HealerMetrics>, peers: Partial<HealerMetrics>) => judgedRows(usual(you), peersOf(peers)).some((r) => r.key === 'preheal');
  assert.deepEqual([shown(pre(1, 0.08), pre(1, 1)), shown(pre(13, 0.5), pre(1, 1)), shown(pre(13, 0.5), pre(7, 0.2))], [false, false, true]);
});

test('a first potion too late for a second', () => {
  const at = (atSec: number, extra: Partial<HealerMetrics> = {}) => titles({ cooldowns: [{ name: 'Mana potion', atSec, manaPct: 0.3 }], ...extra });
  assert.deepEqual(at(100), ['First mana potion at 1:40: before 1:10 there was time for two']);
  assert.deepEqual(at(60), []);
  // Too full a mana bar for one in time, or too short a kill for two.
  assert.deepEqual(at(100, { mana: mana({ curve: [{ t: 0, pct: 1 }, { t: 60, pct: 0.9 }] }) }), []);
  assert.deepEqual(at(100, { durationSec: 150 }), []);
});

test('mana left from a late Innervate isn’t called mana saved', () => {
  const left = (cooldowns: HealerMetrics['cooldowns'], lowest: number) => titles({ cooldowns: [...usual().cooldowns, ...cooldowns], mana: mana({ lowest, end: 0.8 }) });
  assert.deepEqual(left([{ name: 'Innervate', atSec: 150, manaPct: 0.1, from: 'Druid' }], 0.1), ['Innervate at 2:30 of 3:20, at 10% mana: ask for it earlier']);
  assert.deepEqual(left([{ name: 'Innervate', atSec: 150, manaPct: 0.1 }], 0.1), ['Innervate at 2:30 of 3:20, at 10% mana: use it earlier']);
  // Given away: it says nothing about their own mana.
  assert.ok(!left([{ name: 'Innervate', atSec: 150, manaPct: 0.1, to: 'Other' }], 0.1).some((t) => t.startsWith('Innervate at')));
  assert.deepEqual(left([], 0.1), []);
  assert.deepEqual(left([], 0.5), ['Ended the kill with 80% mana']);
});

test('a cooldown without its talent isn’t missed', () => {
  const swift = { name: "Nature's Swiftness", atSec: 20 };
  const peers = { cooldowns: [...usual().cooldowns, swift] };
  assert.deepEqual(titles({}, { peers }), ["Nature's Swiftness not used"]);
  assert.deepEqual(titles({ untalented: ["Nature's Swiftness"] }, { peers }), []);
});

test('spells that heal less for their mana are one finding, overheal included', () => {
  const weak = { spells: [row('Chain Heal', { mana: 15_000 }), row('Healing Wave', { mana: 16_000 })] };
  assert.deepEqual(titles(weak), ['Chain Heal and Healing Wave give less healing per mana than the peers get']);
  const both = advice({ ...weak, overhealPct: 0.6 });
  assert.equal(both.length, 1);
  assert.match(both[0].detail, /overhealed by your own choice/);
  assert.match(titles({ overhealPct: 0.6 })[0], /overhealed by your own choice/);
});

test('casting less counts when it cost healing, and names the spells', () => {
  const fewer = { activity: 0.7, spells: [row('Chain Heal', { casts: 20 }), row('Healing Wave')] };
  assert.deepEqual(titles(fewer), ['Fewer Chain Heal: 6.0 casts a minute, peers 12.0']);
  const [f, ...rest] = advice({ ...fewer, hps: 400, shareOfRaid: 0.2 });
  assert.deepEqual([f.title, f.severity, rest.length], ['Casting 70% of the time, peers 90%', 'high', 0]);
  assert.match(f.detail, /Chain Heal 6\.0 \(peers 12\.0\)/);
  // The same healing with a spell less: a way to play, not a mistake.
  assert.deepEqual(titles({ spells: [row('Chain Heal', { casts: 80 }), row('Healing Wave', { casts: 2, effective: 1_000, mana: 200 })] }), []);
});

test('peers from other bosses only judge what holds on any boss', () => {
  const you = { cooldowns: [], activity: 0.5, hps: 300, shareOfRaid: 0.1, mana: mana({ secBelow10: 40, lowest: 0 }), spells: [row('Chain Heal', { mana: 30_000, casts: 10 })] };
  assert.ok(titles(you).some((t) => t.startsWith('Under 10% mana')));
  assert.deepEqual(titles(you, { elsewhere: true }), ['No mana potion used']);
});

test('deaths with time to save them are one line for all the healers', () => {
  const death = (player: string, kind: HealerDeath['kind']) => ({ player, kind, atSec: 65, secBelow50: 3, healers: [] }) as unknown as HealerDeath;
  assert.deepEqual(titles({}, { deaths: [death('Ann', 'window')] }), ['Ann died with time to save them']);
  const [f, ...rest] = advice({}, { deaths: ['Ann', 'Bo', 'Cy', 'Di', 'Ed'].map((p) => death(p, 'window')) });
  assert.deepEqual([f.title, f.severity, rest.length], ['5 deaths with time to save them', 'medium', 0]);
  assert.match(f.detail, /and 1 more\./);
  assert.deepEqual(titles({}, { deaths: [death('Ann', 'burst')] }), []);
});

test('a healer’s evening is the advice that came back', () => {
  const kill = (fight: number, name: string, habits: string[], peers = 5, killed = true) => ({ kind: 'healer', fight, kill: killed, encounter: { name }, peers: Array(peers).fill({}), findings: habits.map((habit) => ({ habit, title: `${habit} ${name}` })) }) as unknown as HealerAnalysis;
  assert.equal(healerEveningOf([kill(1, 'A', ['x'])]), undefined);
  const evening = healerEveningOf([kill(3, 'C', ['x']), kill(1, 'A', ['x', 'y']), kill(2, 'B', ['z']), kill(4, 'D', ['y'], 2), kill(5, 'E', ['y'], 5, false)])!;
  assert.deepEqual(evening, { opened: 3, habits: [{ key: 'x', label: 'x', on: ['A', 'C'], of: 3 }] });
});

test('HPS counts for less of the score with two healers', () => {
  assert.deepEqual([1, 2, 3, 4, 6].map(hpsWeight), [0.25, 0.25, 0.5, 0.5, 0.5]);
  const q = Array.from({ length: 51 }, (_, i) => i * 2);
  const measure = { beta: [0, 0, 0, 0, 0], q };
  const ref = { version: 'test', pool: 'test', specs: { 'Holy Priest': { healers: 40, kills: 40, share: 1, metrics: { hpm: measure, ownOverheal: measure, idle: measure, reaction: measure, hps: measure } } }, bosses: {} } as unknown as HealerScoreRef;
  const at = (healers: number) => healerScore({ spec: 'Holy Priest', values: { hpm: 80, ownOverheal: 20, idle: 20, reaction: 20, hps: 20 }, dtpsPerHealer: 500, healers, durationSec: 120, tankShare: 0.3, activity: 0.8 } as never, ref)!;
  const [two, four] = [at(2), at(4)];
  assert.ok(Math.abs(two.score - 65) < 1.5 && Math.abs(four.score - 50) < 1.5, `${two.score} ${four.score}`);
  assert.deepEqual([two.hpsWeight, four.hpsWeight], [0.25, 0.5]);
});
