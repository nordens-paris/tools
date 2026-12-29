// Moving between table cells and chart bars with the arrow keys (web/src/titleTips.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextBox, type Box } from '../web/src/titleTips.ts';

const cell = (col: number, row: number, width = 40): Box => ({ left: col * 50, right: col * 50 + width, top: row * 30, bottom: row * 30 + 28 });

test('arrow keys go to the nearest cell that way, skipping cells without an explanation', () => {
  // Row 0 has columns 0, 1 and 3; row 1 nothing; row 2 columns 0 and 3.
  const boxes = [cell(0, 0), cell(3, 0), cell(1, 0), cell(0, 2), cell(3, 2)];
  assert.equal(nextBox(cell(0, 0), boxes.slice(1), 'ArrowRight'), 1);
  assert.equal(nextBox(cell(1, 0), [boxes[0], boxes[1], boxes[3], boxes[4]], 'ArrowRight'), 1);
  assert.equal(nextBox(cell(1, 0), [boxes[0], boxes[1], boxes[3], boxes[4]], 'ArrowLeft'), 0);
  assert.equal(nextBox(cell(3, 0), [boxes[0], boxes[2], boxes[3], boxes[4]], 'ArrowDown'), 3);
  assert.equal(nextBox(cell(3, 2), boxes.slice(0, 4), 'ArrowUp'), 1);
});

test('at the edge there is nowhere to go', () => {
  assert.equal(nextBox(cell(0, 0), [cell(1, 0), cell(0, 1)], 'ArrowLeft'), undefined);
  assert.equal(nextBox(cell(0, 0), [cell(1, 0), cell(0, 1)], 'ArrowUp'), undefined);
  assert.equal(nextBox(cell(0, 1), [cell(0, 0)], 'ArrowDown'), undefined);
  assert.equal(nextBox(cell(0, 0), [], 'ArrowRight'), undefined);
});
