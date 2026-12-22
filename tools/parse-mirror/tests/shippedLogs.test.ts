// The guild's logs that come with a version (data/guild-logs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, mock, test } from 'node:test';

import { cachePath, readCache } from '../server/wcl/client.ts';
import { SHIPPED_DIR, readAnswer, readPacks, writePack } from '../server/wcl/shippedLogs.ts';
import { game } from '../server/game.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-packs-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('answers come back as written, and the same answers give the same file', async () => {
  const answers = [
    { name: 'bbb', savedAt: 2000, data: { events: [{ name: 'Mørk' }] } },
    { name: 'aaa', savedAt: 1000, data: [1, 2, 3] },
  ];
  writePack(path.join(dir, 'one.pack'), 'one', answers);
  writePack(path.join(dir, 'two.pack'), 'one', [...answers].reverse());
  assert.deepEqual(fs.readFileSync(path.join(dir, 'one.pack')), fs.readFileSync(path.join(dir, 'two.pack')));
  const places = readPacks(dir);
  for (const a of answers) {
    const got = await readAnswer(places.get(a.name)!);
    assert.deepEqual([got?.data, got?.savedAt], [a.data, a.savedAt]);
  }
});

test('a damaged pack is skipped, a missing folder is empty', async () => {
  mock.method(console, 'warn', () => {});
  const bad = path.join(dir, 'bad');
  fs.mkdirSync(bad);
  fs.writeFileSync(path.join(bad, 'x.pack'), 'not a pack at all');
  assert.equal(readPacks(bad).size, 0);
  assert.equal(readPacks(path.join(dir, 'nowhere')).size, 0);
  writePack(path.join(dir, 'cut.pack'), 'cut', [{ name: 'ccc', savedAt: 1, data: { long: 'x'.repeat(500) } }]);
  const place = readPacks(dir).get('ccc')!;
  fs.truncateSync(place.file, place.at + 5);
  assert.equal(await readAnswer(place), undefined);
});

test('every shipped log has its finished fight list, and the client reads it from the pack', async () => {
  for (const file of fs.readdirSync(SHIPPED_DIR).filter((f) => f.endsWith('.pack'))) {
    const code = file.replace('.pack', '');
    // Straight from the pack: the disk cache may hold its own copy.
    const place = readPacks(SHIPPED_DIR).get(path.basename(cachePath(`${game.reportHost}/v1/report/fights/${code}?`)));
    assert.ok(place, `${code} has no fight list`);
    const list = (await readAnswer(place))?.data as { end: number; fights: unknown[] };
    assert.ok(list.fights.length);
    // Saved 12 hours after its end, so it's never asked for again (LIVE_REPORT_MS in client.ts).
    assert.ok(place.savedAt - list.end >= 12 * 60 * 60 * 1000, `${code} was saved while it could still grow`);
    assert.ok(await readCache(cachePath(`${game.reportHost}/v1/report/fights/${code}?`)));
  }
});
