import type { AuraUptime } from '../../shared/types.ts';
import { FLASK_BUFF_IDS, slayerPotion } from '../data/consumes.ts';
import { bossInfo } from '../game.ts';
import type { WclReader } from '../wcl/reader.ts';
import { EVENT_BUFFS } from './eventBuffs.ts';
import { EVIDENCE_BUFF_IDS } from './stamina.ts';
import type { WclEvent, WclFightsResponse } from '../wcl/types.ts';

/**
 * Class buffs that last most of a raid night. WoW Forever's log takes them off at each death but rarely logs them going
 * back on (no apply, no cast), and its combatant info has no auras from other players. So Warcraft Logs' buff tables
 * show most of a raid without them after each player's first death of the night. Names match the raid page's rows.
 */
export const LONG_BUFFS: { name: string; ids: number[] }[] = [
  { name: 'Arcane Intellect', ids: [10157, 23028] },
  { name: 'Fortitude', ids: [10938, 21564] },
  { name: 'Mark of the Wild', ids: [9885, 21850] },
  { name: 'Divine Spirit', ids: [27841, 27681] },
  { name: 'Shadow Protection', ids: [10958, 27683] },
  { name: 'Blessing of Kings', ids: [20217, 25898] },
  { name: 'Blessing of Might', ids: [19838, 25291, 25782, 25916] },
  { name: 'Blessing of Wisdom', ids: [19854, 25290, 25894, 25918] },
];
const LONG_BUFF_IDS = LONG_BUFFS.flatMap((b) => b.ids);
const groupOf = (id: number) => LONG_BUFFS.find((b) => b.ids.includes(id));

const LONG_EVENT_IDS = [...LONG_BUFF_IDS, ...FLASK_BUFF_IDS, ...EVIDENCE_BUFF_IDS];
// What Warcraft Logs' buffs view returns of an aura.
const BUFF_EVENT_TYPES = ['applybuff', 'applybuffstack', 'refreshbuff', 'removebuff', 'removebuffstack'];
const reportEndOf = (fights: WclFightsResponse) => Math.max(0, ...fights.fights.map((f) => f.end_time));

/** Only the events of auras going on and off, as Warcraft Logs' buffs view returns them. */
export const buffEventsIn = (events: WclEvent[]) => events.filter((e) => BUFF_EVENT_TYPES.includes(e.type));
const buffFilter = (ids: number[]) => `type in (${BUFF_EVENT_TYPES.map((t) => `"${t}"`).join(', ')}) and ability.id in (${ids.join(', ')})`;

/**
 * One player's events of the long class buffs and flasks, and of the buffs that can pass for a new flask in the
 * Stamina (stamina.ts EVIDENCE_BUFFS), the whole log. From playerLogEvents, so the flask search shares the request.
 */
export async function longBuffEvents(client: Pick<WclReader, 'events'>, report: string, fights: WclFightsResponse, name: string, boss: number) {
  return buffEventsIn(await playerLogEvents(client, report, fights, name, boss));
}

/**
 * Everyone's events over the whole log that the raid pages need, in one request (a page or two): the long class
 * buffs, flasks and flask evidence, the raid buffs that log only their changes (eventBuffs.ts), combatant info at
 * each pull, deaths, and casts of `casts` (potions and runes).
 */
export function raidLogEvents(client: Pick<WclReader, 'events'>, report: string, fights: WclFightsResponse, casts: number[]) {
  const buffs = buffFilter([...LONG_EVENT_IDS, ...EVENT_BUFFS.filter((b) => !b.hunterOnly).flatMap((b) => b.ids)]);
  return client.events('summary', report, 0, reportEndOf(fights), {
    filter: `type="combatantinfo" or type="death" or (type="cast" and ability.id in (${casts.join(', ')})) or (${buffs})`,
  });
}

/**
 * One player's events over the whole log that a DPS analysis needs, in one request: their long class buffs, flasks
 * and flask evidence (as the buffs view returns them), and their combatant info at each pull (flasks.ts pullsOf, and a
 * warlock's Demonic Sacrifice check). The summary view returns the same events as the buffs view did, without its
 * `pin` field, which nothing reads. On a boss that a potion works against (`boss`, the encounter ID; see slayerPotion.ts)
 * that potion's buff too. Every caller passes the same boss, or it would be another request.
 */
export function playerLogEvents(client: Pick<WclReader, 'events'>, report: string, fights: WclFightsResponse, name: string, boss: number) {
  const potion = slayerPotion(bossInfo(boss).mobType);
  const who = `"${name.replace(/"/g, '\\"')}"`;
  const buffs = `(target.name=${who} and ${buffFilter([...LONG_EVENT_IDS, ...(potion ? [potion.buff] : [])])})`;
  return client.events('summary', report, 0, reportEndOf(fights), { filter: `${buffs} or (type="combatantinfo" and source.name=${who})` });
}

type LongBuff = (typeof LONG_BUFFS)[number];
/** The log's events of the long class buffs by player and buff, in order: the raid page asks per player, buff and kill. */
const indexed = new WeakMap<WclEvent[], Map<number, Map<LongBuff, WclEvent[]>>>();
function byPlayerAndBuff(events: WclEvent[]) {
  const known = indexed.get(events);
  if (known) return known;
  const index = new Map<number, Map<LongBuff, WclEvent[]>>();
  for (const e of events) {
    if (e.targetID === undefined || !e.ability || (e.type !== 'applybuff' && e.type !== 'refreshbuff' && e.type !== 'removebuff')) continue;
    const group = groupOf(e.ability.guid);
    if (!group) continue;
    const own = index.get(e.targetID) ?? new Map<LongBuff, WclEvent[]>();
    index.set(e.targetID, own);
    own.set(group, [...(own.get(group) ?? []), e]);
  }
  for (const own of index.values()) for (const evs of own.values()) evs.sort((a, b) => a.timestamp - b.timestamp);
  indexed.set(events, index);
  return index;
}

/**
 * One player's long class buffs on a fight, from the whole log's events of them. Off at a removal and on at an apply,
 * as Warcraft Logs reads them, but with the rest of the log as evidence for the pull: a buff is on at the pull when
 * the next event takes it off or refreshes it (no apply logged in between), when the last one before left it on, or when the last
 * one before took it off and nothing follows (the raid rebuffed without a logged apply). It's off when an apply is
 * the next event after a removal, or when the log never shows it on the player.
 */
export function longBuffUptimes(events: WclEvent[], target: number, start: number, end: number): AuraUptime[] {
  const out: AuraUptime[] = [];
  if (end <= start) return out;
  const own = byPlayerAndBuff(events).get(target);
  for (const group of LONG_BUFFS) {
    const evs = own?.get(group);
    if (!evs) continue;
    const off = (e: WclEvent) => e.type === 'removebuff';
    const prev = evs.filter((e) => e.timestamp < start).at(-1);
    const next = evs.find((e) => e.timestamp >= start);
    let on = next ? off(next) || next.type === 'refreshbuff' || (!!prev && !off(prev)) : true;
    const bands: [number, number][] = [];
    const starts: number[] = on ? [0] : [];
    let from = start;
    const sec = (t: number) => Math.round((t - start) / 100) / 10;
    const inFight = evs.filter((e) => e.timestamp >= start && e.timestamp <= end);
    for (const e of inFight) {
      if (off(e) && on) {
        bands.push([sec(from), sec(e.timestamp)]);
        on = false;
      } else if (!off(e) && !on) {
        on = true;
        from = e.timestamp;
        starts.push(sec(from));
      }
    }
    if (on) bands.push([sec(from), sec(end)]);
    const upSec = bands.reduce((s, [a, b]) => s + (b - a), 0);
    if (upSec <= 0) continue;
    // The rank the fight saw: its last event, else the nearest one outside it.
    const ability = (inFight.at(-1) ?? next ?? prev)!.ability!;
    out.push({ id: ability.guid, name: ability.name, icon: ability.abilityIcon?.replace(/\.jpg$/, ''), uptimePct: Math.min(100, (upSec / ((end - start) / 1000)) * 100), uses: starts.length, starts, bands });
  }
  return out;
}

/** The buff table's auras with the long class buffs read from the whole log: per buff, the higher uptime of the two. */
export function withLongBuffs(table: AuraUptime[], inferred: AuraUptime[]): AuraUptime[] {
  const better = inferred.filter((l) => !table.some((b) => groupOf(b.id) === groupOf(l.id) && b.uptimePct >= l.uptimePct));
  const replaced = new Set(better.map((l) => groupOf(l.id)));
  return [...table.filter((b) => !replaced.has(groupOf(b.id))), ...better];
}

/** A long class buff's uptime percent for one player on a fight (0 when the log never shows it), by its raid-page name. */
export const longBuffPct = (uptimes: AuraUptime[], name: string) => uptimes.find((u) => groupOf(u.id)?.name === name)?.uptimePct;

// Who brings each long class buff. In WoW Forever Blessing of Kings and Divine Spirit aren't talents: every paladin
// and every priest has them.
const BROUGHT_BY: Record<string, { by: string; id: number }> = {
  'Arcane Intellect': { by: 'Mage', id: 23028 },
  Fortitude: { by: 'Priest', id: 21564 },
  'Mark of the Wild': { by: 'Druid', id: 21850 },
  'Divine Spirit': { by: 'Priest', id: 27841 },
  'Shadow Protection': { by: 'Priest', id: 27683 },
};
// One blessing per paladin on each player, in the order a raid hands them out. The Greater ranks the logs show.
// WoW Forever has no Blessing of Salvation (its threat drop went to the tanks' stances).
const BLESSING_IDS: Record<string, number> = { 'Blessing of Kings': 25898, 'Blessing of Might': 25782, 'Blessing of Wisdom': 25894 };

/** Physical players with mana, who get Wisdom from a third paladin: Enhancement, Retribution and Feral. */
const HYBRIDS = /^(Shaman-Enhancement|Paladin-Retribution|Druid-(Feral|Guardian))/;

/**
 * The blessings a player gets, in order: Kings, then Wisdom for a hunter (Might is melee attack power only), then
 * Might; Kings, Might, then Wisdom for the hybrids (Enhancement, Retribution, Feral); Kings and Might for warriors,
 * rogues and other tanks; Kings and Wisdom for casters and healers.
 */
export function blessingOrder(playerIcon: string, physical: boolean): string[] {
  if (playerIcon.startsWith('Hunter')) return ['Blessing of Kings', 'Blessing of Wisdom', 'Blessing of Might'];
  if (HYBRIDS.test(playerIcon)) return ['Blessing of Kings', 'Blessing of Might', 'Blessing of Wisdom'];
  return physical ? ['Blessing of Kings', 'Blessing of Might'] : ['Blessing of Kings', 'Blessing of Wisdom'];
}

/** The blessings a player can have from the kill's paladins, one from each. */
export const blessingsFor = (icons: string[], playerIcon: string, physical: boolean) =>
  blessingOrder(playerIcon, physical).slice(0, icons.filter((i) => i === 'Paladin' || i.startsWith('Paladin-')).length);

/** Whether a buff is a blessing the kill's paladins had no one left to give this player: nothing they missed. */
export const blessingToSpare = (name: string, icons: string[], playerIcon: string, physical: boolean) => name in BLESSING_IDS && !blessingsFor(icons, playerIcon, physical).includes(name);

/**
 * The long class buffs a player is taken to have all fight because someone in the kill brings them: the log can't be
 * trusted to show them (see LONG_BUFFS), so they count as up whenever a mage, priest or druid is there. Blessings: as
 * many as there are paladins, in `blessingOrder`. `icons`: the kill's players' class icons, the player's own included
 * (a mage buffs themselves too).
 */
export function assumedClassBuffs(icons: string[], playerIcon: string, physical: boolean): AuraUptime[] {
  const has = (cls: string) => icons.some((i) => i === cls || i.startsWith(`${cls}-`));
  const names = [
    ...Object.entries(BROUGHT_BY).filter(([, b]) => has(b.by)).map(([name]) => name),
    ...blessingsFor(icons, playerIcon, physical),
  ];
  return names.map((name) => {
    const id = BROUGHT_BY[name]?.id ?? BLESSING_IDS[name];
    return { id, name, uptimePct: 100, uses: 0, assumed: true };
  });
}

/**
 * The buffs with the assumed class buffs: per assumed buff, up all fight (the log's own rank if it shows one).
 * A blessing beyond the paladins' count stays as the log shows it.
 */
export function withAssumedBuffs(buffs: AuraUptime[], assumed: AuraUptime[]): AuraUptime[] {
  const groups = new Set(assumed.map((a) => groupOf(a.id)));
  const seen = (a: AuraUptime) => buffs.filter((b) => groupOf(b.id) === groupOf(a.id)).sort((x, y) => y.uptimePct - x.uptimePct)[0];
  return [
    ...buffs.filter((b) => !groups.has(groupOf(b.id))),
    ...assumed.map((a) => {
      const logged = seen(a);
      return logged ? { ...logged, uptimePct: 100, assumed: true } : a;
    }),
  ];
}
