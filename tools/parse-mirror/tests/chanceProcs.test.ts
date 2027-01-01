// Procs counted one by one (Windfury Totem, Clearcasting, overloads): more or fewer than the sim gives for the same hits or casts is luck.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import { chanceRolls } from '../server/analysis/procSpells.ts';
import { withTalent } from '../server/data/talents.ts';
import { abilityRows } from '../server/sim/abilities.ts';
import { chanceProcLuck, worthOf } from '../server/sim/chanceProcs.ts';
import type { SimPlayerMetrics } from '../server/sim/runner.ts';
import { specs } from '../server/specs/index.ts';
import type { WclEvent } from '../server/wcl/types.ts';
import { chanceDps } from '../shared/dpsGap.ts';

const spec = (key: string) => specs.find((s) => s.key === key)!;
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const ITERATIONS = 10;
const SEC = 100;

const outcome = (name: string, landed: number, avg = 100) => ({ name, total: landed * avg, landed, crits: 0, avoided: 0, normalAvg: avg, critAvg: 0 });
const raw = (o: { outcomes?: ReturnType<typeof outcome>[]; casts?: Record<string, number>; buffs?: [number, number][]; talents?: string; chanceRolls?: PlayerFightRaw['chanceRolls'] }) =>
  ({
    outcomes: o.outcomes ?? [],
    ...(o.chanceRolls ? { chanceRolls: o.chanceRolls } : {}),
    fight: { durationSec: SEC, talents: o.talents ?? '--', casts: Object.entries(o.casts ?? {}).map(([name, casts]) => ({ name, casts })), buffs: (o.buffs ?? []).map(([id, uses]) => ({ id, uses })) },
  }) as unknown as PlayerFightRaw;
/** Per iteration: hits of 100 damage. */
const hits = (n: number) => [{ hits: n * ITERATIONS, damage: n * ITERATIONS * 100 }];
const WINDFURY = { spellId: 10610 };
const swing = (tag: number, n: number) => ({ id: { otherId: 'OtherActionAttack', tag }, targets: hits(n) });

test('Windfury Totem is held against the swings that were there, the off hand’s left out', () => {
  // The sim: 60 main-hand and 40 off-hand swings, 12 Windfury hits: one in five of the main hand's.
  const sim = { actions: [swing(14, 60), swing(15, 40), { id: WINDFURY, targets: hits(12) }], auras: [] } as unknown as SimPlayerMetrics;
  const luck = (melee: number, got: number, hasTotem = true) => chanceProcLuck(raw({ outcomes: [outcome('Melee', melee), outcome('Windfury Totem', got)] }), spec('warrior-fury'), sim, ITERATIONS, [], hasTotem);
  const [row] = luck(50, 10).rows;
  close(row.expected, 6);
  // Four over, 100 damage each in 100 seconds.
  close(row.dps!, 4);
  assert.deepEqual([row.got, row.casts, row.hits], [10, 4, 'Windfury Totem']);
  // Half the swings and half the procs: no luck at all.
  close(luck(50, 6).rows[0].dps!, 0);
  // None where many were due, or far more than chance gives: the totem or the log, not luck.
  assert.deepEqual([luck(100, 0).rows, luck(50, 30).rows], [[], []]);
  // By chance alone: 30 rolls at one in five.
  close(luck(50, 6).seDps, Math.sqrt(6 * 0.8));
  // What it gives beyond its hits comes from the sim without it: 24 DPS for the 12 DPS of its hits, so each is worth double. A shaman's own can't be left out.
  const [simmed] = luck(50, 10).simmed;
  assert.equal(simmed.without, 'windfuryTotem');
  close(worthOf(simmed, sim, sim, 24).dps, 2);
  // Less than its own damage, or far more, is the sims' noise.
  assert.deepEqual([worthOf(simmed, sim, sim, 3).dps, worthOf(simmed, sim, sim, 240).dps], [1, 2.5]);
  assert.deepEqual(luck(50, 10, false).simmed, []);
});

test('a buff’s procs are held against the casts that roll for it, and one is worth the cast it gives at most', () => {
  const FIREBALL = 10151;
  const [CLEARCASTING, MISSILES, BARRAGE] = [12536, 25345, 400589];
  const sim = { actions: [{ id: { spellId: FIREBALL }, targets: [{ casts: 50 * ITERATIONS, hits: 50 * ITERATIONS, damage: 50 * ITERATIONS * 1000 }] }, { id: { spellId: MISSILES }, targets: [{ casts: 5 * ITERATIONS, hits: 5 * ITERATIONS, damage: 5 * ITERATIONS * 1000 }] }], auras: [{ id: { spellId: CLEARCASTING }, procsAvg: 5.5 }, { id: { spellId: BARRAGE }, procsAvg: 5 }] } as unknown as SimPlayerMetrics;
  const mage = spec('mage-fire');
  const talents = withTalent('Mage', '--', 'Missile Barrage', 3);
  const luck = (casts: Record<string, number>, got: number, t = talents) => chanceProcLuck(raw({ casts, buffs: [[CLEARCASTING, got], [BARRAGE, got]], talents: t }), mage, sim, ITERATIONS, []);
  const { rows, simmed } = luck({ Fireball: 40 }, 7);
  assert.deepEqual(rows.map((r) => [r.name, r.got, r.expected, r.casts]), [['Missile Barrage', 7, 4, 3], ['Clearcasting', 7, 4, undefined]]);
  // Saved mana has no DPS, so no sim either.
  assert.deepEqual([rows[1].dps, simmed.length, simmed[0].row, simmed[0].off], [undefined, 1, 0, 3]);
  assert.deepEqual(simmed[0].without, { talent: 'Missile Barrage', rank: 1 });
  const without = { actions: [], auras: [] } as unknown as SimPlayerMetrics;
  assert.equal(worthOf(simmed[0], sim, without, 20).dps, 4);
  // A cast is 1,000 damage: 10 DPS here.
  assert.deepEqual([worthOf(simmed[0], sim, without, 500).dps, worthOf(simmed[0], sim, without, -5).dps], [10, 0]);
  // Without the talent, and Clearcasting where area spells are many.
  const names = (l: ReturnType<typeof luck>) => l.rows.map((r) => r.name);
  assert.deepEqual([names(luck({ Fireball: 40 }, 7, '--')), names(luck({ Fireball: 30, Flamestrike: 10 }, 5))], [['Clearcasting'], ['Missile Barrage']]);
});

test('overloads are counted by their own spell and are damage of the bolt they came with', () => {
  const at = (timestamp: number, guid: number, more = {}) => ({ type: 'damage', timestamp, sourceID: 7, targetID: 1, amount: 100, hitType: 1, ability: { guid, name: '' }, ...more }) as unknown as WclEvent;
  const landed = (e: WclEvent) => e.hitType === 1;
  const shaman = spec('shaman-elemental');
  const rolls = chanceRolls({ procs: shaman.chanceProcs, source: 7, landed, damageEvents: [at(1, 15208), at(1, 408477), at(2, 15208), at(3, 10605), at(3, 10605, { targetID: 2 }), at(4, 15208, { sourceID: 8 })] });
  assert.deepEqual([rolls['Lightning Bolt overload'], rolls['Chain Lightning overload']], [{ rolls: 2, got: 1 }, { rolls: 1, got: 0 }]);
  // The sim: 20 bolts of 100 and 4 overloads of 50.
  const sim = { actions: [{ id: { spellId: 15208 }, targets: [{ casts: 200, hits: 200, damage: 20_000 }] }, { id: { spellId: 15208, tag: 6 }, targets: [{ hits: 40, damage: 2000 }] }], auras: [] } as unknown as SimPlayerMetrics;
  const mine = raw({ outcomes: [outcome('Lightning Bolt', 24, 22_000 / 240)], casts: { 'Lightning Bolt': 20 }, chanceRolls: { 'Lightning Bolt overload': { rolls: 10, got: 4 } } });
  const { rows } = chanceProcLuck(mine, shaman, sim, ITERATIONS, []);
  close(rows[0].expected, 2);
  close(rows[0].dps!, (2 * 50) / SEC);
  // In Play by ability it's luck on the bolt, not more casts of it.
  const bolt = abilityRows(mine, sim, ITERATIONS, { abilities: [], spellProcs: rows }).find((r) => r.name === 'Lightning Bolt')!;
  close(bolt.luckDps, 1);
  assert.equal(bolt.procCasts, undefined);
});

test('a white hit rolls each time, any other attack once however many it hits', () => {
  const hit = (timestamp: number, guid: number, name: string, hitType = 1) => ({ type: 'damage', timestamp, sourceID: 7, hitType, ability: { guid, name } }) as unknown as WclEvent;
  const damageEvents = [hit(1, 1, 'Melee'), hit(1, 1, 'Melee'), hit(2, 1, 'Melee', 7), hit(3, 17364, 'Stormstrike'), hit(3, 17364, 'Stormstrike')];
  assert.deepEqual(chanceRolls({ procs: spec('shaman-enhancement').chanceProcs, damageEvents, source: 7, landed: (e) => e.hitType === 1 }), { 'Maelstrom Weapon': { rolls: 3 } });
});

test('hits from more procs are out of the share of the sim in Play by ability', () => {
  const sim = { actions: [swing(14, 50), { id: WINDFURY, targets: hits(10) }], auras: [] } as unknown as SimPlayerMetrics;
  const mine = raw({ outcomes: [outcome('Melee', 50), outcome('Windfury Totem', 14)] });
  const { rows } = chanceProcLuck(mine, spec('warrior-arms'), sim, ITERATIONS, [], false);
  const windfury = abilityRows(mine, sim, ITERATIONS, { abilities: [], spellProcs: rows }).find((r) => r.name === 'Windfury Totem')!;
  assert.deepEqual([windfury.byHits, windfury.casts, windfury.procCasts, windfury.luckDps], [true, 14, 4, 0]);
});

test('chance alone covers the procs too', () => {
  close(chanceDps({ critSeDps: 3, avoidSeDps: 4, procSeDps: 12 })!, 1.96 * 13);
  close(chanceDps({ critSeDps: 3, avoidSeDps: 4 })!, 1.96 * 5);
});
