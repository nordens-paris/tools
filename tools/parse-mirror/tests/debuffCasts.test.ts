// A warrior tank's own debuffs: who cast them in the log and how fast Sunder Armor got to five, what of them the raid brings
// to the tank's sims, and how the opener is judged with them.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { debuffCastsFilter, debuffCastsOf, mostlyOwn } from '../server/analysis/debuffCasts.ts';
import { openerVerdict } from '../server/analysis/tank/compare.ts';
import { openerSunders } from '../server/analysis/tank/sunders.ts';
import { loadRotation, setupFromRaw } from '../server/sim/request.ts';
import { openerEnvironment, openingSunders, tankEnvironment } from '../server/sim/tank.ts';
import { tankSpecs } from '../server/specs/tanks.ts';
import { tankSimSpecs } from '../server/specs/tank-sim.ts';

const spec = tankSimSpecs.Warrior;
const [TANK, FURY, BOSS, ADD] = [1, 2, 50, 51];
const [SUNDER, CLAP, SHOUT] = [11597, 11581, 11556];
const event = (type: string, guid: number, sourceID: number, sec: number, targetID?: number, stack?: number) => ({ type, sourceID, timestamp: 1_000_000 + sec * 1000, ability: { guid, name: '' }, ...(targetID ? { targetID } : {}), ...(stack ? { stack } : {}) });
type Event = ReturnType<typeof event>;
/** A Sunder Armor that landed as the log has it: the cast, and the debuff a moment later under whoever put up the first stack. */
const sunder = (sourceID: number, sec: number, targetID: number, stack: number, first = sourceID): Event[] => [
  event('cast', SUNDER, sourceID, sec, targetID),
  stack === 1 ? event('applydebuff', SUNDER, first, sec + 0.01, targetID) : event('applydebuffstack', SUNDER, first, sec + 0.01, targetID, stack),
];
const read = (...events: Event[]) => debuffCastsOf(events, spec.tankDebuffs!, TANK, new Set([BOSS]), 1_000_000);

test('casts that missed don’t count, and only the boss’s are on the boss', () => {
  const casts = read(
    ...sunder(FURY, 2, BOSS, 1),
    // Dodged: the summary view has the cast and nothing else.
    event('cast', SUNDER, FURY, 3.5, BOSS),
    ...sunder(FURY, 5, ADD, 1),
    ...sunder(TANK, 6, BOSS, 2, FURY),
    event('cast', SUNDER, TANK, 7.5, BOSS),
    event('refreshdebuff', SUNDER, FURY, 7.52, BOSS),
    ...sunder(FURY, -1, BOSS, 1),
  );
  assert.deepEqual(casts.map((c) => [c.atSec, c.own, c.onBoss]), [[2, false, true], [5, false, false], [6, true, true], [7.5, true, true]]);
  assert.deepEqual(debuffCastsFilter([]), []);
  assert.equal(debuffCastsFilter(spec.tankDebuffs!).length, 2);
});

const openerOf = (events: Event[], opened: Event[] = [event('damage', 1, TANK, 1, BOSS)]) =>
  openerSunders(events, opened, { tank: TANK, dpsWarriors: 1, nameOf: (id) => ({ [FURY]: 'Fury', [BOSS]: 'Boss', [ADD]: 'Add' })[id] ?? '?' });

test('five Sunder Armor: when, from the tank’s first attack, and who cast them', () => {
  const events = [...sunder(TANK, 1.5, BOSS, 1), ...sunder(FURY, 2, BOSS, 2, TANK), event('cast', SUNDER, TANK, 3, BOSS), ...sunder(FURY, 3.5, BOSS, 3, TANK), ...sunder(TANK, 4.5, BOSS, 4), ...sunder(TANK, 6, BOSS, 5)];
  const { fiveSec, ...rest } = openerOf(events)!;
  assert.ok(Math.abs(fiveSec! - 5.01) < 0.001);
  assert.deepEqual(rest, { on: 'Boss', own: 3, others: [{ name: 'Fury', casts: 2 }], missed: 1, dpsWarriors: 1 });
});

test('stacks that ran out start again, and without five there is no time', () => {
  const lost = [...sunder(FURY, 1, BOSS, 1), ...sunder(TANK, 2, BOSS, 2, FURY), event('removedebuff', SUNDER, FURY, 32, BOSS)];
  const again = [1, 2, 3, 4, 5].flatMap((n) => sunder(TANK, 40 + n, BOSS, n));
  assert.deepEqual([openerOf([...lost, ...again])!.own, openerOf([...lost, ...again])!.others], [5, []]);
  assert.equal(openerOf(lost)!.fiveSec, undefined);
  assert.deepEqual([openerOf(lost)!.own, openerOf(lost)!.others], [1, [{ name: 'Fury', casts: 1 }]]);
});

test('the enemy the tank opened on counts, not a boss that comes later', () => {
  const events = [...[1, 2, 3, 4, 5].flatMap((n) => sunder(TANK, n, ADD, n)), ...[1, 2, 3, 4, 5].flatMap((n) => sunder(TANK, 160 + n, BOSS, n))];
  assert.equal(openerOf(events, [event('damage', 1, TANK, 1, ADD)])!.on, 'Add');
  // Both attacked: the first to have five.
  assert.equal(openerOf(events, [event('damage', 1, TANK, 1, BOSS), event('damage', 1, TANK, 1, BOSS), event('damage', 1, TANK, 1, ADD)])!.on, 'Add');
  assert.equal(openerOf(events, []), undefined);
});

test('the simmed opener has exactly the tank’s own Sunder Armor', () => {
  const raw = rawWith();
  const setup = setupFromRaw(raw, spec);
  const opener = (...at: number[]) => ({ opener: { startSec: 1, actions: at.map((t) => ({ t, name: 'Sunder Armor' })) } }) as never;
  const casts = (...at: number[]) => {
    const list = loadRotation(spec, { ...setup, castAt: openingSunders(spec, opener(...at)) }).priorityList.filter((i) => !i.hide && JSON.stringify({ ...i.action, condition: undefined }).includes(`"spellId":${SUNDER}`));
    return list.map((i) => (i.action.sequence as { actions: unknown[] } | undefined)?.actions.length);
  };
  // From the first attack at 1 s: before it and after its ten seconds don't count.
  assert.deepEqual(openingSunders(spec, opener(0.5, 2.5, 4, 12))!.atSec, [1.5, 3]);
  assert.deepEqual(casts(2.5, 4), [2]);
  assert.deepEqual(casts(), []);
  assert.equal(openingSunders(tankSimSpecs.Druid, opener(2)), undefined);
});

/** Peers and you with these openers, for the verdict. */
function verdictOf(pull: number, sunders: { fiveSec?: number; own?: number } | undefined, lost: { atSec: number; name: string }[] = [], className = 'Warrior') {
  const tank = (pullThreat: number, more: object) =>
    ({ role: 'main', tanked: 'Boss', opener: { windowSec: 10, pullThreat, threat: pullThreat, luckThreat: 0, startSec: 1, bossSwingSec: 1, avoided: 0, attacks: 10, expectedAvoided: 0, gcds: 7, possibleGcds: 7, abilities: {}, actions: [], ...more } }) as never;
  const s = (five: object | undefined) => (five ? { sunders: { on: 'Boss', own: 3, others: [], missed: 0, dpsWarriors: 0, ...five } } : {});
  const peers = [1, 2, 3].map(() => tank(15_000, s({ fiveSec: 8 })));
  return openerVerdict(tank(pull, { ...s(sunders), lost }), peers, tankSpecs.find((t) => t.className === className)!)!;
}

test('low opener threat is fine for a warrior who held the boss with five Sunder Armor in time', () => {
  assert.equal(verdictOf(14_000, { fiveSec: 20 }).verdict, 'fine');
  assert.equal(verdictOf(9_000, { fiveSec: 7 }).verdict, 'sunders');
  assert.equal(verdictOf(9_000, { fiveSec: 16 }).verdict, 'rotation');
  // As usual for a tank who casts all five.
  assert.equal(verdictOf(9_000, { fiveSec: 16, own: 5 }).verdict, 'sunders');
  assert.equal(verdictOf(9_000, {}).verdict, 'rotation');
  const lost = verdictOf(9_000, { fiveSec: 7 }, [{ atSec: 5, name: 'Mage' }]);
  assert.equal(lost.verdict, 'rotation');
  assert.ok(lost.reasons.some((r) => r.includes('swung at Mage 5.0 s')));
  // Without Sunder data (another class, or Expose Armor instead), as before.
  assert.equal(verdictOf(9_000, undefined).verdict, 'rotation');
});

/** A 100 s kill with all three debuffs up from 5 s, and these casts of them. */
function rawWith(...events: Event[]) {
  const raw = JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8'));
  const up = [[SUNDER, 'Sunder Armor'], [CLAP, 'Thunder Clap'], [SHOUT, 'Demoralizing Shout']].map(([id, name]) => ({ id, name, uses: 1, uptimePct: 95, bands: [[5, 100]] }));
  raw.fight.durationSec = 100;
  raw.fight.bossDebuffs = up;
  raw.debuffTimes = up;
  raw.debuffCasts = read(...events);
  return raw;
}
const debuffs = (env: { debuffs: Record<string, unknown> }) => Object.fromEntries(['sunderArmor', 'loggedSunders', 'thunderClap', 'demoralizingShout'].filter((k) => env.debuffs[k] !== undefined).map((k) => [k, env.debuffs[k]]));

test('the raid brings what others cast, the simmed tank the rest', () => {
  const raw = rawWith(...sunder(TANK, 1, BOSS, 1), ...sunder(FURY, 6, BOSS, 1), ...sunder(FURY, 40, BOSS, 1), event('cast', CLAP, TANK, 5), event('cast', SHOUT, FURY, 5), event('cast', SHOUT, FURY, 35), event('cast', SHOUT, TANK, 65));
  assert.deepEqual(mostlyOwn(raw.debuffCasts), new Set(['Thunder Clap']));
  const env = tankEnvironment(raw, spec);
  assert.deepEqual(debuffs(env), { sunderArmor: true, loggedSunders: [6, 40], demoralizingShout: true });
  assert.ok(env.detected.includes('Sunder Armor (2 from other warriors)'));
  // The opener from 4 s to 14 s, on its own clock.
  assert.deepEqual(openerEnvironment(raw, spec, 4).debuffs.loggedSunders, [2]);
  // A Sunder from before the opener is up at its start, unless it ran out.
  assert.deepEqual(openerEnvironment(raw, spec, 20).debuffs.loggedSunders, [0]);
  assert.equal(openerEnvironment(raw, spec, 80).debuffs.loggedSunders, undefined);
});

test('a tank who put them all up alone gets none from the raid', () => {
  assert.deepEqual(debuffs(tankEnvironment(rawWith(...sunder(TANK, 1, BOSS, 1), event('cast', CLAP, TANK, 5), event('cast', SHOUT, TANK, 5)), spec)), {});
});

test('other tanks keep the raid’s debuffs', () => {
  const raw = rawWith();
  delete raw.debuffCasts;
  const env = tankEnvironment(raw, tankSimSpecs.Druid);
  assert.deepEqual(debuffs(env), { sunderArmor: true, thunderClap: true, demoralizingShout: true });
});
