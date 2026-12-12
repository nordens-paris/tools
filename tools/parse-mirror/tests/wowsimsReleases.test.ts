import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import {
  changedFilesLocally,
  changeLines,
  classifyChanges,
  compareVersions,
  watchedSources,
} from '../server/sim/wowsimsReleases.ts';

test('WoWSims versions compare by number, so 1.0.9 is older than 1.0.31', () => {
  assert.equal(compareVersions('1.0.9', '1.0.31'), -1);
  assert.equal(compareVersions('v1.0.34', '1.0.34'), 0);
  assert.equal(compareVersions('1.1.0', '1.0.99'), 1);
});

test("a release's notes become one line per change with its pull request number", () => {
  const body = [
    "## What's Changed",
    '* [Rogue] Even more APL adjustments by @someone in https://github.com/wowsims/forever/pull/1463',
    '* [DB] Update items by @github-actions[bot] in https://github.com/wowsims/forever/pull/1449',
    '',
    '**Full Changelog**: https://github.com/wowsims/forever/compare/v1.0.33...v1.0.34',
  ].join('\r\n');
  assert.deepEqual(changeLines(body), ['[Rogue] Even more APL adjustments (#1463)', '[DB] Update items (#1449)']);
});

test('the sim files Parse Mirror reads are found in its own code, and a removed one is flagged', () => {
  const watched = watchedSources();
  // Rotations the extract copies, presets the specs copied by hand, and the files our patches change.
  assert.ok(watched.get('ui/specs/rogue/dps/apls/default.apl.json')?.has('scripts/extract-wowsims-data.mjs'));
  assert.ok(watched.get('ui/specs/shaman/enhancement/defaults.siml'));
  assert.ok(watched.has('ui/sim/talents/trees/'));
  assert.ok([...watched.values()].some((by) => [...by].some((b) => b.startsWith('wowsims-patches/'))));
  // A walk over the whole of sim/ doesn't make every file count as read.
  assert.ok(!watched.has('sim/'));

  const report = classifyChanges(
    [
      { path: 'ui/specs/rogue/dps/apls/default.apl.json', status: 'removed' },
      { path: 'ui/specs/shaman/enhancement/defaults.siml', status: 'modified' },
      { path: 'sim/rogue/rotation.go', status: 'modified' },
      { path: 'sim/rogue/rogue_test.go', status: 'modified' },
      { path: 'sim/core/attack.go', status: 'modified', commentsOnly: true },
      { path: 'proto/common.proto', status: 'modified' },
      { path: 'ui/app/landing/footer_content.ts', status: 'modified' },
    ],
    watched,
  );
  assert.deepEqual(report.gone.map((g) => g.file.path), ['ui/specs/rogue/dps/apls/default.apl.json']);
  assert.deepEqual(report.changed.map((g) => g.file.path), ['ui/specs/shaman/enhancement/defaults.siml']);
  assert.deepEqual([...report.simCode], [['sim/rogue', ['sim/rogue/rotation.go']]]);
  assert.deepEqual(report.protos.map((p) => p.path), ['proto/common.proto']);
  assert.equal(report.commentsOnly, 1);
  assert.equal(report.other, 2);
});

test('two source folders: a change only in comments is told apart from a change in code', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wowsims-'));
  const write = (dir: string, file: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, dir, file)), { recursive: true });
    fs.writeFileSync(path.join(root, dir, file), text);
  };
  write('old', 'sim/core/a.go', '// one; two\nfunc A() int { return 1 }\n');
  write('new', 'sim/core/a.go', '// one. Two\nfunc A() int { return 1 } // the same\n');
  write('old', 'sim/core/b.go', 'func B() int { return 1 }\n');
  write('new', 'sim/core/b.go', 'func B() int { return 2 }\n');
  write('old', 'ui/gone.json', '{}');
  write('new', 'ui/new.json', '{}');
  try {
    assert.deepEqual(changedFilesLocally(path.join(root, 'old'), path.join(root, 'new')), [
      { path: 'sim/core/a.go', status: 'modified', commentsOnly: true },
      { path: 'sim/core/b.go', status: 'modified', commentsOnly: false },
      { path: 'ui/gone.json', status: 'removed' },
      { path: 'ui/new.json', status: 'added' },
    ]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
