// The AoE the mage sims get from the log (server/specs/mage.ts mageAoe).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { mageAoe } from '../server/specs/mage.ts';
import type { AplRotation } from '../server/specs/types.ts';

const rewritten = (file: string, used: string[]) => {
  const apl = JSON.parse(readFileSync(`data/wowsims/${file}`, 'utf8')) as AplRotation;
  mageAoe(apl, { used, ownAuras: [] }, file);
  const aoe = apl.groups?.find((g) => g.name === 'AOE');
  const at = apl.priorityList.findIndex((i) => JSON.stringify(i.action.groupReference ?? '').includes('AOE'));
  return { at, aoe: aoe && JSON.stringify(aoe.actions), evocation: apl.priorityList.findIndex((i) => JSON.stringify(i.action.groupReference ?? '').includes('Evocation')) };
};

test('Arcane casts Arcane Explosion on adds before anything else, and no Flamestrike', () => {
  for (const file of ['mage-arcane.apl.json', 'mage-arcane-fire.apl.json']) {
    const { at, aoe } = rewritten(file, ['Arcane Explosion', 'Flamestrike', 'Blast Wave']);
    assert.equal(at, 0, file);
    assert.match(aoe!, /10202/);
    assert.doesNotMatch(aoe!, /10216|13021/);
    // Out of mana it evocates first.
    assert.ok(aoe!.indexOf('Evocation') >= 0 && aoe!.indexOf('Evocation') < aoe!.indexOf('10202'), file);
  }
  assert.equal(rewritten('mage-arcane.apl.json', ['Flamestrike']).at, -1, 'without Arcane Explosion in the log, none in the sim');
});

test('Fire keeps its AoE right after Evocation, and Frost its own', () => {
  const fire = rewritten('mage-fire.apl.json', ['Arcane Explosion', 'Flamestrike', 'Blast Wave']);
  assert.equal(fire.at, fire.evocation + 1);
  assert.match(fire.aoe!, /10216.*13021.*10202/);
  const frost = readFileSync('data/wowsims/mage-frost.apl.json', 'utf8');
  const apl = JSON.parse(frost) as AplRotation;
  mageAoe(apl, { used: ['Arcane Explosion'], ownAuras: [] }, 'mage-frost.apl.json');
  assert.deepEqual(apl, JSON.parse(frost));
});

test('Flamestrike waits for Blast Wave only for a mage who cast them about as often', () => {
  const aoe = (flamestrike: number, blastWave: number) => {
    const apl = JSON.parse(readFileSync('data/wowsims/mage-fire.apl.json', 'utf8')) as AplRotation;
    mageAoe(apl, { used: ['Flamestrike', 'Blast Wave'], ownAuras: [], perMinute: { Flamestrike: flamestrike, 'Blast Wave': blastWave } }, 'mage-fire.apl.json');
    return JSON.stringify(apl.groups!.find((g) => g.name === 'AOE')!.actions);
  };
  assert.match(aoe(1, 1), /"spellIsReady":\{"spellId":\{"spellId":13021\}\}/);
  assert.doesNotMatch(aoe(6, 1), /spellIsReady/);
});

test('Arcane-Fire ends on Scorch only for a mage who casts it, and saves mana for the next wave', () => {
  const list = (perMinute: Record<string, number>, waveTarget?: number) => {
    const apl = JSON.parse(readFileSync('data/wowsims/mage-arcane-fire.apl.json', 'utf8')) as AplRotation;
    mageAoe(apl, { used: Object.keys(perMinute), ownAuras: [], perMinute }, 'mage-arcane-fire.apl.json', { waveTarget });
    return apl.priorityList;
  };
  const casts = (perMinute: Record<string, number>, id: number) => list(perMinute).some((i) => i.action.castSpell?.spellId.spellId === id);
  const [SCORCH, FIREBALL] = [10207, 10151];
  assert.deepEqual([casts({ Scorch: 5 }, SCORCH), casts({ Scorch: 0.1 }, SCORCH)], [true, false]);
  assert.deepEqual([casts({}, FIREBALL), casts({ Fireball: 3 }, FIREBALL)], [false, true]);
  // At the rank they cast most: rank 1, for its procs. One the sim doesn't have is the top one.
  const filler = (rank: number) => {
    const apl = JSON.parse(readFileSync('data/wowsims/mage-arcane-fire.apl.json', 'utf8')) as AplRotation;
    mageAoe(apl, { used: ['Fireball'], ownAuras: [], perMinute: { Fireball: 3 }, ranks: { Fireball: rank } }, 'mage-arcane-fire.apl.json');
    return apl.priorityList.at(-1)!.action.castSpell?.spellId.spellId;
  };
  assert.deepEqual([filler(133), filler(FIREBALL), filler(1)], [133, FIREBALL, FIREBALL]);
  // Right after the AoE, and only where waves come.
  const wait = (perMinute: Record<string, number>, waveTarget?: number) => list(perMinute, waveTarget).findIndex((i) => JSON.stringify(i.action).includes('timeUntilTargetActive'));
  assert.equal(wait({ 'Arcane Explosion': 5 }, 3), 1);
  assert.equal(wait({ 'Arcane Explosion': 5 }), -1);
  assert.equal(wait({}, 3), -1);
});
