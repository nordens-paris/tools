// The whole raid at a glance: every player on every boss kill, with parse, consumes and potions,
// plus the officer checks in raidAudit.ts (gear, raid buffs, boss debuffs). Built from a few calls per
// boss (damage table, combatant info, debuff table, one event query, buff tables) plus each player's parses
// (cached for hours), so it stays cheap on the Warcraft Logs quota.
import type { GuildSummary } from '../../shared/types.ts';
import { mayHeal } from '../specs/healers.ts';
import { mayTank } from '../specs/tanks.ts';
import { mayBeDps, specForIcon } from '../specs/index.ts';
import type { WclClient } from '../wcl/client.ts';
import { isPlayer } from '../wcl/types.ts';
import { optionalParses, parseOf, percentileOf } from './characters.ts';
import { NOT_DPS, consumesAt, fetchRaidEvents, iconByTalents, gearIssues, potionsUsed, raidBuffCoverage, raidBuffRows, raidDebuffs } from './raidAudit.ts';
import { reportZones } from '../wcl/forever.ts';
import { flasksAtPulls } from './flasks.ts';
import { longBuffEvents } from './longBuffs.ts';

export async function guildSummary(client: WclClient, report: string): Promise<GuildSummary> {
  const fights = await client.fights(report);
  const kills = fights.fights.filter((f) => f.boss && f.kill);
  const players = fights.friendlies.filter((a) => isPlayer(a) && kills.some((k) => a.fights.some((f) => f.id === k.id)));

  // Flask events from the whole log, for the new flasks combatant info doesn't list (see flasksAtPulls). One request.
  const longEvents = longBuffEvents(client, report, fights);
  // Awaited below; if a kill's requests fail first, its own failure mustn't go unhandled.
  longEvents.catch(() => {});
  const perBoss = await Promise.all(
    kills.map(async (f) => {
      const inFight = players.filter((p) => p.fights.some((x) => x.id === f.id));
      const [damage, extra, buffCoverage] = await Promise.all([
        client.table('damage-done', report, { start: f.start_time, end: f.end_time }),
        fetchRaidEvents(client, report, f),
        raidBuffCoverage(client, report, f, inFight),
      ]);
      return { fight: f, damage, ...extra, buffCoverage };
    }),
  );
  const flaskEvents = await longEvents;
  // Each player's flask per kill, from all their kills together.
  const flasksOf = (id: number, icon: string) => {
    const theirs = perBoss.filter((b) => b.infos.some((i) => i.sourceID === id));
    const flasks = flasksAtPulls(
      theirs.map((b) => ({ start: b.fight.start_time, end: b.fight.end_time, info: b.infos.find((i) => i.sourceID === id) })),
      flaskEvents,
      id,
      iconByTalents(icon, latestInfo(id)?.infos.find((i) => i.sourceID === id)),
    );
    return new Map(theirs.map((b, i) => [b.fight.id, flasks[i]]));
  };
  // Gear is checked on each player's latest kill.
  const latestInfo = (id: number) => [...perBoss].reverse().find((b) => b.infos.some((i) => i.sourceID === id));
  const flasks = new Map(players.map((p) => [p.id, flasksOf(p.id, p.icon)]));

  // Look up one player first: once their server's region is known, everyone else on it needs
  // only one request.
  const lookups = optionalParses();
  const lookup = async (p: (typeof players)[number]) => [p.id, await lookups.of(client, p.name, p.server, reportZones(fights), 'dps', report)] as const;
  const first = players.length ? [await lookup(players[0])] : [];
  const parses = new Map([...first, ...(await Promise.all(players.slice(1).map(lookup)))]);

  return {
    report,
    title: fights.title,
    startTime: fights.start,
    ...(lookups.failed ? { parsesFailed: lookups.failed } : {}),
    bosses: kills.map((f) => ({ fight: f.id, encounterId: f.boss, name: f.name, durationSec: (f.end_time - f.start_time) / 1000 })),
    raidBuffs: raidBuffRows(kills, new Map(perBoss.map((b) => [b.fight.id, b.buffCoverage])), players),
    debuffs: raidDebuffs(kills, new Map(perBoss.map((b) => [b.fight.id, b.debuffs])), players),
    players: players
      .map((p) => ({
        source: p.id,
        name: p.name,
        server: p.server,
        icon: p.icon,
        supported: !!specForIcon(p.icon) || mayBeDps(p.icon) || mayHeal(p.icon) || mayTank(p.icon),
        dps: !NOT_DPS.has(iconByTalents(p.icon, latestInfo(p.id)?.infos.find((i) => i.sourceID === p.id))),
        fights: Object.fromEntries(
          perBoss
            .filter((b) => p.fights.some((f) => f.id === b.fight.id))
            .map((b) => {
              const durationSec = (b.fight.end_time - b.fight.start_time) / 1000;
              const total = b.damage.entries.find((e) => e.id === p.id)?.total ?? 0;
              return [
                b.fight.id,
                {
                  dps: durationSec ? total / durationSec : 0,
                  percentile: percentileOf(parseOf(parses.get(p.id) ?? [], fights, b.fight)),
                  consumes: consumesAt(b.infos.find((i) => i.sourceID === p.id), p.icon, flasks.get(p.id)?.get(b.fight.id)),
                  potions: potionsUsed(b.events, p.id, b.infos.find((i) => i.sourceID === p.id), b.fight.start_time),
                },
              ];
            }),
        ),
        gearIssues: (() => {
          const b = latestInfo(p.id);
          const info = b?.infos.find((i) => i.sourceID === p.id);
          return b && info ? gearIssues(p.icon, info) : [];
        })(),
      }))
      .sort((a, b) => Number(b.dps) - Number(a.dps) || a.name.localeCompare(b.name)),
  };
}
