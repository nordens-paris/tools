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
