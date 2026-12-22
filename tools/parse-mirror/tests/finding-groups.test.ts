import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupFindings, listOf, type AnyFinding } from '../web/src/findingGroups.ts';

const finding = (title: string, over: Partial<AnyFinding> = {}): AnyFinding => ({ severity: 'medium', area: 'Rotation', title, detail: `${title}.`, ...over });
const enchant = (item: string, note: string, severity: AnyFinding['severity'] = 'medium') =>
  finding(`No ${item} enchant`, { severity, area: 'Gear', group: { key: 'enchants', item, note } });

test('findings of one kind become one, with the worst severity and what goes with each item', () => {
  const [g, ...rest] = groupFindings([enchant('back', 'Enchanted by 10 of 10', 'low'), enchant('shoulder', 'Enchanted by 2 of 10'), enchant('feet', 'Enchanted by 10 of 10', 'low')]);
  assert.equal(rest.length, 0);
  assert.equal(g.count, 3);
  assert.equal(g.severity, 'medium');
  assert.equal(g.detail, 'Enchanted by 10 of 10: back, feet. Enchanted by 2 of 10: shoulder.');
  assert.deepEqual(g.titles, ['No back enchant', 'No shoulder enchant', 'No feet enchant']);
  assert.equal(g.fix?.text, 'Nothing on your back, shoulder and feet.');
});

test('a finding alone in its group keeps its own words', () => {
  const one = enchant('back', 'Enchanted by 10 of 10');
  assert.deepEqual(groupFindings([one]), [{ ...one, count: 1, titles: [one.title] }]);
});

test('groups go by impact, then by how many findings they cover', () => {
  const titles = groupFindings([
    finding('Context', { severity: 'info' }),
    finding('Few casts'),
    enchant('back', 'x'),
    enchant('feet', 'x'),
    finding('No flask', { severity: 'high' }),
  ]).map((g) => g.title);
  assert.deepEqual(titles, ['No flask', 'Slots without an enchant', 'Few casts', 'Context']);
});

test('listOf', () => {
  assert.equal(listOf([]), '');
  assert.equal(listOf(['back']), 'back');
  assert.equal(listOf(['back', 'wrist', 'hands']), 'back, wrist and hands');
});
