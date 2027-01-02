// A character's recent raids, for the front page's search by name: their latest logs on Warcraft Logs with the boss
// kills they were in and their ID in each log, so a pick opens the raid or the kill without another lookup.
import type { CharacterRaid, CharacterRaids } from '../../shared/types.ts';
import { BadRequest } from '../errors.ts';
import { raidOf } from '../game.ts';
import { encounterName, raidZoneOf } from '../raids.ts';
import type { WclV2 } from '../wcl/v2.ts';
import { HEALER_PARSE_SPECS, isDpsParse, optionalParses, percentileOf } from './characters.ts';

/** The same kill in two people's logs is pulled within this of each other (as parseOf in characters.ts). */
export const SAME_KILL_MS = 120_000;

export async function characterRaids(v2: Pick<WclV2, 'characterReports' | 'reportKills' | 'parses'>, id: number, guildId: number): Promise<CharacterRaids> {
  const character = await v2.characterReports(id);
  if (!character) throw new BadRequest('Warcraft Logs has no such character.');
  if (character.hidden) throw new BadRequest(`${character.name} is hidden on Warcraft Logs.`);

  const read = await Promise.allSettled(character.reports.map((code) => v2.reportKills(code)));
  const failures = read.filter((r) => r.status === 'rejected');
  if (failures.length && failures.length === read.length) throw failures[0].reason;

  const isThem = (p: { name: string; server: string }) =>
    p.name.toLowerCase() === character.name.toLowerCase() && (!p.server || p.server.toLowerCase() === character.server.toLowerCase());
  const logs = read.flatMap((r, i) => {
    const log = r.status === 'fulfilled' ? r.value : undefined;
    const me = log?.players.find(isThem);
    if (!log || !me) return [];
    // Raid bosses only: a dungeon run is a kill too on Warcraft Logs.
    const kills = log.kills.filter((k) => k.players.includes(me.id) && raidOf(k.encounterId));
    return [{ report: character.reports[i], log, me, kills }];
  });

  // Several people log the same raid. Each kill goes to one log: the guild's own first (it has every raider, and comes
  // with the tool), then the one with most of the character's kills.
  logs.sort((a, b) => Number(b.log.guildId === guildId) - Number(a.log.guildId === guildId) || b.kills.length - a.kills.length);
  const listed: { encounterId: number; at: number }[] = [];
  const raids: CharacterRaid[] = [];
  /** Each listed kill with what finds its parse. */
  const pulls: { kill: CharacterRaid['kills'][number]; encounterId: number; at: number; healed: boolean }[] = [];
  for (const { report, log, me, kills } of logs) {
    const mine = kills.filter((k) => !listed.some((l) => l.encounterId === k.encounterId && Math.abs(l.at - (log.start + k.start)) < SAME_KILL_MS));
    if (!mine.length) continue;
    listed.push(...mine.map((k) => ({ encounterId: k.encounterId, at: log.start + k.start })));
    const shown = mine.map((k) => ({ fight: k.id, name: encounterName(k.encounterId, k.name), durationSec: (k.end - k.start) / 1000 }));
    const healed = HEALER_PARSE_SPECS.includes(me.icon.split('-')[1] ?? '');
    pulls.push(...mine.map((k, i) => ({ kill: shown[i], encounterId: k.encounterId, at: log.start + k.start, healed })));
    raids.push({
      report,
      title: log.title,
      startTime: log.start + mine[0].start,
      zones: [...new Set(mine.map((k) => raidOf(k.encounterId)!))],
      source: me.id,
      icon: me.icon,
      kills: shown,
    });
  }
  raids.sort((a, b) => b.startTime - a.startTime);

  // Their parses, as on the progress page: one lookup per raid zone and role, kept for 6 hours. The list works without.
  const lookups = optionalParses();
  for (const healed of [false, true]) {
    const group = pulls.filter((p) => p.healed === healed);
    if (!group.length) continue;
    const zones = [...new Set(group.map((p) => raidZoneOf(p.encounterId)!))];
    const parses = (await lookups.of(v2, character.name, character.server, zones, healed ? 'hps' : 'dps', raids[0].report)).filter((p) => (healed ? HEALER_PARSE_SPECS.includes(p.spec) : isDpsParse(p)));
    for (const { kill, encounterId, at } of group) {
      const percentile = percentileOf(parses.find((p) => p.encounterID === encounterId && Math.abs(p.startTime - at) < SAME_KILL_MS));
      if (percentile !== undefined) kill.percentile = percentile;
    }
  }
  return { id, name: character.name, className: character.className, raids, failed: failures.length };
}
