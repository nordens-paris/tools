// Which talents do nothing for a spec's DPS in WoWSims: threat, healing, survival and what the sim doesn't model. For
// the spec's best players on each boss given, every talent is taken out of their build, or put in, and their kill simmed
// with the same random numbers: when that changes not one number for any of them, it goes into data/talent-no-dps.json.
// The Talents finding leaves those out (server/analysis/findings.ts). Run it again when WoWSims' talents change: about
// four Warcraft Logs requests a player and a few minutes of sims. Give a boss with adds and one without: area talents
// need the first, and what's only cast on one target (Overpower) the second.
// Usage: npx tsx --env-file=.env scripts/talent-dps.ts <encounter ID,encounter ID...> [spec key]...
import fs from 'node:fs';
import os from 'node:os';

import { topCandidates } from '../server/analysis/analyze.ts';
import { collectPlayerFight, type PlayerFightRaw } from '../server/analysis/collect.ts';
import { talentMax, talentPoints, withTalent } from '../server/data/talents.ts';
import { buildRequest, encounterOf, environmentOf, setupFromRaw } from '../server/sim/request.ts';
import { runSim } from '../server/sim/runner.ts';
import { limited } from '../server/sim/scenarios.ts';
import { specs } from '../server/specs/index.ts';
import type { SpecConfig } from '../server/specs/types.ts';
import { WclClient } from '../server/wcl/client.ts';

const OUT = 'data/talent-no-dps.json';
const PLAYERS = 3;
const [encounters, ...only] = process.argv.slice(2);
const client = new WclClient(process.env.WCL_API_KEY!, process.env.WCL_HOST);
const run = limited((req: unknown) => runSim(process.env.WOWSIMS_CLI || 'bin/wowsimcli.exe', req), Math.max(1, os.cpus().length - 4));
const result: Record<string, string[]> = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};

/** The best players of a spec on a boss with their talents in the log. */
async function best(spec: SpecConfig, encounter: number): Promise<PlayerFightRaw[]> {
  const { candidates } = await topCandidates(client, spec, encounter);
  const raws: PlayerFightRaw[] = [];
  for (const c of candidates.filter((x) => !x.hidden)) {
    if (raws.length === PLAYERS) break;
    const source = (await client.fights(c.report).catch(() => undefined))?.friendlies.find((a) => a.name === c.name && a.type === spec.wcl.actorType && a.fights.some((f) => f.id === c.fight))?.id;
    const raw = source === undefined ? undefined : await collectPlayerFight(client, spec, c.report, c.fight, source, { rank: c.rank }).catch(() => undefined);
    if (raw?.fight.talentSource === 'log') raws.push(raw);
  }
  return raws;
}

for (const spec of specs.filter((s) => !only.length || only.includes(s.key))) {
  const max = talentMax(spec.className);
  // What nobody's numbers changed for yet: each player only checks those.
  let left = [...max.keys()];
  let players = 0;
  for (const encounter of encounters.split(',').map(Number)) {
    for (const raw of await best(spec, encounter)) {
      const env = environmentOf(raw, spec);
      const sim = async (talents: string) => {
        const player = { ...setupFromRaw({ ...raw, fight: { ...raw.fight, talents } }, spec), skipSpells: [] };
        return (await run(buildRequest({ spec, player, env, durationSec: Math.min(150, raw.fight.durationSec), encounter: encounterOf(raw), iterations: 10 }))).avg;
      };
      const base = await sim(raw.fight.talents);
      const mine = talentPoints(spec.className, raw.fight.talents);
      const same = await Promise.all(left.map(async (name) => (await sim(withTalent(spec.className, raw.fight.talents, name, mine.get(name) ? 0 : max.get(name)!))) === base));
      left = left.filter((_, i) => same[i]);
      players++;
    }
  }
  if (players) result[spec.key] = left;
  console.log(`${spec.key} (${players} players): ${players ? left.join(', ') : 'nobody with talents in the log'}`);
}
fs.writeFileSync(OUT, `${JSON.stringify(Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b))), null, 2)}\n`);
console.log('requests in the last hour', client.quota().requestsLastHour);
