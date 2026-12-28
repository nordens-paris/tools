// Everything a healer analysis needs from one fight, raid-wide, so a single fetch covers every
// healer in the raid. About 7 requests, more on long fights (each request returns up to 10,000
// events, and the rest is fetched page by page). Report data is cached forever, so a second healer
// from the same raid costs nothing.
import type { WclReader } from '../../wcl/reader.ts';
import { BadRequest } from '../../errors.ts';
import { isPlayer, type WclActor, type WclCombatantInfo, type WclEvent, type WclFight, type WclFightsResponse } from '../../wcl/types.ts';
import { ANETHERON } from '../../../shared/healerScore.ts';
import { spellName } from '../../data/spellNames.ts';
import { isPullInfo, normalizeCombatantInfo } from '../../wcl/forever.ts';


/** A table row split by actor (healing done, damage taken). Icons carry the spec. */
export interface ActorTableEntry {
  id: number;
  name: string;
  icon: string;
  type: string;
  total: number;
  overheal?: number;
}

export interface HealerFightData {
  report: string;
  fight: WclFight;
  players: WclActor[];
  /** Pets and totems, with the player whose they are: their healing is that player's, as on Warcraft Logs. */
  pets?: { id: number; owner: number }[];
  healing: WclEvent[];
  damage: WclEvent[];
  casts: WclEvent[];
  buffs: WclEvent[];
  deaths: WclEvent[];
  /** Mana gains (potions, Mana Tide, Shadowfiend...). */
  resources: WclEvent[];
  combatants: (WclCombatantInfo & { sourceID: number })[];
  /** Healing done per player: spec icons and totals. */
  healingDone: ActorTableEntry[];
  /** The boss's melee taken per player: finds the tanks. */
  meleeTaken: ActorTableEntry[];
  /** The fight's debuffs from HEALER_DEBUFFS. */
  debuffs?: Partial<Record<HealerDebuff, WclEvent[]>>;
}

const CAST_TYPES = ['cast', 'begincast'];
const BUFF_TYPES = ['applybuff', 'applybuffstack', 'refreshbuff', 'removebuff', 'removebuffstack'];
/**
 * Debuffs that decide what a healer can do, fetched on their boss only (one request each): a ghost
 * of Teron's Shadow of Death can't heal, and Carrion Swarm cuts healing done by 75%. The boss is found by its TBC
 * encounter id or its name, and the debuff by its name: WoW Forever's Hyjal has its own encounter and spell ids,
 * unknown until the raid opens.
 */
const HEALER_DEBUFFS = {
  shadowOfDeath: { bosses: new Set([604, 50604]), boss: 'Teron Gorefiend', name: 'Shadow of Death' },
  carrionSwarm: { bosses: ANETHERON, boss: 'Anetheron', name: 'Carrion Swarm' },
};
export type HealerDebuff = keyof typeof HEALER_DEBUFFS;

/** The event fields the healer and tank metrics read; the rest is dropped before caching. */
export const FIELDS = [
  'timestamp',
  'type',
  'sourceID',
  'targetID',
  'sourceIsFriendly',
  'ability',
  'amount',
  'overheal',
  'absorbed',
  'tick',
  'hitPoints',
  'maxHitPoints',
  'resourceActor',
  'classResources',
  'stack',
  'resourceChange',
  'resourceChangeType',
  'waste',
  // How each hit landed, for the tank metrics: hit type (dodge, parry, block, crushing...),
  // what it would have done, and what armor, block and absorbs took off.
  'hitType',
  'unmitigatedAmount',
  'mitigated',
  'blocked',
  // The actor's armor at the time (combatant info has it only at the pull, before a bear shifts).
  'armor',
  // The actor's attack power at the time (Forever's Sunder Armor threat adds 5% of it).
  'attackPower',
] as const;

/**
 * Back to the game's own names the analyses match on (WoWSims Forever's spell names): non-English logs are
 * fetched with translate=true, which gives modern names. Copies: the client's answers may be shared with other
 * requests (the browser keeps them in memory), so they're never changed.
 */
export function gameNames<E extends WclEvent>(fights: WclFightsResponse, events: E[]): E[] {
  if (fights.lang === 'en') return events;
  return events.map((e) => (e.ability ? { ...e, ability: { ...e.ability, name: spellName(e.ability.guid, e.ability.name) } } : e));
}

/** gameNames for an aura table. */
export function gameNamedAuras<T extends { auras: { guid: number; name: string }[] } | undefined>(fights: WclFightsResponse, table: T): T {
  if (fights.lang === 'en' || !table) return table;
  return { ...table, auras: table.auras.map((a) => ({ ...a, name: spellName(a.guid, a.name) })) };
}

/** The report's pets and totems, with their owners. */
export const petsOf = (fl: WclFightsResponse): NonNullable<HealerFightData['pets']> => (fl.friendlyPets ?? []).map((p) => ({ id: p.id, owner: p.petOwner }));

/** Raid-wide healer data for one fight. */
export async function fetchHealerFight(client: WclReader, report: string, fightId: number, fights?: WclFightsResponse): Promise<HealerFightData> {
  const fl = fights ?? (await client.fights(report));
  const fight = fl.fights.find((f) => f.id === fightId);
  if (!fight) throw new BadRequest(`Fight ${fightId} not found in report ${report}`);
  const players = fl.friendlies.filter((a) => isPlayer(a) && a.fights.some((f) => f.id === fightId));
  const [s, e] = [fight.start_time, fight.end_time];
  const range = { start: s, end: e };
  // Casts, buffs, mana and combatant info in one request. It also has what those views leave out:
  // pets' casts, players' melee swings and enemies' buffs. Deaths stay apart: only that view tells
  // Feign Death from a real one.
  const [healingFetched, damageFetched, logFetched, deathsFetched, healingDone, meleeTaken, debuffs] = await Promise.all([
    client.events('healing', report, s, e, {}, FIELDS),
    client.events('damage-taken', report, s, e, {}, FIELDS),
    client.events('summary', report, s, e, { filter: `type in (${[...CAST_TYPES, ...BUFF_TYPES, 'resourcechange', 'combatantinfo'].map((t) => `"${t}"`).join(', ')})` }, [...FIELDS, 'targetIsFriendly']),
    client.events('deaths', report, s, e, {}, FIELDS),
    client.table<{ entries: ActorTableEntry[] }>('healing', report, range),
    client.table<{ entries: ActorTableEntry[] }>('damage-taken', report, { ...range, abilityid: 1 }),
    Promise.all(
      Object.entries(HEALER_DEBUFFS)
        .filter(([, d]) => d.bosses.has(fight.boss) || fight.name === d.boss)
        .map(async ([key, d]) => [key, await client.events('debuffs', report, s, e, { filter: `ability.name = "${d.name}"` }, FIELDS)] as const),
    ),
  ]);
  const [healing, damage, log, deaths] = [healingFetched, damageFetched, logFetched, deathsFetched].map((list) => gameNames(fl, list));
  const ids = new Set(players.map((p) => p.id));
  return {
    report,
    fight,
    players,
    pets: petsOf(fl),
    healing,
    damage,
    casts: log.filter((x) => CAST_TYPES.includes(x.type) && ids.has(x.sourceID!) && x.ability?.guid !== 1),
    buffs: log.filter((x) => BUFF_TYPES.includes(x.type) && x.targetIsFriendly !== false),
    deaths,
    resources: log.filter((x) => x.type === 'resourcechange'),
    combatants: (log.filter((x) => isPullInfo(x, s)) as unknown as HealerFightData['combatants']).map(normalizeCombatantInfo),
    healingDone: healingDone.entries,
    meleeTaken: meleeTaken.entries,
    debuffs: Object.fromEntries(debuffs),
  };
}
