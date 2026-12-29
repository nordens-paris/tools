// Collects WoW Forever raid kills for the healer score's reference pool: every healer's metrics on kills from raids
// spread over Warcraft Logs' execution rankings, from the cleanest to the last page, one log per guild, plus a second
// night for some guilds (for how steady the score is from week to week). Then run healer-score-ref.ts, which builds
// shared/healerScoreRef.json from it without requests.
//
//   npx tsx --env-file=.env scripts/healer-pool.ts [--raid=hyjal|barrow|onyxia] [--guilds=n] [--kills=n]
//     [--second=n] [--boss=3488] [--per-hour=1500] [--plan] [--reports=code,code] [--spec="Discipline Priest"] [--healers=3]
//   npx tsx --env-file=.env scripts/healer-pool.ts --again
//
// --again measures the kills already collected once more, with the metrics as they are now: for when a habit's
// definition changes. No requests while the kills are still in .cache/wcl.
// Without --raid, all three raids. About 2-3 requests per kill (healer-night.ts), about 1,100 in all. The hourly budget (3,600 points on older keys) may be shared with the hosted site, so it
// keeps to --per-hour, one kill at a time, and stops at the first rate limit. Saved after every kill: run it again to
// go on where it stopped. --plan only picks the raids. --reports takes these logs instead of picking any.
// For what the pool has too little of: --spec looks through raids (--look=120 a raid
// zone) for ones that brought the spec, and takes the kills that healer was on; --healers takes raids that brought that many. Both leave
// out guilds it has.
import fs from 'node:fs';
import type { HealerMetrics } from '../shared/types.ts';
import { healerMetrics } from '../server/analysis/healer/metrics.ts';
import { FightModel } from '../server/analysis/healer/model.ts';
import { WclClient } from '../server/wcl/client.ts';
import { healerSpecs } from '../server/specs/healers.ts';
import type { WclFight, WclFightsResponse, WclRaidRanking } from '../server/wcl/types.ts';
import { wclV2 } from '../server/wcl/v2.ts';
import { fetchHealerNight } from './healer-night.ts';

const args = process.argv.slice(2);
const text = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const flag = (name: string, fallback: number) => Number(text(name) ?? fallback);
const RAIDS = {
  // Ranked on: bosses from the start, the middle and the end of the raid, so raids that stopped halfway count too.
  // Few kills from many guilds: about 12 per boss in Hyjal, 16 in Barrow Deeps, where a raid of 10 has half the healers.
  // Second nights only there: the most bosses, so the best measure of how steady the score is.
  hyjal: { from: 3337, to: 3349, zone: 3002, rankedOn: [3337, 3342, 3349], guilds: 52, kills: 3, second: 12 },
  barrow: { from: 3483, to: 3491, zone: 3003, rankedOn: [3491, 3486, 3489], guilds: 48, kills: 3, second: 0 },
  onyxia: { from: 251084, to: 251084, zone: 3001, rankedOn: [251084], guilds: 15, kills: 1, second: 0 },
};
type Raid = (typeof RAIDS)[keyof typeof RAIDS];
const ONLY = text('raid') as keyof typeof RAIDS | undefined;
if (ONLY && !RAIDS[ONLY]) throw new Error('--raid is hyjal, barrow or onyxia');
const PER_HOUR = flag('per-hour', 1500);
/** Bosses were made easier by the hotfix of 16 December 2026: only kills from after it are like today's. */
const SINCE = Date.UTC(2026, 11, 17);
/** Ranking pages, clean to messy. Forever's go 20 deep. */
const PAGES = [1, 3, 6, 9, 12, 15, 18, 20];
const OUT = '.cache/healer-score-samples-forever.json';
const client = new WclClient(process.env.WCL_API_KEY!, process.env.WCL_HOST!);

export interface PoolSample {
  guild: string;
  /** 0: the guild's ranked night, 1: another one. */
  night: number;
  /** The ranking page the raid came from. */
  page: number;
  report: string;
  fight: number;
  bossId: number;
  boss: string;
  name: string;
  spec: string;
  m: HealerMetrics;
}
type Pick = Pick0 & { night: number };
interface Pick0 {
  guild: string;
  report: string;
  page: number;
  region?: string;
  server?: string;
  /** Only kills this healer was on (--spec). */
  healer?: string;
}

const isRateLimit = (err: unknown) => /rate limit/i.test((err as Error).message);
/** One boss's kills only, from the top of its ranking: for a boss too few raids have killed to turn up otherwise. */
const BOSS = flag('boss', 0);
const inRaid = (f: WclFight, raid: Raid) => !!f.kill && (BOSS ? f.boss === BOSS : f.boss >= raid.from && f.boss <= raid.to);

const SPEC = text('spec');
const HEALERS = flag('healers', 0);
/** How many raids' fight lists to look through for one, at a request each. */
const LOOK = flag('look', 120);

/**
 * Raids that brought a healer of the spec, from the same ranking pages as the rest. Not from the spec's own healing
 * rankings: those list 2,000 at most, the best parses first, and the pool would then hold better healers of this spec than of the others.
 */
async function pickSpec(raid: Raid, count: number): Promise<Pick[]> {
  const spec = healerSpecs.find((s) => s.label === SPEC);
  if (!spec) throw new Error(`--spec is one of ${healerSpecs.map((s) => s.label).join(', ')}`);
  const picks: Pick[] = [];
  let looked = 0;
  for (const p of await pickRaids(raid, LOOK)) {
    if (picks.length >= count) break;
    await pace();
    looked++;
    const fights = await client.fights(p.report).catch((err) => {
      if (isRateLimit(err)) throw err;
    });
    const kills = new Set(fights?.fights.filter((f) => inRaid(f, raid)).map((f) => f.id));
    const healer = fights?.friendlies.find((a) => a.icon === spec.icon && a.fights.some((f) => kills.has(f.id)));
    if (healer) picks.push({ ...p, healer: healer.name });
  }
  console.log(`  ${picks.length} of ${looked} raids brought a ${SPEC}`);
  return picks;
}

/** One log per guild, taken in turn from each ranking page, so clean and messy raids count alike. */
async function pickRaids(raid: Raid, count: number): Promise<Pick[]> {
  const byPage: WclRaidRanking[][] = [];
  const pages = BOSS ? [1, 2] : PAGES;
  for (const [i, page] of pages.entries()) {
    const r = await client.raidRankings(BOSS || raid.rankedOn[i % raid.rankedOn.length], 'execution', page);
    byPage.push(r.rankings.filter((x) => x.guildName && x.startTime >= SINCE && (!HEALERS || x.healers === HEALERS)));
  }
  const picks: Pick[] = [];
  const guilds = new Set<string>(HEALERS || SPEC ? samples.map((s) => s.guild) : []);
  const reports = new Set<string>();
  for (let at = 0; picks.length < count && byPage.some((p) => at < p.length); at++) {
    for (const [i, rows] of byPage.entries()) {
      const r = rows[at];
      const guild = r && `${r.guildName}-${r.serverName}-${r.regionName}`;
      if (!guild || guilds.has(guild) || reports.has(r.reportID) || picks.length >= count) continue;
      guilds.add(guild);
      reports.add(r.reportID);
      picks.push({ guild, report: r.reportID, page: pages[i], region: r.regionName, server: r.serverName, night: 0 });
    }
  }
  return picks;
}

/** Another night of the guild after the hotfix (not the same evening logged twice). */
async function secondNight(p: Pick, raid: Raid): Promise<Pick | undefined> {
  // By the report's own guild: names and servers in the rankings don't look guilds up. A personal log has none.
  const of = await wclV2().query<{ reportData: { report: { guild: { id: number } | null } | null } }>('query ($code: String!) { reportData { report(code: $code) { guild { id } } } }', { code: p.report });
  const id = of.reportData.report?.guild?.id;
  if (!id) return undefined;
  const reports = await wclV2().query<{ reportData: { reports: { data: { code: string; startTime: number }[] } } }>(
    'query ($guild: Int!, $zone: Int) { reportData { reports(guildID: $guild, zoneID: $zone, limit: 25) { data { code startTime } } } }',
    { guild: id, zone: raid.zone },
  );
  const list = reports.reportData.reports.data;
  const first = list.find((r) => r.code === p.report);
  const other = first && list.find((r) => r.startTime >= SINCE && Math.abs(r.startTime - first.startTime) > 20 * 60 * 60 * 1000);
  return other && { ...p, report: other.code, night: 1 };
}

const samples: PoolSample[] = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : [];
const done = new Set(samples.map((s) => `${s.report}:${s.fight}`));
const save = () => {
  fs.mkdirSync('.cache', { recursive: true });
  fs.writeFileSync(`${OUT}.tmp`, JSON.stringify(samples));
  fs.renameSync(`${OUT}.tmp`, OUT);
};
const killsOn = new Map<number, number>();
for (const key of done) {
  const boss = samples.find((s) => `${s.report}:${s.fight}` === key)!.bossId;
  killsOn.set(boss, (killsOn.get(boss) ?? 0) + 1);
}

/** Waits until the last hour's requests leave room for another kill. */
async function pace() {
  while (client.quota().requestsLastHour + 20 > PER_HOUR) await new Promise((r) => setTimeout(r, 15_000));
}

/** Whether the healer a raid was picked for was on this kill. */
const wasOn = (p: Pick, f: WclFight, fights: WclFightsResponse) => !p.healer || fights.friendlies.some((a) => a.name === p.healer && a.fights.some((x) => x.id === f.id));

async function collect(p: Pick, raid: Raid, perNight: number) {
  await pace();
  const fights = await client.fights(p.report);
  const already = fights.fights.filter((f) => done.has(`${p.report}:${f.id}`)).length;
  // The bosses with the fewest kills in the pool first, so every boss gets about as many.
  const todo = fights.fights
    .filter((f) => inRaid(f, raid) && !done.has(`${p.report}:${f.id}`) && (fights.start ?? Infinity) + f.start_time >= SINCE && wasOn(p, f, fights))
    .sort((a, b) => (killsOn.get(a.boss) ?? 0) - (killsOn.get(b.boss) ?? 0))
    .slice(0, Math.max(0, perNight - already));
  for (const data of await fetchHealerNight(client, p.report, todo, fights)) {
    const f = data.fight;
    try {
      const model = new FightModel(data);
      for (const [id, spec] of model.healers) {
        const m = healerMetrics(model, id);
        samples.push({ guild: p.guild, night: p.night, page: p.page, report: p.report, fight: f.id, bossId: f.boss, boss: f.name, name: m.name, spec: spec.label, m });
      }
      done.add(`${p.report}:${f.id}`);
      killsOn.set(f.boss, (killsOn.get(f.boss) ?? 0) + 1);
    } catch (err) {
      console.log(`  ${p.report}:${f.id} skipped (${(err as Error).message})`);
    }
  }
  save();
  return todo.length;
}

/** Every collected kill measured again, each night fetched as it was the first time (so the cache has it). */
async function measureAgain() {
  const nights = new Map<string, PoolSample[]>();
  for (const s of samples) nights.set(s.report, [...(nights.get(s.report) ?? []), s]);
  const fresh: PoolSample[] = [];
  for (const [report, was] of nights) {
    await pace();
    const fights = await client.fights(report);
    const kills = [...new Set(was.map((s) => s.fight))].map((id) => fights.fights.find((f) => f.id === id)!);
    for (const data of await fetchHealerNight(client, report, kills, fights)) {
      const model = new FightModel(data);
      const { guild, night, page } = was[0];
      for (const [id, spec] of model.healers) {
        const m = healerMetrics(model, id);
        fresh.push({ guild, night, page, report, fight: data.fight.id, bossId: data.fight.boss, boss: data.fight.name, name: m.name, spec: spec.label, m });
      }
    }
  }
  console.log(`Measured again: ${samples.length} healer kills before, ${fresh.length} now, ${client.quota().requestsLastHour} requests`);
  samples.splice(0, samples.length, ...fresh);
  save();
}

const given = text('reports')?.split(',');
if (args.includes('--again')) {
  await measureAgain();
  process.exit();
}
try {
  for (const [key, raid] of Object.entries(RAIDS)) {
    if (ONLY ? key !== ONLY : BOSS && !(BOSS >= raid.from && BOSS <= raid.to)) continue;
    const perNight = flag('kills', raid.kills);
    const seconds = given || SPEC || HEALERS ? 0 : flag('second', raid.second);
    const picks: Pick[] = given ? given.map((report) => ({ guild: report, report, page: 0, night: 0 })) : await (SPEC ? pickSpec : pickRaids)(raid, flag('guilds', raid.guilds));
    console.log(`${key}: ${picks.length} raids${given ? '' : ` from ranking pages ${[...new Set(picks.map((p) => p.page))].join(', ')}`}, up to ${(picks.length + seconds) * perNight} kills, at most ${PER_HOUR} requests an hour`);
    if (args.includes('--plan')) continue;
    let found = 0;
    for (const [i, p] of picks.entries()) {
      const again = found < seconds ? await secondNight(p, raid).catch((err) => void console.log(`  no second night: ${(err as Error).message}`)) : undefined;
      if (again) found++;
      for (const night of [p, again]) {
        if (!night) continue;
        try {
          const kills = await collect(night, raid, perNight);
          console.log(`${key} ${i + 1}/${picks.length} night ${night.night + 1}, page ${night.page}: ${kills} kills; ${done.size} kills, ${samples.length} healer kills, ${client.quota().requestsLastHour} requests this hour`);
        } catch (err) {
          if (isRateLimit(err)) throw err;
          console.log(`${night.report} skipped (${(err as Error).message})`);
        }
      }
    }
  }
  console.log(`Done: ${done.size} kills, ${samples.length} healer kills in ${OUT}`);
} catch (err) {
  console.log(`Stopped: ${(err as Error).message} Run it again later; ${done.size} kills are saved.`);
  process.exitCode = 1;
}
