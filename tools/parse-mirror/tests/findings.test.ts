import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readFileSync } from 'node:fs';

import { buildMetrics } from '../server/analysis/analyze.ts';
import { buildFindings, compareFirstUse } from '../server/analysis/findings.ts';
import { specs } from '../server/specs/index.ts';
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
