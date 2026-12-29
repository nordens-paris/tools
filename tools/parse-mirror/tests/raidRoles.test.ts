// The raid page when the browser couldn't fetch the healer and tank rows (server/analysis/raidRoles.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { withoutRoleRows } from '../server/analysis/raidRoles.ts';
import type { RaidSummary } from '../shared/types.ts';

test('without healer and tank rows the DPS rows stay, with the reason', () => {
  const bosses = [{ fight: 3, name: 'Kathris the Haunted', dps: 900 }];
  const raid = { report: 'x', bosses, player: { name: 'A', dps: true, supported: false, rolesPending: { heal: false, tank: true } } } as unknown as RaidSummary;
  const page = withoutRoleRows(raid, 'blocked');
  assert.equal(page.rolesFailed, 'blocked');
  assert.deepEqual(page.bosses, raid.bosses);
  assert.equal(page.player.dps, true);
  // Each kill can still be opened, and nothing is left to wait for.
  assert.equal(page.player.supported, true);
  assert.equal(page.player.rolesPending, undefined);
});
