import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';

import { buildMetrics } from '../server/analysis/analyze.ts';
import { buildFindings, compareFirstUse } from '../server/analysis/findings.ts';
import { itemInfo } from '../server/data/db.ts';
import { specs } from '../server/specs/index.ts';
import { CASTER_TRINKETS, HUNTER_TRINKETS, MELEE_TRINKETS, trinketOf } from '../server/specs/trinkets.ts';
import type { PlayerFight } from '../shared/types.ts';
import type { biggestAbilityGap } from '../shared/dpsGap.ts';
import { abilityFindingText } from '../web/src/components/PlayByAbility.tsx';

/** A group that kills in 120 s and uses the cooldown at `at`. */
const group = (at: number) => [at - 2, at, at + 2].map((t) => ({ at: t, durationSec: 120 }));

test('a first use is late or early only when it is so in seconds and as a share of the kill', () => {
  // Held for the execute phase on a longer kill: later by the clock, at the same point of the kill.
  assert.equal(compareFirstUse(140, 210, group(87)).when, 'level');
  // An opener on a longer kill: a smaller share, at the same second.
  assert.equal(compareFirstUse(15, 400, group(15)).when, 'level');
  assert.equal(compareFirstUse(200, 210, group(97)).when, 'late');
  assert.equal(compareFirstUse(19, 210, group(94)).when, 'early');
  // Same kill time: seconds alone decide, at 15 s late and 10 s early.
  assert.equal(compareFirstUse(56, 120, group(40)).when, 'late');
  assert.equal(compareFirstUse(54, 120, group(40)).when, 'level');
  assert.equal(compareFirstUse(29, 120, group(40)).when, 'early');
});

test('time dead lowers no uptime, and brings no advice about what came after it', () => {
  const spec = specs.find((s) => s.className === 'Warrior' && s.specName === 'Fury')!;
  const base = (JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as { fight: PlayerFight }).fight;
  const cast = (name: string) => ({ id: 1, name, icon: '', casts: 10, perMinute: 5 });
  const fight = (extra: Partial<PlayerFight>): PlayerFight => ({ ...base, durationSec: 100, buffs: [{ id: 1, name: 'Flurry', icon: '', uptimePct: 80, uses: 1 }], ...extra });
  const top = [1, 2, 3].map((rank) => fight({ rank, casts: [cast('Execute')], cooldowns: [{ name: 'Death Wish', times: [70] }] }));
  const titles = (you: PlayerFight) => buildFindings(spec, you, top, buildMetrics(spec, you, top)).map((f) => f.title);
  const flurry = (you: PlayerFight) => buildMetrics(spec, you, top).uptimes.find((m) => m.label === 'Flurry')!.you;
  const without = { casts: [], cooldowns: [], buffs: [{ id: 1, name: 'Flurry', icon: '', uptimePct: 40, uses: 1 }] };

  const alive = fight(without);
  assert.equal(flurry(alive), 40);
  for (const t of ['No Execute casts', 'Death Wish not used', 'Lower Flurry uptime']) assert.ok(titles(alive).includes(t), t);
  // Dead from halfway: Flurry was up 40 of the 50 s alive, and the execute phase never came.
  const dead = fight({ ...without, diedAtSec: 50 });
  assert.equal(flurry(dead), 80);
  for (const t of ['No Execute casts', 'Death Wish not used', 'Lower Flurry uptime']) assert.ok(!titles(dead).includes(t), t);
  // Brought back in time for both: they count again.
  assert.ok(titles(fight({ ...without, diedAtSec: 50, backAtSec: 60 })).includes('Death Wish not used'));
});

test("a caster isn't told to use a trinket they don't wear, or to save it for double damage", () => {
  const spec = specs.find((s) => s.className === 'Shaman' && s.specName === 'Elemental')!;
  const base = (JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as { fight: PlayerFight }).fight;
  const analyzer = { ...base.gear[0], slot: 'Trinket 1', id: 272438, name: 'Weakness Analyzer' };
  const player = (worn: boolean, race: string, cooldowns: PlayerFight['cooldowns'], rank?: number) =>
    ({ ...base, rank, race, durationSec: 100, gear: worn ? [analyzer] : [], buffs: [], cooldowns, bossWindows: [{ name: 'Overload', from: 80, to: 90, multiplier: 2 }] }) as PlayerFight;
  const both = [{ name: 'Analyzing Weaknesses', times: [80] }, { name: 'Berserking', times: [80] }];
  const top = [1, 2, 3].map((rank) => player(true, 'Troll', both, rank));
  const found = (you: PlayerFight) => buildFindings(spec, you, top, buildMetrics(spec, you, top));
  const text = (you: PlayerFight) => found(you).filter((f) => f.area === 'Cooldowns').map((f) => `${f.title} ${f.detail}`).join('\n');

  const without = player(false, 'Orc', []);
  assert.doesNotMatch(text(without), /Analyzing Weaknesses|Berserking/);
  assert.ok(found(without).some((f) => f.title === 'Weakness Analyzer: 3 of 3 top players wear it'));
  // Worn and not used, by a Troll: both are advice.
  const unused = text(player(true, 'Troll', []));
  for (const name of ['Analyzing Weaknesses', 'Berserking']) {
    assert.ok(unused.includes(`${name} not used`), unused);
    assert.match(unused, new RegExp(`double damage.*not for you:.*${name} \\(3 of 3\\)`));
  }
});

test('every on-use trinket a spec looks for has its item, so wearing it can be checked', () => {
  for (const use of [...MELEE_TRINKETS, ...HUNTER_TRINKETS, ...CASTER_TRINKETS]) assert.equal(itemInfo(trinketOf(use)!.id)?.n, trinketOf(use)!.item, use);
  // Every caster looks for the same ones.
  for (const spec of specs.filter((s) => s.caster)) for (const use of CASTER_TRINKETS) assert.ok(spec.cooldowns.includes(use), `${spec.key}: ${use}`);
});

test('an enchant is only called missing when most of the group have one there', () => {
  const spec = specs.find((s) => s.className === 'Warrior' && s.specName === 'Fury')!;
  const base = (JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as { fight: PlayerFight }).fight;
  const shoulder = (enchantId?: number) => ({ ...base, gear: [{ ...base.gear[0], slot: 'Shoulder', name: 'Pauldrons', enchantId }] }) as PlayerFight;
  const missing = (enchanted: number) => {
    const you = shoulder();
    const top = Array.from({ length: 10 }, (_, i) => ({ ...shoulder(i < enchanted ? 2606 : undefined), rank: i + 1 }));
    return buildFindings(spec, you, top, buildMetrics(spec, you, top)).some((f) => f.group?.key === 'enchants');
  };
  assert.deepEqual([1, 5, 6, 10].map(missing), [false, false, true, true]);
});

test('the reason for an ability gap reads right when it is more or less than the gap', () => {
  const detail = (castsPart: number) =>
    abilityFindingText(
      { reason: 'casts', row: { name: 'Bloodthirst', gap: 71, castsPart, perMinute: 4, simPerMinute: 6 } } as NonNullable<ReturnType<typeof biggestAbilityGap>>,
      { noun: 'the top 10', Noun: 'The top 10' } as Parameters<typeof abilityFindingText>[1],
    ).detail;
  assert.match(detail(-40), /that's about 40 of the 71 DPS\./);
  assert.match(detail(-177), /that's about 177 DPS against your sim, 71 once compared with the top 10\./);
  assert.match(detail(-70), /that's about 70 DPS\./);
});

test('a totem melee live on that stood too little of the kill is said, as the log shows it', () => {
  const spec = (c: string, n: string) => specs.find((s) => s.className === c && s.specName === n)!;
  const base = (JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as { fight: PlayerFight }).fight;
  type Totem = [name: string, uptimePct: number, assumed?: true];
  const fight = (totems: Totem[], rank?: number): PlayerFight => ({
    ...base,
    ...(rank ? { rank } : {}),
    durationSec: 100,
    buffs: totems.map(([name, uptimePct, assumed]) => ({ id: 1, name, icon: '', uptimePct, uses: 0, bands: [[0, uptimePct]] as [number, number][], ...(assumed ? { assumed } : {}) })),
  });
  const titles = (yours: Totem[], theirs: Totem[], s = spec('Warrior', 'Fury')) => {
    const [you, top] = [fight(yours), [1, 2, 3].map((r) => fight(theirs, r))];
    return buildFindings(s, you, top, buildMetrics(s, you, top)).map((f) => f.title).filter((t) => /Totem/.test(t));
  };
  const all: Totem[] = [['Windfury Totem', 100], ['Strength of Earth', 95], ['Grace of Air', 90]];
  assert.deepEqual(titles([['Windfury Totem', 90], ['Strength of Earth', 28]], all), ['Strength of Earth Totem up for 28% of your kill', 'No Grace of Air Totem']);
  assert.deepEqual(titles(all, all), []);
  // Guessed on either side: nothing to hold against each other.
  assert.deepEqual(titles([['Windfury Totem', 100], ['Strength of Earth', 40, true], ['Grace of Air', 90]], all), []);
  assert.deepEqual(titles([['Windfury Totem', 100]], [['Windfury Totem', 100], ['Strength of Earth', 95, true]]), []);
  // Only what helps them: Grace of Air for a hunter, none for a mage.
  assert.deepEqual(titles([], all, spec('Hunter', 'Marksmanship')), ['No Grace of Air Totem']);
  assert.deepEqual(titles([], all, spec('Mage', 'Fire')), []);
});

test('a proc’s uptime is no advice, and a buff from a button names the button', () => {
  const base = (JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as { fight: PlayerFight }).fight;
  const find = (key: [string, string], buff: string) => {
    const spec = specs.find((s) => s.className === key[0] && s.specName === key[1])!;
    const fight = (uptimePct: number, rank?: number): PlayerFight => ({ ...base, rank, buffs: [{ id: 1, name: buff, icon: '', uptimePct, uses: 1 }] });
    const you = fight(20);
    const top = [1, 2, 3].map((r) => fight(90, r));
    return buildFindings(spec, you, top, buildMetrics(spec, you, top)).find((f) => f.title.includes(buff))!;
  };
  const flurry = find(['Warrior', 'Fury'], 'Flurry');
  assert.deepEqual([flurry.severity, flurry.fix], ['info', undefined]);
  assert.equal(find(['Mage', 'Frost'], 'Frigid Power').fix!.title, 'Keep Ice Barrier up');
});

test('an add you never hit is named before the spell the others used on it', () => {
  const spec = specs.find((s) => s.className === 'Warlock' && s.specName === 'Affliction')!;
  const base = (JSON.parse(readFileSync('tests/fixtures/fury-fight.json', 'utf8')) as { fight: PlayerFight }).fight;
  const fight = (foglurker: number, horror: number, rank?: number): PlayerFight => {
    const damage = foglurker + horror;
    const kinds = [{ npc: 1, name: rank === 3 ? 'Туманолов' : 'Foglurker', damage: foglurker, count: 4 }, { npc: 2, name: 'Horror', damage: horror, count: 1 }].filter((k) => k.damage);
    return { ...base, rank, durationSec: 100, dps: 1000, casts: [], adds: { damagePct: damage / 1000, dps: damage / 100, count: 2, names: kinds.map((k) => k.name), abilities: [{ name: 'Corruption', damage }], kinds } };
  };
  const you = fight(0, 8_000);
  const top = [1, 2, 3].map((r) => fight(30_000, 8_000, r));
  const adds = buildFindings(spec, you, top, buildMetrics(spec, you, top)).find((f) => f.fix?.reason === 'missedAdd')!;
  assert.deepEqual([adds.title, adds.fix!.title], ['No damage on the Foglurkers', 'Hit the Foglurkers']);
  assert.match(adds.fix!.text, /^You did 0 DPS on them, the top players 300, mostly with Corruption\.$/);
});
