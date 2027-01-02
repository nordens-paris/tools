// The officers' raid recap (web/src/recap.ts) and the deaths behind it (raidAudit.ts raidDeaths).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';

import type { GearIssue, GuildSummary } from '../shared/types.ts';
import { guildSummary } from '../server/analysis/guild.ts';
import { raidDeaths } from '../server/analysis/raidAudit.ts';
import { WclClient } from '../server/wcl/client.ts';
import { SHIPPED_DIR } from '../server/wcl/shippedLogs.ts';
import type { WclActor, WclEvent, WclFight } from '../server/wcl/types.ts';
import { bossName, fmtTime } from '../web/src/format.ts';
import { DISCORD_MAX, buildRecap, gearToFix, killDetails, lowDebuffs, missingConsumes, rangeNote, recapText, together } from '../web/src/recap.ts';

type Player = GuildSummary['players'][number];
type Consumes = NonNullable<Player['fights'][number]['consumes']>;
const READY: Consumes = { flask: true, noElixirs: [], food: true, used: [] };

/** A player on the given kills, with what they had at each pull (undefined: out of range). */
const player = (source: number, name: string, icon: string, pulls: Record<number, Consumes | undefined>, noEnchant: string[] = []): Player => ({
  source,
  name,
  icon,
  supported: true,
  dps: true,
  fights: Object.fromEntries(Object.entries(pulls).map(([f, consumes]) => [f, { dps: 1, consumes, potions: [], others: [] }])),
  gearIssues: noEnchant.map((slot) => ({ kind: 'enchant' as const, slot, text: `${slot}: no enchant` })),
});
const boss = (fight: number, name: string, deaths: GuildSummary['bosses'][number]['deaths'] = [], durationSec = 200) => ({ fight, encounterId: fight, name, durationSec, deaths });
const debuff = (name: string, by: string, uptime: Record<number, number>) => ({ name, icon: 'x', by, uptime, target: 90 });
const raid = (over: Partial<GuildSummary>): GuildSummary => ({
  report: 'aaaaaaaaaaaaaaaa',
  title: 'Test raid',
  startTime: Date.UTC(2026, 11, 16, 12),
  bosses: [boss(1, 'Gharalis the Abyssal')],
  players: [player(1, 'Testmage', 'Mage-Fire', { 1: READY })],
  debuffs: [],
  ...over,
});
/** One section's lines in the Discord text. */
const lines = (g: GuildSummary, title: string) =>
  recapText(g)
    .split('\n\n')
    .find((s) => s.startsWith(`**${title}**`))
    ?.split('\n- ')
    .slice(1);
const PREP = 'Consumables at the pull';
const DEBUFFS = 'Biggest raid debuff gaps';

test('a clean raid says so, and a kill without deaths too', () => {
  const g = raid({ debuffs: [debuff('Sunder or Expose Armor', 'Mage', { 1: 97 })] });
  assert.equal(
    recapText(g),
    `**Test raid** · Wed, 16 Dec 2026 · 1 boss kill · <https://forever.warcraftlogs.com/reports/aaaaaaaaaaaaaaaa>
100% fully prepared

**Boss kills**
- Gharalis: 3:20, no deaths

**Biggest raid debuff gaps**
- None, the raid kept its debuffs up.

**Consumables at the pull**
- Everyone had a flask, the elixirs for their spec, food, and oil if they use it.

**Potions and runes**
- DPS players: one on 0% of kills, 0.0 per kill
- Under half of their kills: Testmage (0 of 1)

**Missing enchants**
- None, shoulders aside.`,
  );
});

test('a log without boss kills has no recap', () => {
  assert.equal(buildRecap(raid({ bosses: [], players: [] })), undefined);
});

test('the first death names everyone who died in the same moment, unless they are many', () => {
  const players = ['Zara', 'Bo', 'Cai', 'Dee', 'Eli'].map((n, i) => player(i + 1, n, 'Mage-Fire', { 1: READY }));
  const at = (...deaths: [number, number][]) => lines(raid({ players, bosses: [boss(1, 'Boss', deaths.map(([source, atSec]) => ({ source, atSec })))] }), 'Boss kills');
  assert.deepEqual(at([1, 61.3], [2, 61.4], [3, 80]), ['Boss: 3:20, 3 died, first Bo and Zara at 1:01']);
  assert.deepEqual(at([1, 10], [2, 10], [3, 10], [4, 10], [5, 10.5]), ['Boss: 3:20, 5 died: 5 players at 0:10']);
  assert.deepEqual(at([4, 100]), ['Boss: 3:20, 1 died: Dee at 1:40']);
  // The page lists everyone, by moment.
  const [kill] = buildRecap(raid({ players, bosses: [boss(1, 'Boss', [[1, 61.3], [2, 61.4], [3, 62.5], [4, 80]].map(([source, atSec]) => ({ source, atSec })))] }))!.kills;
  assert.deepEqual(kill.moments.map((m) => [m.atSec, m.players.map((p) => p.name)]), [[61.3, ['Bo', 'Zara']], [62.5, ['Cai']], [80, ['Dee']]]);
  assert.deepEqual(together(kill.died, 10).map((ds) => ds.length), [3, 1]);
});

test('deaths: the first per player, in order, without Feign Death, adds and other fights', () => {
  const f = { id: 1, start_time: 10_000, end_time: 100_000 } as WclFight;
  const death = (timestamp: number, targetID: number | undefined, extra = {}): WclEvent => ({ timestamp, type: 'death', targetID, ...extra });
  const events = [death(9000, 1), death(13_300, 2, { feign: true }), death(20_000, 99), death(21_000, undefined), death(50_000, 1), death(60_000, 2), death(70_000, 1), { timestamp: 30_000, type: 'cast', targetID: 1 }];
  assert.deepEqual(raidDeaths(events, f, [{ id: 1 }, { id: 2 }] as WclActor[]), [
    { source: 1, atSec: 40 },
    { source: 2, atSec: 50 },
  ]);
});

test('missing consumes: named with how often, in alphabetical order, a missing elixir too, out of range does not', () => {
  const none: Consumes = { flask: false, noElixirs: [], food: false, used: [] };
  const elixir: Consumes = { ...READY, noElixirs: ['Greater Arcane Elixir'] };
  const g = raid({
    bosses: [boss(1, 'One'), boss(2, 'Two'), boss(3, 'Three')],
    players: [player(1, 'Zara', 'Mage-Fire', { 1: none, 2: none, 3: none }), player(2, 'Bo', 'Mage-Fire', { 1: { ...READY, food: false }, 2: READY, 3: undefined }), player(3, 'Cai', 'Mage-Fire', { 1: elixir, 2: READY })],
  });
  assert.deepEqual(lines(g, PREP), ['No flask: Zara (all 3 kills)', 'No food: Bo (1 of 2 kills), Zara (all 3 kills)', 'Not all elixirs: Cai (1 of 2 kills)']);
  // The page says which elixir.
  assert.deepEqual(buildRecap(g)!.elixirs.map((e) => [e.label, e.text]), [['No Greater Arcane Elixir', 'Cai (1 of 2 kills)']]);
  const oil = raid({ players: [player(1, 'Zara', 'Mage-Fire', { 1: { ...READY, weapon: false } }), player(2, 'Bo', 'Mage-Fire', { 1: { ...READY, weapon: true } })] });
  assert.deepEqual(lines(oil, PREP), ['No weapon oil: Zara']);
  assert.equal(buildRecap(oil)!.preparedPct, 50);
  const many = raid({ players: ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => player(i, n, 'Mage-Fire', { 1: i ? none : READY })) });
  assert.deepEqual(lines(many, PREP), ['No flask: 5 of 6 players', 'No food: 5 of 6 players']);
});

test('the wrong flask: named with the right one and how often, and not fully prepared', () => {
  const wrong: Consumes = { ...READY, wrongFlask: { had: 'Flask of Distilled Wisdom', right: 'Flask of Natural Aggression' } };
  const g = raid({ bosses: [boss(1, 'One'), boss(2, 'Two')], players: [player(1, 'Zara', 'Hunter-Marksmanship', { 1: wrong, 2: wrong }), player(2, 'Bo', 'Hunter-Survival', { 1: READY, 2: wrong })] });
  assert.deepEqual(lines(g, PREP), ['Wrong flask: Bo (Distilled Wisdom instead of Natural Aggression, 1 of 2 kills), Zara (Distilled Wisdom instead of Natural Aggression, all 2 kills)']);
  assert.equal(buildRecap(g)!.preparedPct, 25);
  assert.deepEqual(missingConsumes({ consumes: wrong }), ['Flask of Natural Aggression']);
  // One kill: no count.
  assert.deepEqual(lines(raid({ players: [player(1, 'Zara', 'Hunter', { 1: wrong })] }), PREP), ['Wrong flask: Zara (Distilled Wisdom instead of Natural Aggression)']);
});

test('potions: how many of each kind, DPS players first, and who had none on most kills', () => {
  const drank = (p: Player, dps: boolean, ...kills: Player['fights'][number]['potions'][number]['kind'][][]): Player => ({
    ...p,
    dps,
    fights: Object.fromEntries(kills.map((kinds, i) => [i + 1, { ...(dps ? { dps: 1 } : {}), potions: kinds.map((kind) => ({ name: kind, kind })), others: [] }])),
  });
  const g = raid({
    bosses: [boss(1, 'One'), boss(2, 'Two'), boss(3, 'Three')],
    players: [
      drank(player(1, 'Zara', 'Mage-Fire', {}), true, ['power', 'rune'], ['power'], ['mana', 'mana']),
      drank(player(2, 'Bo', 'Rogue-Combat', {}), true, ['defence'], [], []),
      drank(player(3, 'Holy', 'Priest-Holy', {}), false, [], [], []),
    ],
  });
  // A healthstone or dynamite isn't a potion: listed, but not a kill with one.
  g.players[1].fights[2].others = ['Dense Dynamite', 'Major Healthstone', 'Dense Dynamite'].map((name) => ({ name }));
  const recap = buildRecap(g)!;
  assert.deepEqual(recap.potions[1].others.map((o) => [o.name, o.count]), [['Dense Dynamite', 2], ['Major Healthstone', 1]]);
  assert.deepEqual(recap.potions.map((r) => [r.player.name, r.used, r.kills, Object.fromEntries(Object.entries(r.drunk).map(([kind, xs]) => [kind, xs.reduce((n, x) => n + x.count, 0)]))]), [
    ['Zara', 3, 3, { power: 2, mana: 2, rune: 1, defence: 0 }],
    ['Bo', 1, 3, { power: 0, mana: 0, rune: 0, defence: 1 }],
    ['Holy', 0, 3, { power: 0, mana: 0, rune: 0, defence: 0 }],
  ]);
  // Healers and tanks don't count towards the DPS numbers, nor are they named.
  assert.deepEqual(lines(g, 'Potions and runes'), ['DPS players: one on 67% of kills, 1.0 per kill', 'Under half of their kills: Bo (1 of 3)']);
});

test('missing enchants by slot, the raid-wide ones first and counted, shoulders left out', () => {
  const players = ['Eli', 'Dee', 'Cai', 'Bo', 'Ann'].map((n, i) => player(i, n, 'Mage-Fire', { 1: READY }, i < 2 ? ['Back', 'Shoulder', 'Head'] : ['Shoulder', 'Head']));
  const g = raid({ players });
  assert.deepEqual(lines(g, 'Missing enchants'), ['Head: 5 of 5 players', 'Back: Dee, Eli']);
  // The page can still show who, behind the number.
  assert.deepEqual(buildRecap(g)!.enchants[0].who.map((w) => w.player.name), ['Ann', 'Bo', 'Cai', 'Dee', 'Eli']);
  const shoulders = raid({ players: [player(1, 'Zara', 'Mage-Fire', { 1: READY }, ['Shoulder'])] });
  assert.equal(buildRecap(shoulders)!.unenchanted, 0);
  assert.deepEqual(lines(shoulders, 'Missing enchants'), ['None, shoulders aside.']);
});

test('gear to fix leaves out a player who only lacks a shoulder enchant', () => {
  const issues = (...xs: GearIssue[]) => ({ gearIssues: xs });
  const enchant = (slot: string): GearIssue => ({ kind: 'enchant', slot, text: `No ${slot} enchant` });
  assert.equal(gearToFix(issues()), false);
  assert.equal(gearToFix(issues(enchant('Shoulder'))), false);
  assert.equal(gearToFix(issues(enchant('Shoulder'), enchant('Back'))), true);
  assert.equal(gearToFix(issues(enchant('Shoulder'), { kind: 'hit', text: 'Hit 6.0% of 8%' })), true);
});

test('raid buff gaps: only measured ones, and only when there are any', () => {
  const players = [player(1, 'Tank', 'Warrior-Protection', { 1: READY })];
  const shout = (up: number, assumed?: boolean) => raid({ players, raidBuffs: [{ ...debuff('Battle Shout', 'Warrior', { 1: up }), assumed }] });
  assert.deepEqual(lines(shout(46), 'Raid buff gaps'), ['Battle Shout: 46% coverage on Gharalis']);
  assert.equal(lines(shout(46, true), 'Raid buff gaps'), undefined);
  assert.equal(lines(shout(80), 'Raid buff gaps'), undefined);
});

test('Battle Shout gaps say on which kills it was mostly range', () => {
  const players = [player(1, 'Tank', 'Warrior-Protection', { 1: READY, 2: READY, 3: READY })];
  const range = (pct: number) => ({ pct, shouts: [{ atSec: 20, reached: 1, of: 7 }] });
  const row = { ...debuff('Battle Shout', 'Warrior', { 1: 46, 2: 50, 3: 95 }), outOfRange: { 1: range(45), 2: range(12) } };
  const bosses = [boss(1, 'One'), boss(2, 'Two'), boss(3, 'Three')];
  assert.deepEqual(lines(raid({ bosses, players, raidBuffs: [row] }), 'Raid buff gaps'), ['Battle Shout: low on 2 of 3 kills, lowest 46% coverage on One, mostly players out of range on One']);
  assert.deepEqual(lines(raid({ players, raidBuffs: [row] }), 'Raid buff gaps'), ['Battle Shout: 46% coverage on Gharalis, mostly players out of range']);
  // The warrior's own uptime, weighted by the length of the fights.
  const long = [boss(1, 'One', [], 300), boss(2, 'Two', [], 100), boss(3, 'Three', [], 100)];
  const kept = { ...row, outOfRange: undefined, onCaster: { 1: 100, 2: 50 } };
  assert.deepEqual(lines(raid({ bosses: long, players, raidBuffs: [kept] }), 'Raid buff gaps'), ['Battle Shout: low on 2 of 3 kills, lowest 46% coverage on One (on the warrior: 88% over all kills)']);
  assert.deepEqual(rangeNote(row, 1), { text: '45 points lost to range: the shout at 0:20 reached 1 of 7 melee and tanks', mostly: true });
  assert.equal(rangeNote(row, 2)?.mostly, false);
  assert.equal(rangeNote(row, 3), undefined);
});

test('debuff gaps: the three with the most lost, the worst kill named', () => {
  const g = raid({
    bosses: [boss(1, 'One'), boss(2, 'Two'), boss(3, 'Three')],
    players: [player(1, 'Tank', 'Warrior-Protection', { 1: READY, 2: READY, 3: READY })],
    debuffs: [
      debuff('Fine', 'Warrior', { 1: 98, 2: 98, 3: 98 }),
      debuff('Close', 'Warrior', { 1: 66, 2: 70, 3: 89 }),
      debuff('Once', 'Warrior', { 1: 95, 2: 40.4, 3: 95 }),
      debuff('Twice', 'Warrior', { 1: 30, 2: 95, 3: 20 }),
      debuff('Never', 'Warrior', { 1: 0, 2: 0, 3: 0 }),
      debuff('Small', 'Warrior', { 1: 60, 2: 95, 3: 95 }),
    ],
  });
  assert.deepEqual(lines(g, DEBUFFS), ['Never: not used on any of 3 kills', 'Twice: low on 2 of 3 kills, lowest 20% uptime on Three', 'Once: 40% uptime on Two']);
});

test('a debuff is only a gap when the raid could have had it up', () => {
  const paladin = (source: number, pulls: Record<number, Consumes>) => player(source, `Pala${source}`, 'Paladin-Holy', pulls);
  const judgements = [debuff('Judgement of the Crusader', 'Paladin', { 1: 0, 2: 0 }), debuff('Judgement of Wisdom', 'Paladin', { 1: 98, 2: 97 })];
  const bosses = [boss(1, 'One'), boss(2, 'Two')];
  // One paladin has one judgement; with a second on boss two, the other judgement was theirs to give.
  assert.deepEqual(lines(raid({ bosses, players: [paladin(1, { 1: READY, 2: READY })], debuffs: judgements }), DEBUFFS), ['None, the raid kept its debuffs up.']);
  assert.deepEqual(lines(raid({ bosses, players: [paladin(1, { 1: READY, 2: READY }), paladin(2, { 2: READY })], debuffs: judgements }), DEBUFFS), ['Judgement of the Crusader: not used on Two']);
  // The overview's count follows the same rule.
  assert.equal(lowDebuffs(raid({ bosses, players: [paladin(1, { 1: READY, 2: READY })], debuffs: judgements })), 0);
  assert.equal(lowDebuffs(raid({ bosses, players: [paladin(1, { 1: READY, 2: READY }), paladin(2, { 2: READY })], debuffs: judgements })), 1);
  // Nobody there to bring it.
  const mark = [debuff('Sunder', 'Paladin', { 1: 98 }), debuff("Hunter's Mark", 'Hunter', { 1: 0 })];
  assert.deepEqual(lines(raid({ players: [paladin(1, { 1: READY })], debuffs: mark }), DEBUFFS), ['None, the raid kept its debuffs up.']);
  // A boss that could be attacked half the time.
  const away = [debuff('Sunder', 'Warrior', { 1: 50 }), debuff('Thunder Clap', 'Warrior', { 1: 40 })];
  assert.deepEqual(lines(raid({ players: [player(1, 'Tank', 'Warrior-Protection', { 1: READY })], debuffs: away }), DEBUFFS), ['None, the raid kept its debuffs up.']);
});

test('text from the log is not Discord formatting or a ping', () => {
  const text = recapText(raid({ title: '*Hyjal* @everyone', startTime: undefined }));
  assert.ok(text.startsWith('**\\*Hyjal\\* @\u200beveryone** · 1 boss kill'), text);
});

test('boss names keep what comes after "of"', () => {
  assert.deepEqual(['Bandalar, Summit Guardian', 'Gharalis the Abyssal', 'Priestess of the Eclipse', "The Restoration of Ala'ro"].map(bossName), ['Bandalar', 'Gharalis', 'Priestess of the Eclipse', "The Restoration of Ala'ro"]);
});

const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = (async () => {
    throw new Error('the shipped logs need no network');
  }) as typeof fetch;
});
after(() => {
  globalThis.fetch = realFetch;
});

test('every shipped log gives a recap that fits in one Discord message and agrees with the raid tables', async () => {
  const client = new WclClient('offline');
  client.reportPercentiles = async () => [];
  for (const file of fs.readdirSync(SHIPPED_DIR).filter((f) => f.endsWith('.pack'))) {
    const g = await guildSummary(client, file.replace('.pack', ''));
    const text = recapText(g);
    assert.ok(text.length <= DISCORD_MAX, `${file}: ${text.length} characters`);
    assert.doesNotMatch(text, /undefined|NaN/);
    const recap = buildRecap(g)!;
    assert.deepEqual(lines(g, 'Boss kills')!.map((l) => l.split(': ')[1].split(',')[0]), g.bosses.map((b) => fmtTime(b.durationSec)));
    assert.equal(recap.deathless, g.bosses.filter((b) => !b.deaths.length).length);
    for (const e of recap.enchants) {
      const n = g.players.filter((p) => p.gearIssues.some((i) => i.kind === 'enchant' && i.slot === e.label)).length;
      assert.equal(e.who.length, n, `${file} ${e.label}`);
      assert.ok(n > 4 ? e.text === `${n} of ${g.players.length} players` : e.text.split(', ').length === n, `${file} ${e.label}`);
    }
  }
});

test('one kill: DPS first and by DPS, deaths, what was missing, and only what was low on that kill', () => {
  const at = (p: Player, dps: number | undefined, over: Partial<Player> = {}): Player => ({ ...p, ...over, fights: { ...p.fights, 1: { ...p.fights[1], dps } } });
  const g = raid({
    bosses: [boss(1, 'Gharalis the Abyssal', [{ source: 2, atSec: 61 }]), boss(2, 'Bandalar')],
    players: [
      at(player(1, 'Low', 'Mage-Fire', { 1: { ...READY, food: false }, 2: READY }), 100),
      at(player(2, 'High', 'Paladin-Retribution', { 1: READY }), 300),
      at(player(3, 'Heals', 'Priest-Holy', { 1: READY }), undefined, { dps: false }),
      // A DPS player who healed this kill, and only this one.
      at(player(5, 'Helps', 'Priest', { 1: READY, 2: READY }), undefined),
      player(4, 'Elsewhere', 'Mage-Fire', { 2: READY }),
    ],
    debuffs: [debuff('Winter', 'Mage', { 1: 40, 2: 95 }), debuff('Scorch', 'Mage', { 1: 92, 2: 10 })],
  });
  const k = killDetails(g, 1);
  assert.deepEqual(k.rows.map((r) => [r.player.name, r.diedAt, r.missing]), [['High', 61, []], ['Low', undefined, ['food']], ['Heals', undefined, []], ['Helps', undefined, []]]);
  // The kill they healed doesn't count against their potions.
  assert.ok(lines(g, 'Potions and runes')![1].includes('Helps (0 of 1)'), lines(g, 'Potions and runes')![1]);
  assert.deepEqual(k.low.map((l) => [l.row.name, l.up]), [['Winter', 40]]);
});

test('a totem that stood too little is a raid gap, and Stoneskin in its place is said', () => {
  const kill = (up: number, target?: number) => ({ up, from: 'stats' as const, casts: 0, ...(target ? { target } : {}) });
  const bosses = [boss(1, 'Gharalis the Abyssal'), boss(2, 'Khalith the Unbroken')];
  const row = (name: string, kills: Record<number, ReturnType<typeof kill>>) => ({ name, icon: 'x', kills });
  const totems = [
    row('Windfury Totem', { 1: kill(95, 90), 2: kill(70, 90) }),
    row('Strength of Earth Totem', { 1: kill(98, 90), 2: kill(0, 90) }),
    row('Grace of Air Totem', { 1: kill(0), 2: kill(0) }),
    row('Stoneskin Totem', { 2: kill(97) }),
  ];
  // 70% is within the usual margin, and Grace of Air has no target with one shaman.
  const gaps = lines(raid({ bosses, totems }), 'Raid buff gaps')!;
  assert.equal(gaps.length, 1);
  assert.match(gaps[0], /^Strength of Earth Totem: .*Khalith.*, Stoneskin stood instead$/);
  assert.equal(lines(raid({ bosses, totems: totems.slice(0, 1) }), 'Raid buff gaps'), undefined);
});
