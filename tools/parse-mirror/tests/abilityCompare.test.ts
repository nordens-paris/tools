// "What the top 10 do differently" and the cards built on it: names, damage per ability, reasons and the order of Fix first.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { abilityDamage } from '../server/analysis/abilityDamage.ts';
import { damageName } from '../server/analysis/abilityNames.ts';
import { damagePace } from '../server/analysis/pace.ts';
import type { WclEvent } from '../server/wcl/types.ts';
import { CHARMED, abilityDiffs, abilityToFix, diffReason, diffText } from '../shared/abilityCompare.ts';
import type { AnalysisResult, Finding, PlayerFight, SimResult } from '../shared/types.ts';
import { likeYou, playStyle } from '../shared/playStyle.ts';
import { fixFirst } from '../web/src/fixFirst.ts';

const ME = 7;
const BOSS = 50;
const ADD = 83;
const G = { short: 'Top 10', noun: 'the top 10', Noun: 'The top 10' };

const hit = (t: number, name: string, target: number, instance: number, amount: number, extra: Partial<WclEvent> = {}) =>
  ({ timestamp: t, type: 'damage', sourceID: ME, targetID: target, targetInstance: instance, targetIsFriendly: false, amount, ability: { guid: 9_999_999, name }, ...extra }) as WclEvent;

test('a damage event counts under its plain name, whatever the rank, and a totem under the totem’s', () => {
  const names = { source: ME, totems: new Map([[31, 'Magma Totem']]) };
  assert.equal(damageName(hit(0, 'Arcane Explosion (Rank 6)', ADD, 1, 1), names), 'Arcane Explosion');
  assert.equal(damageName(hit(0, 'Attack', ADD, 1, 1, { sourceID: 31 }), names), 'Magma Totem');
  assert.equal(damageName(hit(0, 'Bite', ADD, 1, 1, { sourceID: 32 }), names), 'Pet: Bite');
  assert.equal(damageName(hit(0, 'Attack', ADD, 1, 1, { ability: { guid: 1, name: 'Attack' } }), names), 'Melee');
  // A lower rank and the full one share a pace, so a dead player's is read from both.
  assert.deepEqual(Object.keys(damagePace([hit(1, 'Blizzard (Rank 6)', ADD, 1, 5), hit(2, 'Blizzard', ADD, 1, 5)], { ...names, start: 0, end: 10 })), ['Blizzard']);
});

test('damage per ability: the part on adds, and how many targets a hit lands on', () => {
  const events = [
    // One Blizzard tick on three adds, one on the boss and an add.
    ...[1, 2, 3].map((i) => hit(1000 + i, 'Blizzard', ADD, i, 100)),
    hit(2000, 'Blizzard', BOSS, 0, 100),
    hit(2010, 'Blizzard', ADD, 1, 100),
    // Two swings on one target at once are one target.
    hit(3000, 'Melee', BOSS, 0, 50),
    hit(3000, 'Melee', BOSS, 0, 50),
    hit(4000, 'Blizzard', 12, 0, 9999, { targetIsFriendly: true }),
  ];
  const [blizzard, melee] = abilityDamage(events, { source: ME, bosses: new Set([BOSS]) });
  assert.deepEqual([blizzard.name, blizzard.damage, blizzard.addDamage, blizzard.hits, blizzard.targets], ['Blizzard', 500, 400, 5, 2.5]);
  assert.deepEqual([melee.name, melee.targets, melee.addDamage], ['Melee', 1, 0]);
  // Without a boss in the log nothing is known to be an add.
  assert.equal(abilityDamage(events, { source: ME, bosses: new Set() })[0].addDamage, 0);
});

type Use = { cpm?: number; dps: number; adds?: number; targets?: number };
const fight = (uses: Record<string, Use>, rank?: number): PlayerFight =>
  ({
    name: `p${rank ?? 'you'}`,
    rank,
    durationSec: 100,
    dps: Object.values(uses).reduce((s, u) => s + u.dps, 0),
    casts: Object.entries(uses).flatMap(([name, u]) => (u.cpm ? [{ id: 1, name, casts: u.cpm, perMinute: u.cpm }] : [])),
    abilityDamage: Object.entries(uses).flatMap(([name, u]) => (u.dps ? [{ name, damage: u.dps * 100, addDamage: (u.adds ?? 0) * 100, hits: 10, targets: u.targets ?? 1 }] : [])),
  }) as unknown as PlayerFight;
const three = (uses: Record<string, Use>) => [1, 2, 3].map((r) => fight(uses, r));

test('the differences come biggest first, each with what you did less of', () => {
  const you = fight({ Blizzard: { cpm: 0.3, dps: 24, adds: 23, targets: 5 }, Frostbolt: { cpm: 10, dps: 267 }, 'Cone of Cold': { cpm: 3, dps: 280, adds: 200, targets: 2 }, Melee: { dps: 100 } });
  const top = three({ Blizzard: { cpm: 4, dps: 1245, adds: 1193, targets: 5 }, 'Cone of Cold': { cpm: 3, dps: 500, adds: 420, targets: 4 }, 'Fire Blast': { cpm: 2, dps: 60 }, Melee: { dps: 150 } });
  const diffs = abilityDiffs(you, top);
  assert.deepEqual(diffs.map((d) => [d.name, Math.round(d.gap), diffReason(d)]), [
    ['Blizzard', 1221, 'casts'],
    ['Frostbolt', -267, 'theySkip'],
    ['Cone of Cold', 220, 'targets'],
    ['Fire Blast', 60, 'unused'],
    ['Melee', 50, 'perCast'],
  ]);
  // A spell nobody of yours cast has 0 casts, melee has none to count.
  assert.equal(diffs.find((d) => d.name === 'Fire Blast')!.you.perMinute, 0);
  assert.equal(diffs.find((d) => d.name === 'Melee')!.you.perMinute, undefined);
  // An older stored analysis has no damage per ability.
  assert.deepEqual(abilityDiffs({ ...you, abilityDamage: undefined }, top), []);
});

test('the ability to fix is one you can cast more or land on more targets, by the DPS that explains', () => {
  const you = fight({ Pyroblast: { cpm: 2, dps: 100 }, Windfury: { dps: 50 }, Scorch: { cpm: 10, dps: 100 }, Blizzard: { cpm: 1, dps: 100, adds: 90, targets: 4 } });
  const top = three({ Pyroblast: { cpm: 4, dps: 300 }, Windfury: { dps: 500 }, Scorch: { cpm: 10, dps: 400 }, Blizzard: { cpm: 4, dps: 800, adds: 790, targets: 4 } });
  const diffs = abilityDiffs(you, top);
  assert.deepEqual([abilityToFix(diffs, { minDps: 20 })?.diff.name, abilityToFix(diffs, { minDps: 20 })?.dps], ['Blizzard', 600]);
  // It's never worth more than the group is ahead with over all it casts: here your Fireballs make up for most of it.
  const swap = abilityDiffs(fight({ Pyroblast: { cpm: 1, dps: 100 }, Fireball: { cpm: 9, dps: 260 } }), three({ Pyroblast: { cpm: 4, dps: 400 }, Fireball: { cpm: 1, dps: 20 } }));
  assert.deepEqual([abilityToFix(swap, { minDps: 20 })?.dps, abilityToFix(swap, { minDps: 70 })], [60, undefined]);
  // The adds have a card: Blizzard's 10 DPS on the boss isn't one. Pyroblast's casts explain half of theirs (the rest is
  // damage per cast); procs and harder hits (Windfury, Scorch) are nothing to press.
  const boss = abilityToFix(diffs, { minDps: 20, bossOnly: true });
  assert.deepEqual([boss?.diff.name, boss?.reason, boss?.dps], ['Pyroblast', 'casts', 150]);
  assert.equal(abilityToFix(diffs, { minDps: 20, bossOnly: true, skip: ['Pyroblast'] }), undefined);
});

const analysis = (you: PlayerFight, top: PlayerFight[], findings: AnalysisResult['findings']) => ({ you, top, findings }) as unknown as AnalysisResult;
const simWith = (delta: number) => ({ scenarios: [{ key: 'baseline', dps: 1000, deltaVsBaseline: 0 }, { key: 'consumes', label: 'c', description: 'd', dps: 1000 + delta, deltaVsBaseline: delta, deltaSe: 1 }] }) as unknown as SimResult;

test('a totem someone set down once has hits, not casts, and Hellfire goes by its cast', () => {
  const you = fight({ 'Windfury Totem': { dps: 30 }, 'Hellfire Effect': { dps: 50, adds: 50, targets: 5 } });
  you.casts.push({ id: 1, name: 'Hellfire', casts: 1, perMinute: 1 } as PlayerFight['casts'][number]);
  const top = three({ 'Windfury Totem': { dps: 70 }, 'Hellfire Effect': { cpm: 3, dps: 900, adds: 900, targets: 9 } });
  top[0].casts.push({ id: 2, name: 'Windfury Totem', casts: 1, perMinute: 0.3 } as PlayerFight['casts'][number]);
  const [hellfire, totem] = abilityDiffs(you, top);
  assert.deepEqual([hellfire.you.perMinute, hellfire.group.perMinute, totem.group.perMinute], [1, 3, undefined]);
  assert.equal(diffText(hellfire), '1.0 casts a minute, theirs 3.0; 5 targets at a time, theirs 9');
});

test('Fix first goes by DPS, leaves out what is worth little, and never says the same thing twice', () => {
  const you = fight({ 'Arcane Explosion': { dps: 0 }, Pyroblast: { cpm: 1, dps: 500 }, Scorch: { cpm: 5, dps: 500 } });
  const top = three({ 'Arcane Explosion': { cpm: 8, dps: 600, adds: 580, targets: 5 }, Pyroblast: { cpm: 2, dps: 1000 }, Scorch: { cpm: 5, dps: 500 } });
  const adds: Finding = { severity: 'high', area: 'Rotation', title: 'Arcane Explosion on the adds', detail: '', fix: { title: 'Use Arcane Explosion on the adds', text: '', dps: 580, abilities: ['Arcane Explosion'] } };
  const enchant = { severity: 'medium', area: 'Gear', title: 'Missing head enchant', detail: '', fix: { title: 'Enchant your head slot', text: '' } } as const;
  const skipped = { severity: 'medium', area: 'Consumes', title: 'No engineering', detail: '', group: { key: 'consumes', item: 'engineering', note: '' } } as const;
  const cards = (delta: number) => fixFirst(analysis(you, top, [enchant, skipped, adds]), simWith(delta), undefined, G).map((i) => [i.title, i.dps === undefined ? undefined : Math.round(i.dps), i.from]);
  assert.deepEqual(cards(40), [
    ['Use Arcane Explosion on the adds', 580, 'logs'],
    ['Cast Pyroblast more often', 500, 'logs'],
    ['Use the top 10 consumes', 40, 'sim'],
  ]);
  const sim = simWith(40);
  sim.scenarios[1].changes = ['Elixir: + Elixir of the Mongoose', 'Potion: Major Mana Potion → Mighty Rage Potion'];
  assert.equal(fixFirst(analysis(you, top, []), sim, undefined, G).find((i) => i.from === 'sim')!.text, 'Elixir of the Mongoose, Mighty Rage Potion for Major Mana Potion.');
  // +10 DPS on 1000 is no first thing to fix, and the consumes aren't listed without a number either: the sim gave one.
  assert.deepEqual(cards(10).map(([title]) => title), ['Use Arcane Explosion on the adds', 'Cast Pyroblast more often', 'Enchant your head slot']);
  // Before the sims are back the logs' cards are there already.
  assert.deepEqual(fixFirst(analysis(you, top, [adds]), undefined, undefined, G).map((i) => i.title), ['Use Arcane Explosion on the adds', 'Cast Pyroblast more often']);
});

test('a spell only cast on procs is no “cast it more often” when the procs were used', () => {
  const withProcs = (p: PlayerFight, uses: number, casts: number): PlayerFight => ({ ...p, procs: [{ spell: 'Pyroblast', proc: 'Heating Up', fedBy: ['Fire Blast'], uses, casts, only: true }] });
  const mine = { Pyroblast: { cpm: 3, dps: 120 }, 'Fire Blast': { cpm: 5, dps: 120 } };
  const top = three({ Pyroblast: { cpm: 6, dps: 260 }, 'Fire Blast': { cpm: 8, dps: 200 } }).map((p) => withProcs(p, 10, 10));
  const card = (you: PlayerFight) => fixFirst(analysis(you, top, []), undefined, undefined, G).map((i) => [i.title, i.text, Math.round(i.dps!)]);
  // 5 procs, 5 casts: what feeds the proc is the thing to change.
  const used = withProcs(fight(mine), 5, 5);
  const [pyro] = abilityDiffs(used, top);
  assert.deepEqual([pyro.name, diffReason(pyro), diffText(pyro)], ['Pyroblast', 'fewerProcs', '3.0 Heating Up procs a minute, theirs 6.0']);
  assert.deepEqual(card(used), [['Cast Fire Blast more often', 'You: 5.0 casts a minute, the top 10 8.0. It also gives Heating Up, for Pyroblast.', 75]]);
  // 10 procs and 5 casts: then it's the procs left unused.
  assert.deepEqual(card(withProcs(fight(mine), 10, 5))[0], ['Use every Heating Up on Pyroblast', 'Heating Up came 6.0 times a minute and you cast it 3.0.', 130]);
  // Someone who casts it as a filler gets the usual card.
  assert.equal(card(fight(mine))[0][0], 'Cast Pyroblast more often');
});

test('the adds card covers only the spells used for adds, so a rotation spell keeps its own', () => {
  const you = fight({ Flamestrike: { dps: 0 }, Pyroblast: { cpm: 2, dps: 400, adds: 40 } });
  const top = three({ Flamestrike: { cpm: 1, dps: 60, adds: 60 }, Pyroblast: { cpm: 5, dps: 900, adds: 80 } });
  const adds: Finding = { severity: 'high', area: 'Rotation', title: 'Less damage on adds', detail: '', fix: { title: 'Hit the adds more', text: 'Theirs: 140.', dps: 100, abilities: ['Pyroblast', 'Flamestrike'] } };
  assert.deepEqual(fixFirst(analysis(you, top, [adds]), undefined, undefined, G).map((i) => [i.title, i.text]), [
    ['Cast Pyroblast more often', 'You: 2.0 casts a minute, the top 10 5.0.'],
    ['Hit the adds more', 'Theirs: 140. Flamestrike: you didn’t cast it, they did 1.0 times a minute.'],
  ]);
});

test('a channel cut short has fewer ticks a cast, and a card; a DoT renewed early only says so', () => {
  // Two Mind Flays of 3 and 1 ticks on the boss, a Blizzard tick on two adds, and a DoT.
  const events = [
    ...[1000, 2000, 3000, 5000].map((t) => hit(t, 'Mind Flay', BOSS, 0, 100, { tick: true })),
    ...[1, 2].map((i) => hit(6000, 'Blizzard', ADD, i, 100)),
    ...[7000, 10000].map((t) => hit(t, 'Corruption', BOSS, 0, 100, { tick: true })),
    hit(8000, 'Shadow Bolt', BOSS, 0, 100),
  ];
  const rows = abilityDamage(events, { source: ME, bosses: new Set([BOSS]), channels: new Set(['Mind Flay', 'Blizzard']) });
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.name, [r.ticks, r.channel]])), { 'Mind Flay': [4, true], Blizzard: [1, true], Corruption: [2, undefined], 'Shadow Bolt': [undefined, undefined] });

  const player = (flay: [number, number, number], dot: [number, number, number], rank?: number) => {
    const p = fight({ 'Mind Flay': { cpm: flay[0], dps: flay[2] }, Corruption: { cpm: dot[0], dps: dot[2] } }, rank);
    Object.assign(p.abilityDamage!.find((a) => a.name === 'Mind Flay')!, { ticks: flay[0] * flay[1], channel: true });
    Object.assign(p.abilityDamage!.find((a) => a.name === 'Corruption')!, { ticks: dot[0] * dot[1] });
    return p;
  };
  const you = player([12, 1.5, 200], [5, 4, 100]);
  const top = [1, 2, 3].map((r) => player([10, 3, 400], [5, 6, 200], r));
  const diffs = abilityDiffs(you, top);
  assert.deepEqual(diffs.map((d) => [d.name, diffReason(d), diffText(d)]), [
    ['Mind Flay', 'fewerTicks', '1.5 ticks a cast, theirs 3.0'],
    ['Corruption', 'fewerTicks', '4.0 ticks a cast, theirs 6.0'],
  ]);
  assert.equal(abilityToFix(diffs, { minDps: 1, skip: ['Mind Flay'] }), undefined);
  assert.deepEqual(fixFirst(analysis(you, top, []), undefined, undefined, G).map((i) => [i.title, i.text, i.dps]), [['Don’t cut Mind Flay short', 'You: 1.5 ticks a cast, the top 10 3.0.', 200]]);
  // Fewer casts too: the card says both.
  assert.deepEqual(fixFirst(analysis(player([7, 1.5, 150], [5, 6, 200]), top, []), undefined, undefined, G).map((i) => [i.title, i.text]), [
    ['Cast Mind Flay more, and don’t cut it short', 'You: 7.0 casts a minute, the top 10 10.0; 1.5 ticks a cast, the top 10 3.0.'],
  ]);
});

test('Auto Shot isn’t something to cast', () => {
  const cards = fixFirst(analysis(fight({ 'Auto Shot': { cpm: 17.5, dps: 183 } }), three({ 'Auto Shot': { cpm: 24.9, dps: 390 } }), []), undefined, undefined, G);
  assert.deepEqual(cards.map((c) => [c.title, c.text]), [['Keep Auto Shot firing', 'You: 17.5 casts a minute, the top 10 24.9.']]);
});

test('a card for harder casts needs the group’s casts to do more, not only the sim’s', () => {
  const play = (simPerCast: number) => ({ row: { name: 'Death Mark', gap: 80, perCast: 2900, simPerCast }, reason: 'perCast' }) as unknown as Parameters<typeof fixFirst>[2];
  const you = fight({ 'Death Mark': { cpm: 5, dps: 230 }, Melee: { dps: 700 } });
  const harder = fixFirst(analysis(you, three({ 'Death Mark': { cpm: 5, dps: 330 }, Melee: { dps: 900 } }), []), undefined, play(4500), G);
  assert.deepEqual([harder[0].title, harder[0].text], ['Get more out of each Death Mark', '2,760 damage a cast, the top 10 3,960.']);
  assert.deepEqual(fixFirst(analysis(you, three({ 'Death Mark': { cpm: 5, dps: 235 }, Melee: { dps: 900 } }), []), undefined, play(4500), G), []);
});

test('dead for part of the kill: rates are per second alive, and staying alive has a card', () => {
  const top = three({ Pyroblast: { cpm: 5, dps: 1000 }, 'Hammer of Wrath': { cpm: 2, dps: 200 } });
  // Dead from halfway, as good as they are until then.
  const you = { ...fight({ Pyroblast: { cpm: 5, dps: 500 }, 'Hammer of Wrath': { dps: 0 } }), diedAtSec: 50 };
  const pyro = abilityDiffs(you, top).find((d) => d.name === 'Pyroblast')!;
  assert.deepEqual([pyro.you.dps, pyro.gap], [1000, 0]);
  assert.deepEqual(fixFirst(analysis(you, top, []), undefined, undefined, G).map((i) => [i.title, Math.round(i.dps!), i.text]), [['Stay alive', 500, 'You were dead for 0:50 of the 1:40 kill.']]);
  // Half the casts while alive too: worth its share of the whole kill.
  const slow = { ...fight({ Pyroblast: { cpm: 2.5, dps: 250 } }), diedAtSec: 50 };
  assert.deepEqual(fixFirst(analysis(slow, top, []), undefined, undefined, G).map((i) => [i.title, Math.round(i.dps!)]), [['Stay alive', 250], ['Cast Pyroblast more often', 250]]);
});

test('time not casting and casting the main spell less is one card', () => {
  const you = fight({ Pyroblast: { cpm: 3, dps: 600 }, Scorch: { cpm: 5, dps: 400 } });
  const idle: Finding = { severity: 'medium', area: 'Rotation', title: 'Time not casting', detail: '', fix: { title: 'Keep casting', text: '20 s idle.', dps: 150, reason: 'idle' } };
  const cards = (top: PlayerFight[]) => fixFirst(analysis(you, top, [idle]), undefined, undefined, G).map((i) => [i.title, Math.round(i.dps!), i.text]);
  assert.deepEqual(cards(three({ Pyroblast: { cpm: 5, dps: 1000 }, Scorch: { cpm: 5, dps: 400 } })), [['Cast Pyroblast more often', 400, 'You: 3.0 casts a minute, the top 10 5.0. 20 s idle.']]);
  assert.deepEqual(cards(three({ Pyroblast: { cpm: 3, dps: 600 }, Scorch: { cpm: 5, dps: 400 } })), [['Keep casting', 150, '20 s idle.']]);
});

test('a melee hunter is compared with the melee hunters', () => {
  const hunter = (uses: Record<string, Use>, rank?: number) => ({ ...fight(uses, rank), className: 'Hunter' });
  const melee = (rank?: number, raptor = 300) => hunter({ Melee: { dps: 300 }, 'Raptor Strike': { cpm: raptor / 60, dps: raptor } }, rank);
  const shooter = (rank: number) => hunter({ 'Auto Shot': { dps: 400 }, 'Aimed Shot': { cpm: 5, dps: 500 } }, rank);
  const you = melee();
  const mixed = [shooter(1), melee(2, 600), melee(3, 600), shooter(4), melee(5, 600)];
  assert.deepEqual([playStyle(you), playStyle(shooter(1)), playStyle(fight({ Melee: { dps: 5 } }))], ['melee', 'ranged', undefined]);
  const like = likeYou(you, mixed);
  assert.deepEqual([like.peers.map((p) => p.rank), like.others.map((p) => p.rank), like.noun], [[2, 3, 5], [1, 4], 'in melee']);
  assert.deepEqual(fixFirst(analysis(you, mixed, []), undefined, undefined, G).map((i) => [i.title, i.text]), [['Cast Raptor Strike more often', 'You: 5.0 casts a minute, the top 10 in melee 10.0.']]);
  // Too few who play your way: the card says it's another way to play.
  const few = [shooter(1), shooter(2), shooter(3), melee(4)];
  assert.equal(likeYou(you, few).peers.length, 4);
  assert.deepEqual(fixFirst(analysis(you, few, []), undefined, undefined, G).map((i) => [i.title, i.text]), [['Try playing from range', '3 of the top 10 play from range, you in melee.']]);
  // Two of each is no majority.
  assert.ok(!fixFirst(analysis(you, [shooter(1), shooter(2), melee(3), melee(4)], []), undefined, undefined, G).some((i) => i.title.startsWith('Try')));
});

test('damage on charmed raid members is a row of its own, and never something to do more of', () => {
  const charmed = (dps: number, rank?: number) => { const p = fight({ Scorch: { cpm: 5, dps: 400 }, [CHARMED]: { dps } }, rank); return p; };
  const diffs = abilityDiffs(charmed(0), [charmed(90, 1), charmed(80, 2), charmed(100, 3)]);
  assert.deepEqual([diffs[0].name, diffs[0].onRaid, diffReason(diffs[0])], [CHARMED, true, 'onRaid']);
  assert.equal(abilityToFix(diffs, { minDps: 10 }), undefined);
});
