// Dev helper: a Forever report's boss fights, and one player's combatant info at each: spec icon, talent string,
// unknown talent IDs.
// Usage: npx tsx --env-file=.env scripts/pulls-probe.ts <report> [source]

import { WclClient } from '../server/wcl/client.ts';

const [report, source] = process.argv.slice(2);
const client = new WclClient(process.env.WCL_API_KEY!, process.env.WCL_HOST);
const fights = await client.fights(report);
for (const f of fights.fights.filter((x) => x.boss)) {
  console.log(`${f.id}\t${f.name}\tboss ${f.boss}\t${((f.end_time - f.start_time) / 1000).toFixed(0)}s\t${f.kill ? 'kill' : 'wipe'}`);
}
if (source) {
  const actor = fights.friendlies.find((a) => a.id === Number(source))!;
  for (const f of fights.fights.filter((x) => x.boss && actor.fights.some((y) => y.id === x.id))) {
    const me = (await client.combatantInfos(report, f.start_time, f.end_time)).find((i) => i.sourceID === actor.id);
    const spec = { specName: actor.icon.split("-")[1] };
    console.log(`${f.name}: ${actor.name} ${actor.icon} spec=${spec?.specName ?? '-'} talents=${me?.talentsString ?? '-'} split=${me?.talents?.map((t) => t.id).join('/')} unknown=${me?.unknownTalents?.length ?? 0} gear=${me?.gear?.length ?? 0}`);
  }
}
