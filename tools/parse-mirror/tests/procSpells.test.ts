// Spells only cast on a proc: how many procs a kill had, and what more or fewer than expected of them says about luck.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import { procEventsFilter, procUses } from '../server/analysis/procSpells.ts';
import { withTalent } from '../server/data/talents.ts';
import { worthOf } from '../server/sim/chanceProcs.ts';
import { spellProcLuck } from '../server/sim/procs.ts';
import type { SimPlayerMetrics } from '../server/sim/runner.ts';
import { specs } from '../server/specs/index.ts';
import type { WclEvent } from '../server/wcl/types.ts';

const spec = (key: string) => specs.find((s) => s.key === key)!;
const [lock, fire] = [spec('warlock-affliction'), spec('mage-fire')];
const ME = 7;
const CORRUPTION = 11672;
const bands = (n: number) => Array.from({ length: n }, (_, i) => ({ startTime: i * 10_000, endTime: i * 10_000 + 3000 }));
const aura = (guid: number, n: number, totalUses = n) => ({ guid, name: '', totalUses, totalUptime: 0, bands: bands(n) }) as never;

test('Shadow Trance is counted from its events, Heating Up from how often it came up', () => {
  const tick = (t: number, amount = 100, sourceID = ME) => ({ type: 'damage', timestamp: t, sourceID, targetID: 1, amount, tick: true, ability: { guid: CORRUPTION, name: 'Verderbnis' } }) as unknown as WclEvent;
  const proc = (t: number, type: string, targetID = ME) => ({ type, timestamp: t, targetID, ability: { guid: 17941, name: '' } }) as unknown as WclEvent;
  const args = { source: ME, start: 0, end: 100_000 };
  // A log in another language; one tick absorbed to nothing and one of another warlock's don't roll. A proc while it was up still came.
  const [use] = procUses({ ...args, procs: lock.procSpells, auras: [aura(17941, 2)], damageEvents: [tick(1), tick(2), tick(3, 0), tick(4, 100, 8)], events: [proc(1, 'applybuff'), proc(2, 'refreshbuff'), proc(3, 'removebuff'), proc(4, 'applybuff', 8)], casts: [{ name: 'Shadow Bolt', casts: 3 }] });
  assert.deepEqual([use.uses, use.casts, use.only, use.rolls, use.got], [2, 3, true, 2, 2]);
  // Every stack is a use to Warcraft Logs. A mage who casts it all the time doesn't wait for the proc.
  const pyro = (casts: number) => procUses({ ...args, procs: fire.procSpells, auras: [aura(400625, 4, 14)], damageEvents: [], events: [], casts: [{ name: 'Pyroblast', casts }] })[0];
  assert.deepEqual([pyro(4).uses, pyro(4).only, pyro(20).only], [4, true, undefined]);
  // Without the talent there's nothing to say.
  assert.deepEqual(procUses({ ...args, procs: fire.procSpells, auras: [], damageEvents: [], events: [], casts: [] }), []);
  // Only what ticks roll for needs its events: a mage's request stays as it was.
  assert.equal(procEventsFilter('target.name="A"', fire.procSpells), undefined);
  assert.equal(procEventsFilter('target.name="A"', lock.procSpells), '(target.name="A" and type in ("applybuff", "refreshbuff") and ability.id in (17941))');
});

test('procs are held against what the sim gives for as many ticks: fewer ticks is no bad luck', () => {
  // The sim: 100 ticks and 4 procs in each of 10 iterations.
  const DRAIN_LIFE = 11700;
  const sim = { actions: [{ id: { spellId: CORRUPTION }, targets: [{ casts: 50, ticks: 1000, damage: 1000, tickDamage: 1000 }] }, { id: { spellId: DRAIN_LIFE }, targets: [{ casts: 20 }] }], auras: [{ id: { spellId: 17941 }, procsAvg: 4 }] } as unknown as SimPlayerMetrics;
  const talents = withTalent('Warlock', '--', 'Nightfall', 2);
  const luck = (rolls: number, got: number, t = talents, casts = got) =>
    spellProcLuck({ outcomes: [], fight: { talents: t, procs: [{ spell: 'Shadow Bolt', proc: 'Shadow Trance', fedBy: [], uses: got, casts, only: true, rolls, got }] } } as unknown as PlayerFightRaw, lock, sim, 10);
  assert.deepEqual(luck(50, 2), { rows: [{ name: 'Shadow Trance', spell: 'Shadow Bolt', got: 2, expected: 2, dps: 0, casts: 0, instead: 'Drain Life' }], simmed: [{ row: 0, off: 0, sd: Math.sqrt(2 * (1 - 2 / 50)), aura: 17941, without: { talent: 'Nightfall', rank: 0 } }] });
  // Procs over the expected two are luck as far as they were cast; the ones that didn't come are too.
  assert.deepEqual([luck(50, 5).rows[0].casts, luck(50, 5, talents, 4).rows[0].casts, luck(100, 1).rows[0].casts], [3, 2, -3]);
  assert.deepEqual([luck(50, 5).simmed[0].off, luck(100, 1).simmed[0].off], [3, -3]);
  // 4 procs in the sim, none without the talent, 20 DPS less: 5 each. Less than nothing is noise.
  const without = { actions: [], auras: [] } as unknown as SimPlayerMetrics;
  assert.equal(worthOf(luck(50, 5).simmed[0], sim, without, 20).dps, 5);
  assert.equal(worthOf(luck(50, 5).simmed[0], sim, without, -20).dps, 0);
  assert.deepEqual(luck(50, 5, '--').rows, []);
});

test('Heating Up: stacks from Fire Blasts are sure, the rest is crits, whose DPS is counted already', () => {
  // The sim crits a quarter of its Fire Blasts (10199).
  const sim = { actions: [{ id: { spellId: 10199 }, targets: [{ casts: 100, hits: 75, crits: 25, damage: 1000 }] }, { id: { spellId: 10207 }, targets: [{ casts: 5 }] }], auras: [] } as unknown as SimPlayerMetrics;
  const raw = { outcomes: [{ name: 'Fire Blast', total: 1000, landed: 12, crits: 6, avoided: 0, normalAvg: 1, critAvg: 2 }], fight: { talents: '--', procs: [{ spell: 'Pyroblast', proc: 'Heating Up', fedBy: [], uses: 6, casts: 6, only: true }] } } as unknown as PlayerFightRaw;
  // 12 hits and 6 crits are 18 stacks, 6 Pyroblasts; with 3 crits it would have been 5.
  assert.deepEqual(spellProcLuck(raw, fire, sim, 1), { rows: [{ name: 'Heating Up', spell: 'Pyroblast', got: 6, expected: 5, casts: 1, instead: 'Scorch' }], simmed: [] });
});
