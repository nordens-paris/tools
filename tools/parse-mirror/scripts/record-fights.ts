// Records what collecting some players' fights asks Warcraft Logs (and the armory) into a test fixture, with the
// players' names and the report code replaced, for tests/helpers/wclReplay.ts.
// Usage: npx tsx --env-file=.env scripts/record-fights.ts <out name> <report> <fight> <id=Name[:tank]>...
//   e.g. record-fights.ts bandalar LPrd... 1 "38=Fury One" "24=Hunter One" "36=Tank One:tank"
// Uncached requests use the .env key: keep it to a few players (see docs/developer-tools.md).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { requestKey, type Recording } from '../tests/helpers/wclReplay.ts';

const [name, report, fightArg, ...players] = process.argv.slice(2);
if (!name || !report || !fightArg || !players.length) throw new Error('Usage: record-fights.ts <out name> <report> <fight> <id=Name[:tank]>...');
const fight = Number(fightArg);
const FAKE_REPORT = 'TestReport000001';

// An empty cache, so every request goes out and is recorded.
process.env.PARSE_MIRROR_CACHE = mkdtempSync(path.join(os.tmpdir(), 'pm-record-'));
const { WclClient } = await import('../server/wcl/client.ts');
const { collectPlayerFight } = await import('../server/analysis/collect.ts');
const { specForIcon } = await import('../server/specs/index.ts');
const { tankSimSpecs } = await import('../server/specs/tank-sim.ts');
const { parseArmoryPage } = await import('../server/armory/race.ts');

const answers: Record<string, string> = {};
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const res = await realFetch(input, init);
  if (!res.ok) return res;
  let body = await res.clone().text();
  // An armory page is half a megabyte; the test only needs the character's class and race.
  if (url.includes('worldofwarcraft.blizzard.com')) {
    const found = parseArmoryPage(body);
    body = found ? `characterProfileInitialState {"class":{"id":0,"name":"${found.className}"},"race":{"id":0,"name":"${found.race}"}}` : '';
  }
  answers[requestKey(url)] = body;
  return res;
}) as typeof fetch;

const client = new WclClient(process.env.WCL_API_KEY!, process.env.WCL_HOST ?? 'fresh.warcraftlogs.com');
const fights = await client.fights(report);
const wanted = players.map((p) => {
  const [id, rest] = p.split('=');
  const [label, role] = rest.split(':');
  return { id: Number(id), label, tank: role === 'tank' };
});
for (const p of wanted) {
  const actor = fights.friendlies.find((a) => a.id === p.id);
  if (!actor) throw new Error(`No actor ${p.id}`);
  const spec = p.tank ? tankSimSpecs[actor.type] : specForIcon(actor.icon);
  if (!spec) throw new Error(`No spec for ${actor.icon}`);
  await collectPlayerFight(client, spec, report, fight, p.id, { region: 'eu' });
  console.log(`Collected ${actor.name} (${actor.icon}) as ${p.label}`);
}
globalThis.fetch = realFetch;

// Everyone's name out, longest first (a name inside another stays whole): the chosen labels, or "Raider <id>".
const labels = new Map(wanted.map((p) => [p.id, p.label]));
const names = fights.friendlies
  .filter((a) => a.name && a.type !== 'Pet')
  .map((a) => [a.name, labels.get(a.id) ?? `Raider ${a.id}`] as const)
  .sort((a, b) => b[0].length - a[0].length);
const scrub = (text: string) => {
  let out = text.split(report).join(FAKE_REPORT);
  for (const [real, fake] of names) {
    out = out.split(real).join(fake);
    // The armory's address has the name in lower case with dashes.
    out = out.split(real.toLowerCase().replace(/\s+/g, '-')).join(fake.toLowerCase().replace(/\s+/g, '-'));
  }
  return out;
};
const recording: Recording = {
  about: `Fight ${fight} of a WoW Forever report (code and names replaced): ${wanted.map((p) => `${p.label} (actor ${p.id})`).join(', ')}`,
  answers: Object.fromEntries(Object.entries(answers).map(([k, v]) => [scrub(k), scrub(v)])),
};
const out = path.resolve('tests/fixtures/wcl', `${name}.json.gz`);
mkdirSync(path.dirname(out), { recursive: true });
const gz = gzipSync(JSON.stringify(recording), { level: 9 });
writeFileSync(out, gz);
console.log(`${Object.keys(answers).length} answers, ${(JSON.stringify(recording).length / 1024).toFixed(0)} kB, ${(gz.length / 1024).toFixed(0)} kB gzipped: ${out}`);
