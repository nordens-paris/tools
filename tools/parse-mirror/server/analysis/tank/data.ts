// What a tank analysis needs from one fight: the raid-wide data the healer analysis also uses
// (who the boss swung at, every hit's outcome, casts, deaths, combatant info; ~10 requests, shared
// through the cache), plus three requests for the tank: their damage done (threat), their buffs
// with up/down times (active mitigation) and the debuffs they kept on the boss.
import { BadRequest } from '../../errors.ts';
import { spellName } from '../../data/spellNames.ts';
import { TANK_ICONS, tankSpecs } from '../../specs/tanks.ts';
import type { WclReader } from '../../wcl/reader.ts';
import { isPlayer, type WclActor, type WclCombatantInfo, type WclEvent, type WclFight, type WclFightsResponse, type WclTableAuras } from '../../wcl/types.ts';
import { type ActorTableEntry, FIELDS, fetchHealerFight, type HealerFightData, gameNamedAuras, gameNames } from '../healer/data.ts';
import { isBossEnemy, isBossSource, isPullInfo, normalizeCombatantInfo } from '../../wcl/forever.ts';
import { STANCE_SPELL, STANCES, stanceName, startingStance } from '../stance.ts';
import { SUNDER_FIELDS, SUNDER_FILTER } from './sunders.ts';

export interface TankFightData {
  raid: HealerFightData;
  tank: WclActor;
  /** Enemies in the fight; bosses first. */
  enemies: (WclActor & { boss: boolean })[];
  /** The tank's damage done, for threat. */
  done: WclEvent[];
  /** The tank's buffs with bands (when each was up). */
  buffs: WclTableAuras;
  /** Debuffs on the boss (not its adds) from everyone, with bands: one warrior's Thunder Clap slows it for every tank. */
  bossDebuffs: WclTableAuras;
  /** The tank's own debuffs on the boss, for those each player stacks separately (OWN_DEBUFFS); druids only. */
  ownDebuffs?: WclTableAuras;
  /** Warriors: everyone's Sunder Armor events (sunders.ts). Peers' come with their fight, the analyzed player's are fetched by analyzeTank. */
  sunderEvents?: WclEvent[];
  /**
   * A peer's fight, fetched without the raid-wide events: their share of the boss's melee comes
   * from the melee-taken table instead, and who else the boss hit isn't known.
   */
  lite?: { swingShare: number };
}

/** Debuffs that are each player's own: two druids' Lacerates stack separately, so only the tank's count. */
export const OWN_DEBUFFS = ['Lacerate'];

/** The fight's enemies, bosses first. */
const enemiesOf = (fl: WclFightsResponse, fight: WclFight): TankFightData['enemies'] =>
  (fl.enemies ?? [])
    .filter((a) => a.fights.some((f) => f.id === fight.id))
    .map((a) => ({ ...a, boss: isBossEnemy(a, fight.boss) }))
    .sort((a, b) => Number(b.boss) - Number(a.boss));

/** Debuffs on the boss alone when it has adds (a debuff on an add isn't on the boss); with `name`, only that player's. */
function debuffsOnBoss(client: WclReader, report: string, s: number, e: number, enemies: TankFightData['enemies'], name?: string) {
  const npcs = enemies.filter((a) => a.boss).flatMap((a) => (a.guid ? [a.guid] : []));
  return npcs.length && enemies.some((a) => !a.boss) ? client.debuffsOn(report, s, e, npcs, name) : client.bossDebuffs(report, s, e, name);
}

export async function fetchTankFight(client: WclReader, report: string, fightId: number, source: number, fights?: WclFightsResponse): Promise<TankFightData> {
  const fl = fights ?? (await client.fights(report));
  const fight = fl.fights.find((f) => f.id === fightId);
  if (!fight) throw new BadRequest(`Fight ${fightId} not found in report ${report}`);
  const tank = fl.friendlies.find((a) => a.id === source);
  if (!tank) throw new BadRequest(`Player ${source} not found in report ${report}`);
  const [s, e] = [fight.start_time, fight.end_time];
  const enemies = enemiesOf(fl, fight);
  const [raid, doneFetched, table, bossDebuffsFetched, ownDebuffsFetched] = await Promise.all([
    fetchHealerFight(client, report, fightId, fl),
    client.events('damage-done', report, s, e, { sourceid: source }, FIELDS),
    client.buffs(report, s, e, source),
    debuffsOnBoss(client, report, s, e, enemies),
    tank.type === 'Druid' ? debuffsOnBoss(client, report, s, e, enemies, tank.name) : undefined,
  ]);
  const ownCasts = (raid.casts as WclEvent[]).filter((x) => x.sourceID === source);
  const buffs = gameNamedAuras(fl, await withHeldAuras(client, report, s, e, tank, table, raid.combatants.find((c) => c.sourceID === source), ownCasts));
  const done = gameNames(fl, doneFetched);
  const bossDebuffs = gameNamedAuras(fl, bossDebuffsFetched);
  const ownDebuffs = gameNamedAuras(fl, ownDebuffsFetched);
  return { raid, tank, enemies, done, buffs, bossDebuffs, ownDebuffs };
}

/**
 * A peer tank's fight, about 7 requests: only their own damage taken, damage done, casts, heals, buffs
 * and debuffs, plus deaths and combatant info (no raid-wide healing or buffs).
 */
export async function fetchTankFightLite(client: WclReader, report: string, fightId: number, name: string): Promise<TankFightData> {
  const fl = await client.fights(report);
  const fight = fl.fights.find((f) => f.id === fightId);
  if (!fight) throw new BadRequest(`Fight ${fightId} not found in report ${report}`);
  const tank = fl.friendlies.find((a) => a.name === name && a.fights.some((f) => f.id === fightId));
  if (!tank) throw new BadRequest(`${name} not found in report ${report}`);
  const [s, e] = [fight.start_time, fight.end_time];
  const range = { start: s, end: e };
  const enemies = enemiesOf(fl, fight);
  const quoted = tank.name.replace(/"/g, '\\"');
  const warrior = tank.type === 'Warrior';
  const [takenFetched, doneFetched, logFetched, deathsFetched, table, bossDebuffsFetched, ownDebuffsFetched, melee] = await Promise.all([
    client.events('damage-taken', report, s, e, { sourceid: tank.id }, FIELDS),
    client.events('damage-done', report, s, e, { sourceid: tank.id }, FIELDS),
    // Casts, heals, rage and mana gains (threat) and combatant info in one request; by name, as source.id
    // doesn't work in a filter.
    client.events('summary', report, s, e, { filter: `type="combatantinfo" or (source.name="${quoted}" and type in ("cast", "begincast", "heal")) or (target.name="${quoted}" and type="resourcechange")${warrior ? ` or ${SUNDER_FILTER}` : ''}` }, warrior ? SUNDER_FIELDS : FIELDS),
    client.events('deaths', report, s, e, {}, FIELDS),
    client.buffs(report, s, e, tank.id),
    debuffsOnBoss(client, report, s, e, enemies),
    tank.type === 'Druid' ? debuffsOnBoss(client, report, s, e, enemies, tank.name) : undefined,
    client.table<{ entries: (ActorTableEntry & { sources?: { name: string; total: number; type: string }[] })[] }>('damage-taken', report, { ...range, abilityid: 1 }),
  ]);
  const [taken, done, log, deaths] = [takenFetched, doneFetched, logFetched, deathsFetched].map((list) => gameNames(fl, list));
  const combatants = (log.filter((x) => isPullInfo(x, s)) as unknown as HealerFightData['combatants']).map(normalizeCombatantInfo);
  const casts = log.filter((x) => (x.type === 'cast' || x.type === 'begincast') && x.sourceID === tank.id && x.ability?.guid !== 1);
  const buffs = gameNamedAuras(fl, await withHeldAuras(client, report, s, e, tank, table, combatants.find((c) => c.sourceID === tank.id), casts));
  const bossDebuffs = gameNamedAuras(fl, bossDebuffsFetched);
  const ownDebuffs = gameNamedAuras(fl, ownDebuffsFetched);
  const players = fl.friendlies.filter((a) => isPlayer(a) && a.fights.some((f) => f.id === fightId));
  const raid: HealerFightData = {
    report,
    fight,
    players,
    // Only their own heals, for healing threat.
    healing: log.filter((x) => x.type === 'heal' && x.sourceID === tank.id),
    damage: taken,
    casts,
    buffs: [],
    deaths,
    resources: log.filter((x) => x.type === 'resourcechange' && x.targetID === tank.id),
    combatants,
    healingDone: [],
    meleeTaken: melee.entries,
  };
  return { raid, tank, enemies, done, buffs, bossDebuffs, ownDebuffs, ...(warrior ? { sunderEvents: log } : {}), lite: { swingShare: bossMeleeShare(melee.entries, tank.id, fight.boss) } };
}

/** Stances and forms a tank holds the whole fight (and the DPS ones a warrior or druid swaps to). */
export const HELD_AURAS = [...new Set([...tankSpecs.flatMap((s) => [...s.tankAura.name, ...(s.rivalAura ? [s.rivalAura] : [])]), 'Battle Stance', 'Berserker Stance'])];

/**
 * When each held aura (HELD_AURAS) that combatant info shows at the pull was up: from the pull until its removebuff in
 * `events` (the player's buff events in the pull), again from each applybuff. Its guid and name are the aura's. One
 * that was `down` at the pull starts at its first applybuff. The pull's own first event overrules `down`: a removebuff
 * means it was up, an applybuff that it wasn't (the report before the pull can miss a reshift after a wipe).
 */
export function heldAuraBands(held: { ability: number; name: string; down?: boolean }[], events: WclEvent[], start: number, end: number): WclTableAuras['auras'] {
  return held.map(({ ability, name, down }) => {
    const bands: { startTime: number; endTime: number }[] = [];
    const mine = events.filter((x) => (x.ability?.guid === ability || x.ability?.name === name) && (x.type === 'applybuff' || x.type === 'removebuff')).sort((a, b) => a.timestamp - b.timestamp);
    const upAtStart = mine.length ? mine[0].type === 'removebuff' : !down;
    let from: number | undefined = upAtStart ? start : undefined;
    for (const e of mine) {
      if (e.type === 'removebuff' && from !== undefined) {
        bands.push({ startTime: from, endTime: e.timestamp });
        from = undefined;
      } else if (e.type === 'applybuff' && from === undefined) from = e.timestamp;
    }
    if (from !== undefined) bands.push({ startTime: from, endTime: end });
    return { guid: ability, name, totalUptime: bands.reduce((s, b) => s + b.endTime - b.startTime, 0), totalUses: bands.length, bands };
  });
}

/**
 * Whether a buff taken before the pull (`kept`: a paladin's Righteous Fury) was up at `start`, from the player's events
 * for it earlier in the report: the last one decides (a removebuff, or an apply or refresh longer than its duration
 * ago). With none, it was taken before the log began: a buff with a duration is up if the pull is within it of the
 * log's start, one without is up. A druid's form doesn't come from here (withHeldAuras).
 */
export function keptAuraUp(before: WclEvent[], start: number, durationMs: number | undefined, deathTimes: number[] = []) {
  // A removebuff at the player's death (within a second) of a buff that survives death isn't a drop.
  before = before.filter((e) => !(e.type === 'removebuff' && deathTimes.some((t) => Math.abs(e.timestamp - t) <= 1000)));
  const last = before.filter((e) => e.timestamp < start).sort((a, b) => a.timestamp - b.timestamp).at(-1);
  if (!last) return durationMs !== undefined ? start < durationMs : true;
  return last.type !== 'removebuff' && (durationMs === undefined || start - last.timestamp < durationMs);
}

/**
 * The tank's buff table with their held stance or form put back. In a WoW Forever pull Warcraft Logs leaves an aura
 * held from before the pull out of the buff table (a warrior's Defensive Stance). Combatant info often has it at the
 * pull; for a warrior without it, the stance comes from what they cast before their first swap (startingStance). A
 * paladin's Righteous Fury and a druid's Dire Bear Form are in neither: Righteous Fury's state at the pull comes from
 * the report before it (keptAuraUp), the form's from casting what only that form allows. Their bands come from there
 * and the swaps in the pull (heldAuraBands), where the pull's first event overrules both. One or two more requests.
 */
export async function withHeldAuras(client: WclReader, report: string, start: number, end: number, tank: WclActor, table: WclTableAuras, info: WclCombatantInfo | undefined, casts: WclEvent[]): Promise<WclTableAuras> {
  const held: { ability: number; name: string; down?: boolean }[] = (info?.auras ?? []).map((a) => ({ ability: a.ability, name: spellName(a.ability, a.name ?? '') })).filter((a) => HELD_AURAS.includes(a.name));
  const warrior = tank.type === 'Warrior' || tank.icon.startsWith('Warrior');
  const stanceKnown = held.some((a) => STANCES.some((s) => stanceName(s) === a.name));
  const kept = tankSpecs.find((s) => s.tankAura.kept && (tank.type === s.className || tank.icon.startsWith(s.className)));
  const keptAura = kept && !held.some((a) => kept.tankAura.name.includes(a.name)) ? kept.tankAura : undefined;
  if (!held.length && !warrior && !keptAura) return table;
  const events = await client.events('buffs', report, start, end, { sourceid: tank.id }, ['timestamp', 'type', 'ability']);
  if (warrior && !stanceKnown) {
    const stance = startingStance(casts, events);
    if (stance) held.push({ ability: STANCE_SPELL[stance], name: stanceName(stance) });
  }
  if (keptAura?.kept) {
    const { spell, durationMs, castIn } = keptAura.kept;
    // A form is proven by what they cast in it. The report before the pull can't tell: Warcraft Logs misses some of a
    // form's applybuffs (two removebuffs in a row), so the last event there can say down for a bear who never left it.
    if (castIn) held.push({ ability: spell, name: keptAura.name[0], down: !casts.some((c) => castIn.includes(c.ability?.name ?? '')) });
    else {
      const before = start > 0 ? await client.events('buffs', report, 0, start, { sourceid: tank.id, abilityid: spell }, ['timestamp', 'type', 'ability']) : [];
      // Their deaths only when a removebuff would decide it.
      const deaths =
        keptAura.kept.survivesDeath && before.some((e) => e.type === 'removebuff')
          ? (await client.events('deaths', report, 0, start, { sourceid: tank.id }, ['timestamp', 'type', 'targetID'])).filter((e) => e.targetID === tank.id).map((e) => e.timestamp)
          : [];
      held.push({ ability: spell, name: keptAura.name[0], down: !keptAuraUp(before, start, durationMs, deaths) });
    }
  }
  if (!held.length) return table;
  const bands = heldAuraBands(held, events, start, end).filter((b) => b.bands?.length);
  return { ...table, auras: [...table.auras.filter((a) => !bands.some((b) => b.name === a.name)), ...bands] };
}

type MeleeSource = { name?: string; total: number; type: string };

/** A player's share of the boss's melee damage on players, from the melee-taken table (encounterId: its NPC bosses too). */
export function bossMeleeShare(entries: (ActorTableEntry & { sources?: MeleeSource[] })[], id: number, encounterId?: number) {
  const fromBoss = (e: (typeof entries)[number]) => (e.sources ?? []).filter((s) => isBossSource(s, encounterId)).reduce((sum, s) => sum + s.total, 0);
  const total = entries.reduce((sum, e) => sum + fromBoss(e), 0);
  const mine = entries.find((e) => e.id === id);
  return total && mine ? fromBoss(mine) / total : 0;
}

/**
 * A player's share of the boss's melee swings on players (hits and misses), from the melee-taken table. The table
 * counts each player's swings from every enemy, so the count is weighted by the boss's share of their melee damage.
 */
export function bossMeleeSwingShare(entries: (ActorTableEntry & { uses?: number; sources?: MeleeSource[] })[], id: number, encounterId?: number) {
  const swings = (e: (typeof entries)[number]) => {
    const all = (e.sources ?? []).reduce((sum, s) => sum + s.total, 0);
    const boss = (e.sources ?? []).filter((s) => isBossSource(s, encounterId)).reduce((sum, s) => sum + s.total, 0);
    return all ? ((e.uses ?? 0) * boss) / all : 0;
  };
  const total = entries.reduce((sum, e) => sum + swings(e), 0);
  const mine = entries.find((e) => e.id === id);
  return total && mine ? swings(mine) / total : 0;
}

/**
 * A DPS player who took this share of the bosses' melee tanked (two dungeon tanks split a boss about
 * 30/70; a DPS who pulled aggro for a moment took 13%).
 */
export const TANKED_SHARE = 0.3;

/** Every player's share of the bosses' melee damage on a fight (bossMeleeShare), from one cached table. */
export async function bossMeleeShares(client: WclReader, report: string, fight: { start_time: number; end_time: number; boss?: number }) {
  const melee = await client.table<{ entries: ActorTableEntry[] }>('damage-taken', report, { start: fight.start_time, end: fight.end_time, abilityid: 1 });
  return (id: number) => bossMeleeShare(melee.entries, id, fight.boss);
}

/** The forms a druid tanks in. */
export const BEAR_FORMS = ['Dire Bear Form', 'Bear Form'];
/** Warcraft Logs' icon for a druid who tanked as a bear, as for a cat. */
export const FERAL_ICON = 'Druid-Feral';

/**
 * Whether a druid fought as a bear (though the icon says "Druid-Feral"): longer in bear form than in Cat Form. Not
 * a share of the fight, since a bear that died early was in bear form for only part of it.
 */
export async function inBearForm(client: WclReader, report: string, fightId: number, source: number, fights?: WclFightsResponse) {
  const fl = fights ?? (await client.fights(report));
  const fight = fl.fights.find((f) => f.id === fightId);
  const druid = fl.friendlies.find((a) => a.id === source);
  if (!fight || !druid) return false;
  const [s, e] = [fight.start_time, fight.end_time];
  // A form from before the pull isn't in the buff table: put back as for the tank analysis.
  const [table, casts] = await Promise.all([client.buffs(report, s, e, source), client.events('casts', report, s, e, { sourceid: source }, ['timestamp', 'type', 'ability'])]);
  const { auras } = await withHeldAuras(client, report, s, e, druid, table, undefined, casts);
  const uptime = (names: string[]) => auras.filter((a) => names.includes(a.name)).reduce((s, a) => s + a.totalUptime, 0);
  const bear = uptime(BEAR_FORMS);
  return bear > 0 && bear > uptime(['Cat Form']);
}

/**
 * Whether a player tanked a fight: a tank-spec icon in the melee-taken table (it carries the spec
 * more often than the fight list), or a warrior, druid or paladin who took a fifth of the melee.
 * A bear tanking adds often gets the cat's icon there ("Druid-Feral": Bigbad Justen on Bandalar and
 * Old Gloomlurker, 51% and 32% of the melee): a fifth of the melee and more time in bear form than
 * in Cat Form. One request, shared with the healer and tank fetches (and two for such a druid).
 */
export async function isTanking(client: WclReader, report: string, fightId: number, source: number, fights?: WclFightsResponse) {
  const fl = fights ?? (await client.fights(report));
  const fight = fl.fights.find((f) => f.id === fightId);
  if (!fight) return false;
  const melee = await client.table<{ entries: ActorTableEntry[] }>('damage-taken', report, { start: fight.start_time, end: fight.end_time, abilityid: 1 });
  const me = melee.entries.find((e) => e.id === source);
  if (!me) return false;
  if (TANK_ICONS.has(me.icon)) return true;
  const total = melee.entries.reduce((s, e) => s + e.total, 0) || 1;
  if (me.total <= 0.2 * total) return false;
  if (me.icon === FERAL_ICON) return inBearForm(client, report, fightId, source, fl);
  return ['Warrior', 'Druid', 'Paladin'].includes(me.icon);
}
