// The whole raid at a glance: every player on every boss kill, with parse, consumes and potions,
// plus the officer checks in raidAudit.ts (gear, raid buffs, boss debuffs). Built from two calls per boss (damage
// table and debuff table), one more per kill for the totems, one event request over the whole log and one for everyone's percentiles (cached for
// hours), so it stays cheap on the Warcraft Logs quota.
import type { GuildSummary } from '../../shared/types.ts';
import { mayHeal } from '../specs/healers.ts';
import { mayTank } from '../specs/tanks.ts';
import { mayBeDps, specForIcon } from '../specs/index.ts';
import type { WclClient } from '../wcl/client.ts';
import { raidTitle } from '../raids.ts';
import { isPlayer } from '../wcl/types.ts';
import { raidPercentiles } from './characters.ts';
import { NOT_DPS, consumesAt, fetchRaidLog, gearIssues, killEvents, latestPull, othersUsed, potionsUsed, raidBuffCoverage, raidBuffRows, raidDeaths, raidDebuffs, raidDps, shoutDetails, withKillSpecs } from './raidAudit.ts';
import { iconByTalents } from '../specs/trees.ts';
import { flasksAtPulls } from './flasks.ts';
import { raidTotemRows, totemEvents } from './raidTotems.ts';
import { buffEventsIn } from './longBuffs.ts';

export async function guildSummary(client: WclClient, report: string): Promise<GuildSummary> {
  const fights = await client.fights(report);
  const kills = fights.fights.filter((f) => f.boss && f.kill);
  const players = fights.friendlies.filter((a) => isPlayer(a) && kills.some((k) => a.fights.some((f) => f.id === k.id)));

  const logEvents = kills.length ? fetchRaidLog(client, report, fights) : Promise.resolve([]);
  // For the totems: only kills with a shaman. The rest of the page doesn't need them, so it goes on without.
  const shamanOn = (f: (typeof kills)[number]) => players.some((p) => p.icon.startsWith('Shaman') && p.fights.some((x) => x.id === f.id));
  const totems = Promise.all(kills.map((f) => (shamanOn(f) ? totemEvents(client, report, f) : []))).catch(() => undefined);
  const fetchedTables = Promise.all(
    kills.map((f) => Promise.all([client.table('damage-done', report, { start: f.start_time, end: f.end_time }), client.bossDebuffs(report, f.start_time, f.end_time)])),
  );
  // Players who don't parse on DPS get no parse on the page. Someone who changed spec during the raid has only a class
  // in the log ("Druid"): a DPS player if they were one on at least half of their kills, whatever they ended the raid as.
  const dpsPlayers = Promise.all([logEvents, fetchedTables]).then(([log, tables]) => {
    const changed = new Set(raidDps(kills.map((f, i) => withKillSpecs(players.filter((p) => p.fights.some((x) => x.id === f.id)), tables[i][0], killEvents(log, f).infos))).map((p) => p.id));
    return new Set(players.filter((p) => (p.icon.includes('-') ? !NOT_DPS.has(p.icon) : changed.has(p.id))).map((p) => p.id));
  });
  const [log, tables, isDps, parses] = await Promise.all([
    logEvents,
    fetchedTables,
    dpsPlayers,
    raidPercentiles(client, report, fights, kills, async () => {
      const dps = await dpsPlayers;
      return players.filter((p) => dps.has(p.id));
    }),
  ]);
  const perBoss = kills.map((f, i) => {
    const [damage, debuffs] = tables[i];
    const inFight = withKillSpecs(players.filter((p) => p.fights.some((x) => x.id === f.id)), damage);
    return { fight: f, damage, debuffs, inFight, ...killEvents(log, f), buffCoverage: raidBuffCoverage(log, f, inFight), shouts: shoutDetails(log, f, inFight) };
  });
  const totemLogs = await totems;
  // Flask events from the whole log, for the new flasks combatant info doesn't list (see flasksAtPulls).
  const flaskEvents = buffEventsIn(log);
  // Each player's flask per kill, from all their kills together.
  const flasksOf = (id: number, icon: string) => {
    const theirs = perBoss.filter((b) => b.infos.some((i) => i.sourceID === id));
    const flasks = flasksAtPulls(
      theirs.map((b) => ({ start: b.fight.start_time, end: b.fight.end_time, info: b.infos.find((i) => i.sourceID === id) })),
      flaskEvents,
      id,
      iconByTalents(icon, latestPull(log, kills, id)),
    );
    return new Map(theirs.map((b, i) => [b.fight.id, flasks[i]]));
  };
  const flasks = new Map(players.map((p) => [p.id, flasksOf(p.id, p.icon)]));
  /** The spec they played on a kill. */
  const iconOn = (b: (typeof perBoss)[number], p: (typeof players)[number]) =>
    iconByTalents(b.inFight.find((x) => x.id === p.id)?.icon ?? p.icon, b.infos.find((i) => i.sourceID === p.id));

  return {
    report,
    title: raidTitle(fights.title, fights.fights.filter((f) => f.boss && f.kill).map((f) => f.boss)),
    startTime: fights.start,
    ...(parses.failed ? { parsesFailed: parses.failed } : {}),
    bosses: kills.map((f, i) => ({ fight: f.id, encounterId: f.boss, name: f.name, durationSec: (f.end_time - f.start_time) / 1000, deaths: raidDeaths(perBoss[i].events, f, players) })),
    raidBuffs: raidBuffRows(kills, new Map(perBoss.map((b) => [b.fight.id, b.buffCoverage])), players, new Map(perBoss.map((b) => [b.fight.id, b.shouts]))),
    ...(totemLogs ? { totems: raidTotemRows(perBoss.map((b, i) => ({ fight: b.fight, events: totemLogs[i], players: b.inFight, infos: b.infos }))) } : {}),
    debuffs: raidDebuffs(kills, new Map(perBoss.map((b) => [b.fight.id, b.debuffs])), players),
    players: players
      .map((p) => ({
        source: p.id,
        name: p.name,
        server: p.server,
        icon: p.icon,
        supported: !!specForIcon(p.icon) || mayBeDps(p.icon) || mayHeal(p.icon) || mayTank(p.icon),
        dps: isDps.has(p.id),
        fights: Object.fromEntries(
          perBoss
            .filter((b) => p.fights.some((f) => f.id === b.fight.id))
            .map((b) => {
              const durationSec = (b.fight.end_time - b.fight.start_time) / 1000;
              const info = b.infos.find((i) => i.sourceID === p.id);
              const icon = iconOn(b, p);
              const total = b.damage.entries.find((e) => e.id === p.id)?.total ?? 0;
              // By their spec on this kill: a healer's or tank's DPS and DPS parse say nothing, also on a DPS player's off kills.
              const asDps = isDps.has(p.id) && !NOT_DPS.has(icon);
              return [
                b.fight.id,
                {
                  ...(asDps ? { dps: durationSec ? total / durationSec : 0, percentile: parses.of(p, b.fight) } : {}),
                  consumes: consumesAt(info, icon, flasks.get(p.id)?.get(b.fight.id)),
                  potions: potionsUsed(b.events, p.id, info, b.fight.start_time),
                  others: othersUsed(b.events, p.id),
                },
              ];
            }),
        ),
        gearIssues: (() => {
          // A DPS player's latest kill as DPS: healing or tanking gear says nothing about their hit.
          const theirs = isDps.has(p.id) ? perBoss.filter((b) => !NOT_DPS.has(iconOn(b, p))).map((b) => b.fight) : kills;
          const info = latestPull(log, theirs, p.id);
          return info ? gearIssues(p.icon, info) : [];
        })(),
      }))
      .sort((a, b) => Number(b.dps) - Number(a.dps) || a.name.localeCompare(b.name)),
  };
}
