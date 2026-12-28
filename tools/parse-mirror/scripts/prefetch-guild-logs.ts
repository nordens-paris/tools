// Puts the guild's latest raids in data/guild-logs, so they come with the release: every Warcraft Logs answer the
// whole-raid page needs (a player's own raid page shares most of them). Run it before a release and commit the folder.
// Answers in this computer's cache or in the folder already aren't fetched again, so a run costs only the new raids:
// about 2 calls a kill and 3 a log. Parses and rankings change, so they're never included.
//
//   npm run prefetch-logs [-- --logs=12]
//
// Logs older than the newest `--logs` leave the folder; they're fetched when someone opens them, as before.
import fs from 'node:fs';
import path from 'node:path';

import { guildSummary } from '../server/analysis/guild.ts';
import { GUILD_ID } from '../server/game.ts';
import { readCache } from '../server/wcl/client.ts';
import { serverWclClient } from '../server/wcl/serverKeys.ts';
import { SHIPPED_DIR, writePack } from '../server/wcl/shippedLogs.ts';
import { wclV2 } from '../server/wcl/v2.ts';

/** A log is final this long after its end (LIVE_REPORT_MS in client.ts). */
const FINAL_MS = 12 * 60 * 60 * 1000;

const count = Number(process.argv.find((a) => a.startsWith('--logs='))?.slice(7) ?? 12);
if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error('--logs is a number of logs, 1 to 100.');
if (!wclV2().configured()) throw new Error('WCL_CLIENT_ID and WCL_CLIENT_SECRET are needed to list the guild’s logs (see .env.example).');

const logs = await wclV2().guildReportsById(GUILD_ID, count);
// An empty list is Warcraft Logs having a bad day, not a guild without raids: the folder stays as it is.
if (!logs.length) throw new Error('Warcraft Logs listed no logs for the guild.');

const client = serverWclClient();
if (!client) throw new Error('WCL_API_KEY is not set (see .env.example).');
// The page's parses come from v2 and change: not wanted here.
client.reportPercentiles = async () => [];

const packs = new Set<string>();
for (const { code, end } of logs) {
  const file = `${code}.pack`;
  if (Date.now() - end < FINAL_MS) {
    console.log(`${code}: ended less than 12 hours ago, may still grow. Left out.`);
    continue;
  }
  const before = client.quota().requestsLastHour;
  const bases = new Set<string>();
  client.onReportData = (base) => bases.add(base);
  const summary = await guildSummary(client, code);
  if (!summary.bosses.length) {
    console.log(`${code}: ${summary.title}: no boss kills. Left out.`);
    continue;
  }
  const answers = await Promise.all(
    [...bases].map(async (base) => {
      const hit = await readCache(base);
      if (!hit) throw new Error(`${code}: an answer is missing from the cache.`);
      return { name: path.basename(base), savedAt: hit.mtimeMs, data: hit.data };
    }),
  );
  writePack(path.join(SHIPPED_DIR, file), code, answers);
  packs.add(file);
  const kB = fs.statSync(path.join(SHIPPED_DIR, file)).size / 1024;
  console.log(`${code}: ${summary.title}: ${summary.bosses.length} kills, ${answers.length} answers, ${kB.toFixed(0)} kB, ${client.quota().requestsLastHour - before} calls`);
}

for (const old of fs.existsSync(SHIPPED_DIR) ? fs.readdirSync(SHIPPED_DIR) : []) {
  if (!old.endsWith('.pack') || packs.has(old)) continue;
  // Still among the newest but unfinished or empty now, or older than them: either way not shipped.
  fs.rmSync(path.join(SHIPPED_DIR, old));
  console.log(`${old}: removed, no longer among the guild's ${count} latest finished logs.`);
}
