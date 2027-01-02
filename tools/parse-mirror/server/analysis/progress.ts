// One character over time: every ranked kill of each boss in the report's raid tier, oldest
// first, from a single (cached) Warcraft Logs request.
import type { ProgressSummary } from '../../shared/types.ts';
import type { WclClient } from '../wcl/client.ts';
import { BadRequest } from '../errors.ts';
import { encounterName } from '../raids.ts';
import { mayHeal } from '../specs/healers.ts';
import { HEALER_PARSE_SPECS, isDpsParse, isPending, parsesFor } from './characters.ts';
import { reportZones } from '../wcl/forever.ts';

export async function progressSummary(client: WclClient, report: string, source: number): Promise<ProgressSummary> {
  const fights = await client.fights(report);
  const actor = fights.friendlies.find((a) => a.id === source);
  if (!actor) throw new BadRequest(`Player ${source} not found in report ${report}`);
  // Every raid in the log: one can hold Onyxia and Hyjal.
  const dps = await parsesFor(client, actor.name, actor.server, reportZones(fights), 'dps', report);
  // Healers rank on healing: whichever the character has more kills of.
  const heals = mayHeal(actor.icon) ? await parsesFor(client, actor.name, actor.server, reportZones(fights), 'hps', report) : undefined;
  const healKills = heals?.parses.filter((p) => HEALER_PARSE_SPECS.includes(p.spec)) ?? [];
  const notHeals = dps.parses.filter((p) => !HEALER_PARSE_SPECS.includes(p.spec));
  const healer = healKills.length > notHeals.length;
  // The same for a kill a DPS player tanked. Someone who mostly tanks keeps theirs: it's all they have.
  const asDps = notHeals.filter(isDpsParse);
  const dpsKills = asDps.length * 2 >= notHeals.length ? asDps : notHeals;
  // Warcraft Logs' DPS parses can include kills someone healed: their damage there says nothing about their DPS.
  const parses = healer ? healKills : dpsKills;
  const region = healer ? heals?.region : dps.region;

  const byBoss = new Map<number, ProgressSummary['bosses'][number]>();
  // The same kill can be in two reports (two people logging), pulled moments apart; keep one.
  const lastPull = new Map<number, number>();
  // Kills without a percentile yet (fresh rankings) wait until Warcraft Logs has one.
  for (const p of [...parses].filter((x) => !isPending(x)).sort((a, b) => a.startTime - b.startTime)) {
    if (p.startTime - (lastPull.get(p.encounterID) ?? -Infinity) < 120_000) continue;
    lastPull.set(p.encounterID, p.startTime);
    const boss = byBoss.get(p.encounterID) ?? { encounterId: p.encounterID, name: encounterName(p.encounterID, p.encounterName), kills: [] };
    boss.kills.push({
      report: p.reportID,
      fight: p.fightID,
      startTime: p.startTime,
      percentile: p.percentile,
      dps: p.total,
      durationSec: p.duration / 1000,
      itemLevel: p.ilvlKeyOrPatch,
      spec: p.spec,
    });
    byBoss.set(p.encounterID, boss);
  }
  // Kills still waiting for a percentile, one per pull (two reports of the same kill are pulled moments apart).
  const pending = parses.filter(isPending).sort((a, b) => a.startTime - b.startTime);
  // One that has its percentile from the other report isn't waiting.
  const ranked = (p: (typeof pending)[number]) => byBoss.get(p.encounterID)?.kills.some((k) => Math.abs(k.startTime - p.startTime) < 120_000);
  const pendingKills = pending.filter((p, i) => !ranked(p) && !pending.slice(0, i).some((q) => q.encounterID === p.encounterID && p.startTime - q.startTime < 120_000)).length;
  return {
    report,
    metric: healer ? 'hps' : 'dps',
    ...(pendingKills ? { pendingKills } : {}),
    player: { name: actor.name, server: actor.server, region, icon: actor.icon, source },
    bosses: [...byBoss.values()],
  };
}
