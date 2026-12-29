// Loaded before every test (package.json): the tests' answers go to a cache of their own, not among the real logs.
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Each test file runs in its own process, which gets the folder from the first one.
if (!process.env.PARSE_MIRROR_CACHE) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'pm-tests-'));
  process.env.PARSE_MIRROR_CACHE = dir;
  process.on('exit', () => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Left for the system to clean up.
    }
  });
}
