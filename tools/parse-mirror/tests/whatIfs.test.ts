// The enchant and talent what-ifs, the findings behind them, and what the page says when players or phases are missing.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { buildMetrics, collectTopPlayers } from '../server/analysis/analyze.ts';
import type { PlayerFightRaw } from '../server/analysis/collect.ts';
import { buildFindings } from '../server/analysis/findings.ts';
import { noDpsTalents, talentPoints, withTalent } from '../server/data/talents.ts';
import { aplGroupsFor, setupFromRaw, withYourPlay, type SimPlayerSetup } from '../server/sim/request.ts';
import { withGroupCooldowns, withGroupTalents, withGroupWeaves, withMissingEnchants } from '../server/sim/whatIfs.ts';
import { specs } from '../server/specs/index.ts';
import type { AnalysisResult, PlayerFight, SimResult } from '../shared/types.ts';
import { fixes } from '../web/src/fixFirst.ts';

const you = JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as PlayerFightRaw;
const spec = specs.find((s) => s.className === 'Warrior' && s.specName === 'Fury')!;
const G = { short: 'Top 10', noun: 'the top 10', Noun: 'The top 10' };
const HEAD = 0;
const HANDS = 9;

/** A copy with other enchants (by the log's gear index) or talents. */
const variant = (enchants: Record<number, number | undefined>, talents = you.fight.talents): PlayerFightRaw => ({
  ...you,
  fight: { ...you.fight, name: 'Other', rank: 1, talents },
  combatant: { ...you.combatant!, gear: you.combatant!.gear.map((g, i) => (i in enchants ? { ...g, permanentEnchant: enchants[i] } : g)) },
});
const HEAD_ENCHANT = you.combatant!.gear[HEAD].permanentEnchant!;
const HANDS_ENCHANT = you.combatant!.gear[HANDS].permanentEnchant!;

test('the missing enchants are the usual ones of the group, on slots most of them enchant', () => {
  const bare = variant({ [HEAD]: undefined, [HANDS]: undefined });
  // Everyone enchants their head, two of five their hands.
  const top = [1, 2, 3, 4, 5].map((i) => variant({ [HANDS]: i <= 2 ? HANDS_ENCHANT : undefined }));
  const swap = withMissingEnchants(bare, top)!;
  assert.equal(swap.gear[HEAD].permanentEnchant, HEAD_ENCHANT);
  assert.equal(swap.gear[HANDS].permanentEnchant, undefined);
  assert.equal(swap.changes.length, 1);
  assert.match(swap.changes[0], /^Head: \+ /);
  assert.equal(withMissingEnchants(you, top), undefined);
  // A 1H enchant isn't put on your two-hander, nor one WoWSims doesn't know.
  assert.equal(withMissingEnchants(bare, top.map((t) => ({ ...t, combatant: { ...t.combatant!, gear: t.combatant!.gear.map((g) => ({ ...g, permanentEnchant: 999_999 })) } }))), undefined);
});

test('talents that do nothing for DPS are neither advice nor a reason for a talent what-if', () => {
  const noDps = noDpsTalents(spec.key);
  assert.ok(noDps.has('Iron Will') && !noDps.has('Cruelty') && !noDps.has('Flurry'));
  assert.ok(noDpsTalents('priest-shadow').has('Silent Resolve') && !noDpsTalents('priest-shadow').has('Darkness'));
  const points = talentPoints('Warrior', you.fight.talents);
  assert.equal(talentPoints('Warrior', withTalent('Warrior', you.fight.talents, 'Cruelty', 0)).get('Cruelty'), 0);
  const theirs = withTalent('Warrior', withTalent('Warrior', you.fight.talents, 'Iron Will', 5), 'Cruelty', 5);
  const mine = withTalent('Warrior', you.fight.talents, 'Cruelty', 0);
  const top = [1, 2, 3].map(() => variant({}, theirs));
  const finding = (talents: string) => {
    const me = { ...you.fight, talents };
    const fights = top.map((t) => t.fight);
    return buildFindings(spec, me, fights, buildMetrics(spec, me, fights)).find((f) => f.area === 'Talents');
  };
  assert.ok(points.get('Cruelty')! > 0);
  assert.equal(finding(mine)?.fix?.title, 'Take Cruelty');
  assert.equal(finding(withTalent('Warrior', theirs, 'Iron Will', 0)), undefined);

  const swap = withGroupTalents({ ...you, fight: { ...you.fight, talents: mine } }, top, spec)!;
  assert.deepEqual(swap.changes, ['Cruelty: 0 → 5']);
  assert.equal(swap.player.talents, theirs);
  assert.equal(withGroupTalents({ ...you, fight: { ...you.fight, talents: withTalent('Warrior', theirs, 'Iron Will', 0) } }, top, spec), undefined);
  // Only from the log, and not from a group of two.
  assert.equal(withGroupTalents({ ...you, fight: { ...you.fight, talents: mine } }, top.slice(1), spec), undefined);
});

test('the enchants and talents have cards by what the sim says they add, and the rest is named under them', () => {
  const scenario = (key: string, by: number, changes: string[] = []) => ({ key, label: key, description: key, dps: 1000 + by, stdev: 1, deltaVsBaseline: by, deltaSe: 1, changes });
  const sim = { scenarios: [scenario('baseline', 0), scenario('consumes', 30, ['Food: + Fish']), scenario('enchants', 50, ['Head: + A', 'Legs: + B']), scenario('talents', 80, ['Cruelty: 0 → 5', 'Impale: 0 → 2', 'Iron Will: 3 → 0'])] } as unknown as SimResult;
  const me = { ...you.fight, dps: 1000, abilityDamage: undefined };
  const findings: AnalysisResult['findings'] = [
    { severity: 'medium', area: 'Gear', title: 'Missing head enchant', detail: '', group: { key: 'enchants', item: 'head', note: '' } },
    { severity: 'medium', area: 'Talents', title: 'Talents most top players take', detail: '' },
    { severity: 'high', area: 'Buffs', title: 'No Lightning Shield', detail: '', fix: { title: 'Keep up Lightning Shield', text: '' } },
  ];
  const { cards, next } = fixes({ you: me, top: [], findings } as unknown as AnalysisResult, sim, undefined, G);
  assert.deepEqual(cards.map((c) => [c.title, c.text, c.dps]), [
    ['Try the top 10’s talents', 'More points in Cruelty and Impale, fewer in Iron Will.', 80],
    ['Enchant 2 more slots', 'The top 10 have A on their head and B on their legs.', 50],
    ['Use the top 10 consumes', 'Fish.', 30],
  ]);
  assert.deepEqual(next.map((c) => c.title), ['Keep up Lightning Shield']);
});

test('cooldown times and weaves are a part of their own, with what-ifs that say when and what', () => {
  const play = (times: Record<string, number>, rates: Record<string, number>, talents = you.fight.talents): PlayerFightRaw => ({
    ...you,
    fight: {
      ...you.fight,
      durationSec: 200,
      talents,
      cooldowns: Object.entries(times).map(([name, t]) => ({ name, times: [t] })),
      casts: Object.entries({ Bloodthirst: 8, ...Object.fromEntries(Object.keys(times).map((n) => [n, 0.3])), ...rates }).map(([name, perMinute]) => ({ id: 1, name, casts: 9, perMinute })),
    },
  });
  const mine = play({ 'Death Wish': 15 }, { Hamstring: 2 });
  const theirs = play({ 'Death Wish': 80, Recklessness: 87 }, { Overpower: 2, Rend: 1.3, 'Sunder Armor': 3 });
  const setup = setupFromRaw(theirs, spec);
  const used = (s: SimPlayerSetup) => s.timing.cooldowns.map((c) => c.atSec);
  const woven = (s: SimPlayerSetup) => aplGroupsFor(spec, s).enable.filter((g) => !g.startsWith('Reck'));
  assert.deepEqual([used(setup), woven(setup)], [[87, 80, undefined], ['Rend Weave ON/OFF', 'Sunder Armor', 'Overpower Weaving']]);
  // Their setup played as you play yours: only their gear, talents and consumes are left.
  const asYou = withYourPlay(setup, mine, spec)!;
  assert.deepEqual([used(asYou), woven(asYou)], [[undefined, 15, undefined], ['Hamstring Weave ON/OFF']]);
  assert.equal(withYourPlay(setup, theirs, spec), undefined);
  // Without the talent for it theirs stays, as that's a matter of talents.
  const untalented = play({}, {}, withTalent('Warrior', you.fight.talents, 'Death Wish', 0));
  assert.deepEqual(used(withYourPlay(setup, untalented, spec)!), [undefined, 80, undefined]);

  const top = [theirs, theirs, play({ 'Death Wish': 84 }, { Overpower: 2 }), play({ 'Death Wish': 84 }, { Overpower: 2, Rend: 1 })];
  const cooldowns = withGroupCooldowns(mine, top, spec)!;
  assert.deepEqual(cooldowns.changes, ['Recklessness: not used → 1:27', 'Death Wish: 0:15 → 1:22']);
  assert.deepEqual(used(cooldowns.player), [87, 82, undefined]);
  assert.deepEqual(withGroupCooldowns(untalented, top, spec)!.changes, ['Recklessness: not used → 1:27']);
  // Sunder Armor is the raid's to divide.
  const weaves = withGroupWeaves(mine, top, spec)!;
  assert.deepEqual(weaves.changes, ['Rend: + woven in, as 3 of 4 do', 'Hamstring: left out, as 4 of 4 do', 'Overpower: + woven in, as 4 of 4 do']);
  assert.deepEqual(woven(weaves.player), ['Rend Weave ON/OFF', 'Overpower Weaving']);
  assert.equal(withGroupWeaves(theirs, top, spec), undefined);

  const scenario = (key: string, by: number, changes: string[] = []) => ({ key, label: key, description: key, dps: 1000 + by, stdev: 1, deltaVsBaseline: by, deltaSe: 1, changes });
  const findings: AnalysisResult['findings'] = [
    { severity: 'high', area: 'Cooldowns', title: 'Recklessness not used', detail: '', fix: { title: 'Use Recklessness', text: '' } },
    { severity: 'medium', area: 'Cooldowns', title: 'Mana Gem not used', detail: '', fix: { title: 'Use Mana Gem', text: '' } },
  ];
  const sim = { scenarios: [scenario('baseline', 0), scenario('cooldowns', 40, cooldowns.changes), scenario('weaves', 60, weaves.changes)] } as unknown as SimResult;
  const { cards } = fixes({ you: { ...mine.fight, dps: 1000, abilityDamage: undefined }, top: [], findings } as unknown as AnalysisResult, sim, undefined, G);
  assert.deepEqual(
    cards.map((c) => [c.title, c.text, c.titles]),
    [
      ['Weave in Rend and Overpower', 'Most of the top 10 cast them between the big hits. They leave out Hamstring.', []],
      ['Use your cooldowns when the top 10 did', 'Recklessness: you didn’t use it, theirs at 1:27. Death Wish: first at 0:15, theirs at 1:22.', ['Recklessness not used']],
      ['Use Mana Gem', '', ['Mana Gem not used']],
    ],
  );
});

test('Windfury Totem and a boss’s double damage phase: what the group had and you didn’t', () => {
  const totem = (to: number) => ({ id: 10614, name: 'Windfury Totem', uptimePct: to, uses: 9, bands: [[0, to]] as [number, number][] });
  const window = { name: 'Dreamless Waking', from: 85, to: 95, multiplier: 2 };
  const fight = (up: number, wish: number, rank?: number) =>
    ({ ...you.fight, rank, durationSec: 100, buffs: up ? [totem(up)] : [], bossWindows: [window, { name: 'Unstable', from: 60, to: 85, multiplier: 1.15 }], cooldowns: [{ name: 'Death Wish', times: [wish] }] }) as PlayerFight;
  const top = [1, 2, 3].map((rank) => fight(100, 80, rank));
  const found = (me: PlayerFight) => buildFindings(spec, me, top, buildMetrics(spec, me, top));
  const mine = found(fight(30, 20));
  const windfury = mine.find((f) => f.title === 'Windfury Totem up for 30% of your kill')!;
  assert.equal(windfury.severity, 'high');
  assert.match(windfury.detail, /You had it 0:00–0:30\./);
  const phase = mine.find((f) => f.title === 'Cooldowns not up while the boss took double damage')!;
  assert.match(phase.detail, /from 1:25 to 1:35 \(Dreamless Waking\).*Death Wish \(3 of 3\)/);
  assert.equal(phase.fix!.title, 'Save Death Wish for double damage');
  assert.ok(found(fight(0, 20)).some((f) => f.title === 'No Windfury Totem'));
  // As theirs: nothing to say. Up from 1:20, Death Wish was still running at 1:25.
  assert.ok(!found(fight(95, 80)).some((f) => /Windfury|double damage/.test(f.title)));
});

test('players who couldn’t be read are one line, not one each', async () => {
  const warnings: string[] = [];
  const client = { fights: async () => Promise.reject(new Error('Warcraft Logs is busy')) } as never;
  const ranked = Array.from({ length: 20 }, (_, i) => ({ report: 'x', fight: 1, name: `P${i + 1}`, rank: i + 1 }));
  const reasons: string[] = [];
  assert.deepEqual(await collectTopPlayers(client, spec, ranked, 10, undefined, warnings, () => {}, (why) => reasons.push(why)), []);
  assert.deepEqual(reasons, ['Warcraft Logs is busy']);
  assert.deepEqual(warnings, ['Skipped 20 players, from rank 1 (P1) to rank 20 (P20): Warcraft Logs is busy']);
});
