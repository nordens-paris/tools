// The healer and tank numbers on small made-up fights: one rule per test.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { shareAgainst } from '../server/analysis/stats.ts';
import { compareHealer, reactionSec } from '../server/analysis/healer/compare.ts';
import { isYou } from '../server/analysis/healer/peers.ts';
import type { HealerFightData } from '../server/analysis/healer/data.ts';
import { healerMetrics } from '../server/analysis/healer/metrics.ts';
import { FightModel, manaOf } from '../server/analysis/healer/model.ts';
import { advicePeers } from '../shared/tankPeers.ts';
import { castGaps, formFinding, mitigationFindings, sameKillPeers, sameTarget, sunderFinding, tankFindings } from '../server/analysis/tank/compare.ts';
import type { TankFightData } from '../server/analysis/tank/data.ts';
import { bossMeleeOf, mitigationReady, rageOf, spareSunders, tankMetrics } from '../server/analysis/tank/metrics.ts';
import { SUNDER_ARMOR } from '../server/analysis/debuffCasts.ts';
import { swingSpread } from '../server/sim/tank.ts';
import { tankSpecFor } from '../server/specs/tanks.ts';
import { WclOutage, debuffsOnFilter } from '../server/wcl/fetchCore.ts';
import { deadSpans } from '../shared/death.ts';
import { INPUTS_VERSION, scoreInputs } from '../shared/healerScore.ts';
import type { TankMetrics } from '../shared/types.ts';
import { eveningOf } from '../web/src/tankEvening.ts';

const HEALER = 1;
const TANK = 2;
const OTHER = 3;
const TOTEM = 50;
const BOSS = 99;

const player = (id: number, name: string, icon: string) => ({ id, name, icon, type: icon.split('-')[0], fights: [{ id: 1 }] });
const spell = (name: string, guid = 1) => ({ name, guid, abilityIcon: 'x.jpg', type: 2 });
const mana = (cost: number) => ({ resourceActor: 1, classResources: [{ type: 0, amount: 5000, max: 10_000, cost }] });

/** A 60 s fight: a druid (or `icon`) heals a warrior with 10,000 health and another healer. */
function fight(part: Record<string, unknown[]>, icon = 'Druid-Restoration') {
  return {
    report: 'x',
    fight: { id: 1, name: 'Boss', start_time: 0, end_time: 60_000, boss: 1, kill: true },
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
  } as unknown as HealerFightData;
}
const hit = (t: number, left: number, amount = 100) => ({ timestamp: t, type: 'damage', sourceID: BOSS, targetID: TANK, amount, ability: spell('Melee'), resourceActor: 2, hitPoints: left, maxHitPoints: 10_000 });
const heal = (t: number, name: string, amount: number, extra: object = {}) => ({ timestamp: t, type: 'heal', sourceID: HEALER, targetID: TANK, amount, ability: spell(name), ...extra });
const cast = (t: number, name: string, extra: object = {}) => ({ timestamp: t, type: 'cast', sourceID: HEALER, targetID: TANK, ability: spell(name), ...extra });
const metrics = (part: Record<string, unknown[]>, icon?: string) => healerMetrics(new FightModel(fight(part, icon)), HEALER);

test("a druid's rage in bear form isn't read as mana", () => {
  // The two layouts of mana, then rage and energy as such logs have them.
  const of = (r: object) => manaOf({ classResources: [r] } as never);
  assert.deepEqual(of({ type: 0, amount: 1800, max: 9000, cost: 100 }), { current: 1800, max: 9000, cost: 100 });
  assert.deepEqual(of({ amount: 9000, max: 100, type: 1800 }), { current: 1800, max: 9000, cost: 100 });
  assert.equal(of({ amount: 230, max: 1000, type: 1 }), undefined);
  assert.equal(of({ amount: 100, max: 100, type: 3 }), undefined);
});

test('dead from a death to the first own cast after it', () => {
  assert.deepEqual(deadSpans([10_000], [5_000, 10_500, 30_000]), [{ from: 10_000, to: 30_000 }], 'a cast within a second of the death was already on its way');
  assert.deepEqual(deadSpans([10_000], []), [{ from: 10_000, to: Infinity }]);
  assert.deepEqual(deadSpans([10_000, 40_000], [30_000]), [{ from: 10_000, to: 30_000 }, { from: 40_000, to: Infinity }]);

  const model = new FightModel(fight({ deaths: [{ timestamp: 10_000, type: 'death', targetID: HEALER }], casts: [cast(30_000, 'Rejuvenation')], healing: [heal(31_000, 'Rejuvenation', 100, { tick: true })] }));
  assert.deepEqual([model.alive(HEALER, 5_000), model.alive(HEALER, 20_000), model.alive(HEALER, 30_000)], [true, false, true]);
  assert.equal(model.deadSec(HEALER), 20);
  assert.equal(model.livedOn(HEALER, 6_000, 5_000), false);
  assert.equal(model.livedOn(HEALER, 40_000, 5_000), true);
  assert.equal(healerMetrics(model, HEALER).deadAtEnd, undefined);
  assert.equal(metrics({ deaths: [{ timestamp: 10_000, type: 'death', targetID: HEALER }], healing: [heal(5_000, 'Healing Touch', 100)] }).deadAtEnd, true);
});

test("Healing Stream Totem heals for its shaman, without the totem's mana", () => {
  const data = fight({ healing: [heal(1_000, 'Chain Heal', 1000), heal(2_000, 'Healing Stream', 500, { sourceID: TOTEM, tick: true, resourceActor: 1, classResources: [{ type: 0, amount: 1, max: 1, cost: 0 }] })], casts: [cast(500, 'Healing Stream Totem', mana(100)), cast(900, 'Chain Heal', mana(400))] }, 'Shaman-Restoration');
  const without = healerMetrics(new FightModel(data), HEALER);
  const m = healerMetrics(new FightModel({ ...data, pets: [{ id: TOTEM, owner: HEALER }] }), HEALER);
  assert.deepEqual([without.effective, m.effective], [1000, 1500]);
  assert.equal(m.mana!.max, 10_000);
  const totem = m.spells.find((s) => s.name === 'Healing Stream Totem')!;
  assert.deepEqual([totem.casts, totem.effective], [1, 500]);
  assert.equal(m.mana!.other, 0, 'the totem healed, so its mana was for healing');
});

test("the raid's damage is counted with and without absorbs", () => {
  const model = new FightModel(fight({ damage: [{ ...hit(1_000, 5_000, 600), absorbed: 300 }] }));
  assert.deepEqual([model.raidDtps, model.raidDtpsRanked], [15, 10]);
});

test('healing per mana leaves out mana on spells that never heal', () => {
  const m = metrics({ healing: [heal(2_000, 'Healing Touch', 3000)], casts: [cast(2_000, 'Healing Touch', mana(600)), cast(5_000, 'Remove Curse', mana(150)), cast(8_000, 'Rejuvenation', mana(400))] });
  assert.equal(m.mana!.spent, 1150);
  assert.deepEqual([m.mana!.other, m.mana!.otherSpells], [150, [{ name: 'Remove Curse', amount: 150 }]]);
  assert.equal(m.mana!.healPerMana, 3);
});

test('a heal over time answers a drop, one already under way gives no time', () => {
  const buff = (t: number, name: string) => ({ timestamp: t, type: 'applybuff', sourceID: HEALER, targetID: TANK, ability: spell(name) });
  const m = metrics({
    damage: [hit(1_000, 9_000), hit(10_000, 4_000), hit(20_000, 9_000), hit(21_000, 4_000), hit(30_000, 9_000), hit(31_000, 4_000)],
    healing: [heal(23_000, 'Healing Touch', 1000)],
    casts: [
      cast(12_000, 'Rejuvenation'), // 2 s after the first drop
      { ...cast(20_500, 'Healing Touch'), type: 'begincast' }, // before the second
      cast(23_000, 'Healing Touch'),
    ],
    buffs: [buff(12_000, 'Rejuvenation'), buff(32_000, 'Rejuvenation')], // the last without a cast: a proc
  });
  assert.deepEqual([m.reaction.drops, m.reaction.answered, m.reaction.timed, m.reaction.medianSec], [3, 2, 1, 2]);
  assert.ok(Math.abs(m.reaction.firstResponder! - 2 / 3) < 1e-9);
});

test('drops while the healer was dead are left out', () => {
  const part = { damage: [hit(1_000, 9_000), hit(10_000, 4_000)], healing: [heal(500, 'Healing Touch', 100)] };
  assert.equal(metrics(part).reaction.drops, 1);
  assert.equal(metrics({ ...part, deaths: [{ timestamp: 5_000, type: 'death', targetID: HEALER }] }).reaction.drops, 0);
});

test('overheal of a heal over time is judged over its whole run, and the causes add up', () => {
  const tick = (t: number, amount: number, overheal: number) => heal(t, 'Rejuvenation', amount, { tick: true, overheal });
  const run = (left: number) =>
    metrics({
      damage: [hit(1_000, left)],
      casts: [cast(2_000, 'Rejuvenation')],
      buffs: [{ timestamp: 2_000, type: 'applybuff', sourceID: HEALER, targetID: TANK, ability: spell('Rejuvenation') }],
      healing: [tick(5_000, 250, 250), tick(8_000, 0, 500), tick(11_000, 0, 500)],
    }).overheal;
  // 1,500 in it. 500 missing: 1,000 too much. 5,000 missing: someone else filled it.
  const small = run(9_500);
  assert.ok(Math.abs(small.ownChoice - 1000 / 1250) < 1e-9);
  assert.equal(run(5_000).ownChoice, 0);
  assert.equal(run(5_000).hotTicks, 1);
  assert.ok(Math.abs(small.ownChoice + small.othersFilled + small.chainHealBounces + small.hotTicks + small.procHeals - 1) < 1e-9);
});

test('overheal is judged from the cast that made the heal, not a later one', () => {
  const start = (t: number) => ({ ...cast(t, 'Healing Touch'), type: 'begincast' });
  // Begun at 1,000 missing; another cast begins, at full health, before the first has landed.
  const m = metrics({
    damage: [hit(1_000, 9_000), hit(4_050, 10_000, 0)],
    casts: [start(2_000), cast(4_000, 'Healing Touch'), start(4_100)],
    healing: [heal(4_200, 'Healing Touch', 100, { overheal: 900 })],
  });
  assert.equal(m.overheal.ownChoice, 0);
  assert.equal(m.overheal.othersFilled, 1);
});

test('upkeep counts how many had it at a time, also from before the pull', () => {
  const buff = (t: number, type: string, targetID: number) => ({ timestamp: t, type, sourceID: HEALER, targetID, ability: spell('Rejuvenation') });
  const m = metrics({ healing: [heal(1_000, 'Healing Touch', 100)], buffs: [buff(15_000, 'refreshbuff', TANK), buff(30_000, 'removebuff', TANK), buff(30_000, 'applybuff', OTHER)] });
  const [r] = m.upkeep;
  assert.deepEqual([r.targets, r.average, r.uptime], [2, 1, 0.5]);
});

test('the score needs three timed reactions, and says how its inputs were measured', () => {
  const m = metrics({ healing: [heal(1_000, 'Healing Touch', 100)] });
  const at = (timed: number) => scoreInputs({ ...m, reaction: { drops: 5, answered: timed, timed, medianSec: 2 } });
  assert.deepEqual([at(2).values.reaction, at(3).values.reaction, at(3).v], [undefined, 2, INPUTS_VERSION]);
  // Dispels only: no healing per mana rather than 0.
  assert.equal(at(3).values.hpm, undefined);
});

test('a share is compared with all the peers’ tries together, and with luck', () => {
  // A druid's drops on Gharalis against five short kills: the median peer answered 67%, but together they answered 6 of 15.
  const peers = [[2, 6], [1, 1], [2, 3], [0, 4], [1, 1]].map(([hits, of]) => ({ hits, of }));
  const s = shareAgainst({ hits: 12, of: 27 }, peers);
  assert.equal(s.pooled, 0.4);
  assert.deepEqual(s.peers, [2 / 6, null, 2 / 3, 0, null]);
  assert.ok(Math.abs(s.you! - s.pooled!) < s.luck);
  // Peers without a single crushing blow still leave room for one by chance, not for ten.
  const none = Array.from({ length: 5 }, () => ({ hits: 0, of: 20 }));
  const far = (hits: number) => hits / 40 > shareAgainst({ hits, of: 40 }, none).luck;
  assert.deepEqual([far(1), far(10)], [false, true]);
  assert.deepEqual(shareAgainst({ hits: 0, of: 0 }, []), { you: null, peers: [], pooled: null, luck: 0 });
});

test('debuffs on some enemies only, and one player’s', () => {
  assert.equal(debuffsOnFilter([20, 10, 20]), 'target.id in (10, 20)');
  assert.equal(debuffsOnFilter([10], 'Bo'), 'target.id in (10) and source.name="Bo"');
});

/** A tank the boss swung at, each swing with the armor they had. */
function tank(icon: string, armors: [t: number, armor: number][], buffs: { name: string; from: number; to: number }[], pullArmor: number) {
  const raid = fight({
    damage: armors.map(([t, armor]) => ({ ...hit(t, 5_000, 1000), absorbed: 500, hitType: 1, armor })),
    combatants: [{ sourceID: TANK, armor: pullArmor, stamina: 300 }],
    meleeTaken: [{ id: TANK, name: 'Tank', icon, total: 100, sources: [{ name: 'Boss', total: 100, type: 'Boss' }] }],
  });
  raid.players[1] = player(TANK, 'Tank', icon) as never;
  const auras = buffs.map((b) => ({ name: b.name, guid: 1, abilityIcon: 'x.jpg', totalUptime: b.to - b.from, totalUses: 1, bands: [{ startTime: b.from, endTime: b.to }] }));
  return tankMetrics({ raid, tank: raid.players[1], enemies: [{ id: BOSS, name: 'Boss', type: 'Boss', boss: true }], done: [], buffs: { auras, totalTime: 60_000 }, bossDebuffs: { auras: [], totalTime: 60_000 } } as unknown as TankFightData);
}

test('effective health is without an armor potion, whichever hits it covered', () => {
  const stoneshield = (to: number) => [{ name: 'Defensive Stance', from: 0, to: 60_000 }, { name: 'Greater Stoneshield', from: 0, to }];
  const covered = tank('Warrior-Protection', [[1_000, 8_000], [2_000, 8_000], [50_000, 6_000]], stoneshield(30_000), 8_000).survivability;
  const mostlyNot = tank('Warrior-Protection', [[1_000, 8_000], [40_000, 6_000], [50_000, 6_000]], stoneshield(30_000), 8_000).survivability;
  assert.equal(covered.effectiveHealth, mostlyNot.effectiveHealth);
  assert.deepEqual([covered.armorPotion?.name, covered.armorPotion?.uptime], ['Greater Stoneshield Potion', 0.5]);
  assert.ok(covered.armorPotion!.effectiveHealth > covered.effectiveHealth);
  assert.equal(tank('Warrior-Protection', [[1_000, 6_000]], [], 6_000).survivability.armorPotion, undefined);
});

test('a potion drunk before the pull counts as used, one drunk in the kill only once', () => {
  const buffs = (from: number) => [{ name: 'Defensive Stance', from: 0, to: 60_000 }, { name: 'Greater Stoneshield', from, to: 60_000 }];
  assert.deepEqual(tank('Warrior-Protection', [[1_000, 8_000]], buffs(0), 8_000).cooldowns.map((c) => [c.name, c.prePull]), [['Greater Stoneshield Potion', true]]);
  assert.equal(tank('Warrior-Protection', [[1_000, 8_000]], buffs(1), 8_000).cooldowns.length, 1);
  // Up later without a cast in the log: not from before the pull.
  assert.deepEqual(tank('Warrior-Protection', [[1_000, 8_000]], buffs(20_000), 8_000).cooldowns, []);
});

test('effective health is without a healer’s armor proc, whichever hits it covered', () => {
  const buffs = (from: number, to: number) => [{ name: 'Defensive Stance', from: 0, to: 60_000 }, { name: 'Ancestral Fortitude', from, to }];
  // Up for most hits, and the pull's armor has it too.
  assert.equal(tank('Warrior-Protection', [[1_000, 10_000], [2_000, 10_000], [50_000, 8_000]], buffs(0, 30_000), 10_000).survivability.armor, 8_000);
  assert.equal(tank('Warrior-Protection', [[1_000, 8_000], [40_000, 10_000]], buffs(30_000, 60_000), 8_000).survivability.armor, 8_000);
  // Up for every hit: nothing else to go by.
  assert.equal(tank('Warrior-Protection', [[1_000, 10_000]], buffs(0, 60_000), 8_000).survivability.armor, 10_000);
});

test('a bear who pulled in caster form is measured in bear form', () => {
  const bear = [{ name: 'Dire Bear Form', from: 5_000, to: 60_000 }];
  const hits: [number, number][] = [[1_000, 2_000], [10_000, 10_000], [20_000, 10_000]];
  assert.equal(tank('Druid-Guardian', hits, bear, 2_000).survivability.armor, 10_000);
});

test('Shield Block is judged by how much of the swings it covered, against the peers', () => {
  const at = (swingsCovered: number, crushesUncovered: number) => ({ role: 'main', swings: { total: 100, crush: crushesUncovered }, mitigation: [{ name: 'Shield Block', uptime: swingsCovered, swingsCovered, crushesCovered: 0, crushesUncovered, critsUncovered: 0 }] }) as unknown as TankMetrics;
  const severity = (you: TankMetrics, peers: TankMetrics[]) => mitigationFindings(you, peers, { coversCrits: true }).map((f) => f.severity);
  const peers = [at(0.8, 2), at(0.8, 2), at(0.82, 2)];
  assert.ok(!severity(at(0.8, 3), peers).includes('high'), 'as good as the peers');
  assert.ok(severity(at(0.3, 7), peers).includes('high'), 'far behind them');
});

test('crits and crushing blows while Shield Block was down are one finding', () => {
  const crits = (n: number, crushes = 0) => {
    const t = tank('Warrior-Protection', [[1_000, 6_000]], [{ name: 'Defensive Stance', from: 0, to: 60_000 }, { name: 'Shield Block', from: 30_000, to: 60_000 }], 6_000);
    return { ...t, swings: { ...t.swings, crit: n }, mitigation: t.mitigation.map((m) => ({ ...m, critsUncovered: n, crushesUncovered: crushes })) };
  };
  const found = (n: number, crushes?: number) => tankFindings(crits(n, crushes), [], tankSpecFor('Warrior-Protection')!).map((f) => [f.severity, f.title]);
  assert.deepEqual(found(0), []);
  assert.deepEqual(found(1), [['low', '1 crit while Shield Block was down']]);
  assert.deepEqual(found(2, 3), [['high', '2 crits and 3 crushing blows while Shield Block was down']]);
  // Nothing a bear presses stops crits: no advice.
  const bear = tank('Druid-Guardian', [[1_000, 6_000]], [{ name: 'Dire Bear Form', from: 0, to: 60_000 }], 6_000);
  assert.deepEqual(tankFindings({ ...bear, swings: { ...bear.swings, crit: 5 } }, [], tankSpecFor('Druid-Guardian')!), []);
});

test('Shield Block that was ready: off cooldown, with the rage for it', () => {
  const rage = (t: number, amount: number) => ({ timestamp: t, type: 'cast', sourceID: TANK, resourceActor: 1, classResources: [{ type: 1, amount, max: 1000 }] }) as never;
  const at = rageOf(TANK, [rage(1_000, 50), rage(5_000, 200), { ...(rage(6_000, 900) as object), sourceID: OTHER } as never]);
  assert.deepEqual([at(500), at(1_500), at(7_000)], [undefined, 5, 20]);
  const ready = mitigationReady({ cooldownSec: 5, rage: 10 }, [{ startTime: 10_000, endTime: 12_000 }], [10_000], at);
  // Too little rage, enough, up, on cooldown, ready again.
  assert.deepEqual([2_000, 6_000, 11_000, 14_000, 15_000].map(ready), [false, true, false, false, true]);
});

test('a Sunder Armor on five fresh stacks is spare', () => {
  const s = (timestamp: number, type: string, stack?: number, sourceID = TANK) => ({ timestamp, type, sourceID, targetID: BOSS, stack, ability: spell('Sunder Armor', SUNDER_ARMOR.id) }) as never;
  const five = [s(0, 'applydebuff'), s(1_000, 'cast'), s(1_000, 'applydebuffstack', 4), s(2_000, 'cast')];
  assert.deepEqual(spareSunders([...five, s(2_100, 'applydebuffstack', 5), s(5_000, 'cast'), s(25_000, 'cast'), s(26_000, 'cast', undefined, OTHER), s(27_000, 'cast')], TANK), [5_000, 27_000]);
  // Run out: building again.
  assert.deepEqual(spareSunders([...five, s(2_100, 'applydebuffstack', 5), s(33_000, 'removedebuff'), s(34_000, 'cast'), s(35_000, 'cast')], TANK), []);
});

test('a tank on adds is compared with those on the same add', () => {
  const on = (role: string, tankedNpc?: number) => ({ role, tankedNpc }) as TankMetrics;
  assert.ok(sameTarget(on('adds', 5), on('adds', 5)));
  assert.ok(!sameTarget(on('adds', 5), on('adds', 6)) && !sameTarget(on('adds', 5), on('main', 1)) && !sameTarget(on('main', 1), on('adds', 5)));
  // Off-tank or main, one boss of a council or another: the boss.
  assert.ok(sameTarget(on('main', 1), on('off', 2)));
});

test('five Sunder Armor are judged by how many of them the tank cast', () => {
  const found = (own: number, fiveSec: number | undefined, dpsWarriors = 0) =>
    sunderFinding({ role: 'main', opener: { sunders: { on: 'Boss', own, fiveSec, others: [], missed: 0, dpsWarriors } } } as never);
  assert.equal(found(5, 15), undefined);
  assert.equal(found(5, 25)?.severity, 'medium');
  assert.equal(found(2, 15)?.severity, 'medium');
  assert.equal(found(5, undefined)?.title, 'Boss never had five Sunder Armor, usually 15 s');
  // As usual for all five alone, but two Fury Warriors could have helped.
  assert.match(found(5, 15, 2)!.title, /^For the raid: /);
});

test('bear form is judged on main tanks, while the boss is on them, against the peers', () => {
  const bear = (role: string, on: number, cat = 0) => ({ role, tankAuraOnSwings: on, tankAuraUptime: 0.3, catFormOnSwings: cat }) as TankMetrics;
  const peers = [1, 1, 0.98].map((v) => bear('main', v));
  const druid = tankSpecFor('Druid-Guardian')!;
  assert.equal(formFinding(bear('off', 0.3), peers, druid), undefined);
  assert.equal(formFinding(bear('main', 0.95), peers, druid), undefined);
  assert.match(formFinding(bear('main', 0.6, 0.4), peers, druid)!.detail, /Cat Form for 40%/);
  assert.equal(formFinding(bear('main', 0.6), peers.map(() => bear('main', 0.65)), druid), undefined);
});

test('abilities cast less than the peers, by what they are worth in threat', () => {
  const t = (casts: Record<string, number>, shares: Record<string, number> = {}) =>
    ({ casts: Object.entries(casts).map(([name, perMin]) => ({ name, perMin })), threat: { byAbility: Object.entries(shares).map(([name, share]) => ({ name, share })) } }) as unknown as TankMetrics;
  const peers = [1, 2, 3].map(() => t({ Execute: 3, Revenge: 6, 'Sunder Armor': 9, 'Shield Slam': 5 }, { Execute: 0.08, Revenge: 0.2, 'Sunder Armor': 0.3, 'Shield Slam': 0.25 }));
  const gaps = castGaps(t({ Revenge: 3, 'Sunder Armor': 1, 'Shield Slam': 4.5 }), peers);
  assert.deepEqual(gaps.map((g) => [g.name, g.you, g.peers]), [['Revenge', 3, 6], ['Execute', 0, 3]]);
});

test('the simmed boss swings as often as it did in the log', () => {
  const metrics = (total: number, deadSec?: number) => ({ swings: { total }, bossMelee: { swingGapSec: 2 }, deadSec }) as unknown as TankMetrics;
  const spread = (total: number, deadSec?: number) => swingSpread({ metrics: metrics(total, deadSec), durationSec: 100 }, { swingGapSec: 1.5 });
  assert.deepEqual([spread(50), spread(60), spread(25), spread(25, 50), spread(0)], [1, 1, 2, 1, 30]);
});

test('a boss that swung too few times at one tank is read from several kills', () => {
  const swings = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ timestamp: from + i * 2_000, hitType: 1, unmitigatedAmount: 1_000 })) as never[];
  assert.equal(bossMeleeOf(swings(6)), undefined);
  assert.deepEqual(bossMeleeOf(swings(6), swings(8, 500)), { swingGapSec: 2, dualWield: false, hitBeforeArmor: 1_000, swings: 14 });
});

test('what a tank does all evening shows from two kills on', () => {
  const kill = (fight: number, name: string, covered: number, otherTarget?: true) => {
    const m = (swingsCovered: number) => ({ role: 'main', className: 'Warrior', mitigation: [{ name: 'Shield Block', swingsCovered }], casts: [{ name: 'Execute', perMin: 2 }], gcdShare: 0.8, threat: { onTanked: 1_000 }, opener: { gcds: 6 } });
    return { kind: 'tank', fight, encounter: { name }, you: m(covered), peers: [0.7, 0.8, 0.8].map((c) => ({ ...m(c), peer: { otherTarget } })) } as never;
  };
  assert.equal(eveningOf([kill(1, 'A', 0.3)]), undefined);
  const { opened, habits } = eveningOf([kill(3, 'C', 0.75), kill(1, 'A', 0.3), kill(2, 'B', 0.4), kill(4, 'D', 0.1, true)])!;
  // The kill whose peers tanked something else can't tell.
  assert.deepEqual([opened, habits], [4, [{ key: 'coverage', label: 'Shield Block below your peers', on: ['A', 'B'], of: 3 }]]);
});

test('advice needs three peers on the same enemy, unless the whole group is smaller', () => {
  const group = (same: number, other: number) => [...Array(same).fill({ peer: {} }), ...Array(other).fill({ peer: { otherTarget: true } })];
  const left = (same: number, other: number) => advicePeers(group(same, other)).length;
  assert.deepEqual([left(5, 0), left(3, 2), left(2, 3), left(0, 5)], [5, 3, 0, 0]);
  // The other tanks of a raid without ranked peers.
  assert.deepEqual([left(1, 0), left(2, 0), left(0, 0)], [1, 2, 0]);
});

test('a reaction time needs three reactions', () => {
  const at = (timed: number) => reactionSec({ reaction: { drops: 5, answered: 5, timed, medianSec: 2 } });
  assert.deepEqual([at(1), at(2), at(3)], [null, null, 2]);
});

test("peers: your own kills elsewhere aren't, and an outage isn't 'nobody found'", async () => {
  const you = { name: 'Hylda Holy', server: 'PvP' };
  assert.deepEqual([isYou(you, 'Hylda Holy', 'pvp'), isYou(you, 'Hylda Holy', undefined), isYou(you, 'Hylda Holy', 'Normal'), isYou(you, 'Someone Else', 'PvP'), isYou(undefined, 'Hylda Holy', 'PvP')], [true, true, false, false, false]);

  const model = new FightModel(fight({ healing: [heal(1_000, 'Rejuvenation', 1000)], casts: [cast(500, 'Rejuvenation', mana(100))] }));
  const group = { match: 'close', description: '', raidsChecked: 1, you: {}, peers: [{ name: 'Peer', report: 'y', fight: 1, raid: {} }] } as never;
  const compare = (err: Error) => compareHealer({ fights: () => Promise.reject(err) } as never, model, HEALER, group, { start: 0 } as never);
  await assert.rejects(compare(new WclOutage('Warcraft Logs is rate limiting your key')), /rate limiting your key/);
  assert.match((await compare(new Error('This report is private.'))).warnings.join(), /Skipped Peer: This report is private/);

  // The other tanks in your own kill, the last resort: one that can't be read is skipped, an outage isn't.
  const raid = { tanks: [1, 2], healers: new Map(), deaths: () => [], durationSec: 60, icon: () => 'Warrior-Protection', players: new Map() } as never;
  const report = { fights: [{ id: 1, boss: 1, name: 'Boss', start_time: 0, end_time: 60_000 }], friendlies: [{ id: 2, name: 'Other', type: 'Warrior', icon: 'Warrior-Protection', fights: [{ id: 1 }] }], enemies: [] } as never;
  const refuse = (err: Error) => () => Promise.reject(err);
  const others = (err: Error) => sameKillPeers({ events: refuse(err), table: refuse(err), buffs: refuse(err), debuffsOn: refuse(err), bossDebuffs: refuse(err) } as never, 'x', 1, report, raid, 1, tankSpecFor('Warrior-Protection')!, 2);
  await assert.rejects(others(new WclOutage('Warcraft Logs is rate limiting your key')), /rate limiting your key/);
  assert.deepEqual(await others(new Error('This report is private.')), []);
});
