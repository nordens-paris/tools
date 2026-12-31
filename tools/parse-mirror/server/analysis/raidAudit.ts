// The officer checks on the whole-raid page: gear problems, raid buffs, raid debuffs on the boss and potions.
// Built from one request over the whole log (longBuffs.ts raidLogEvents: combatant info, potions, deaths and buffs),
// plus the boss debuff table of each kill.
import type { GearIssue, GuildFight, GuildSummary, PotionUse, RaidBoss, RaidUptimeRow } from '../../shared/types.ts';
import type { Flask } from './flasks.ts';
import { FLASK_BUFF_IDS, OTHER_CASTS, POTIONS as POTION_INFO, PotionClass, RUNES, consumableBySpell, detectConsumes } from '../data/consumes.ts';
import { ENCHANT_SLOTS, enchantable, itemInfo, spellName } from '../data/db.ts';
import { closestTalentPreset } from '../sim/request.ts';
import { specForIcon, specNameFor } from '../specs/index.ts';
import type { WclClient } from '../wcl/client.ts';
import type { WclActor, WclAura, WclCombatantInfo, WclEvent, WclFight, WclFightsResponse, WclTableAuras, WclTableEntries } from '../wcl/types.ts';
import { auraBands } from './auraEvents.ts';
import { BUFF_SLOTS, DEBUFF_SLOTS, coveredLength, tableUptime } from './auraSlots.ts';
import { WCL_SLOTS, hitChance } from './collect.ts';
import { isPullInfo, normalizeCombatantInfo } from '../wcl/forever.ts';
import { LONG_BUFFS, assumedClassBuffs, blessingToSpare, buffEventsIn, longBuffPct, longBuffUptimes, raidLogEvents } from './longBuffs.ts';
import { missingElixirs, wrongFlask } from './elixirs.ts';
import { assumedEventBuffs, bringsBuff } from './eventBuffs.ts';
import { battleShoutOn } from './battleShout.ts';
import type { AuraUptime } from '../../shared/types.ts';

type Info = WclCombatantInfo & { sourceID: number };

// Specs that don't parse on DPS.
export const NOT_DPS = new Set([
  'Priest-Holy',
  'Priest-Discipline',
  'Paladin-Holy',
  'Paladin-Protection',
  'Druid-Restoration',
  'Druid-Guardian',
  'Shaman-Restoration',
  'Warrior-Protection',
]);

// Weapon oils are only checked for casters and healers: a melee weapon's Windfury Totem enchant
// comes and goes, so a missing stone at the pull can't be told apart from a totem in between pulses.
const OIL_USERS = /^(Mage|Warlock|Priest|Paladin-Holy|Shaman-Restoration|Druid-(Balance|Restoration))/;

type Consumes = NonNullable<GuildFight['consumes']>;
// Consume categories shown per kill, grouped the way the raid pages show them.
const USED_CATEGORY: Partial<Record<string, Consumes['used'][number]['category']>> = {
  Flask: 'Flask',
  Elixir: 'Elixir',
  Food: 'Food',
  'Weapon (MH)': 'Weapon',
  'Weapon (OH)': 'Weapon',
  'Poison (MH)': 'Weapon',
  'Poison (OH)': 'Weapon',
  Scroll: 'Scroll',
};
// Weapon enchants we don't know by ID are a shaman's own imbue or a rogue's poison.
function weaponLabel(name: string, icon: string | undefined, playerIcon: string) {
  if (!name.startsWith('Unknown (enchant')) return { name, icon };
  if (playerIcon.startsWith('Shaman')) return { name: 'Shaman weapon imbue', icon: 'spell_nature_cyclone' };
  if (playerIcon.startsWith('Rogue')) return { name: 'Poison', icon: 'ability_poisons' };
  return { name, icon: 'inv_misc_questionmark' };
}

/** A bare class icon ("Priest") with the tree its talents give, for the role checks. */
export function iconByTalents(icon: string, info?: Info) {
  if (icon.includes('-') || !info?.talents?.length) return icon;
  const t = info.talents;
  const tree = specNameFor(icon, [t[0]?.id ?? 0, t[1]?.id ?? 0, t[2]?.id ?? 0]);
  return tree ? `${icon}-${tree}` : icon;
}

/**
 * Flask, elixirs, food, weapon oil and scrolls at the pull. `playerIcon` has the spec played on the kill, if known.
 * Undefined when the player was out of range. `flask` is the pull's flask from flasksAtPulls, for when the combatant
 * info lists none: it doesn't list WoW Forever's new flasks.
 */
export function consumesAt(info: Info | undefined, playerIcon: string, flask?: Flask): Consumes | undefined {
  if (!info) return undefined;
  const auras: { id: number; name: string; icon?: string }[] = (info.auras ?? []).map((a) => ({ id: a.ability, name: spellName(a.ability, a.name ?? ''), icon: a.icon?.replace(/\.jpg$/, '') }));
  if (flask?.id && !auras.some((a) => FLASK_BUFF_IDS.includes(a.id))) auras.push(flask);
  const found = detectConsumes({
    buffs: auras,
    casts: [],
    mhTempEnchant: info.gear?.[15]?.temporaryEnchant,
    ohTempEnchant: info.gear?.[16]?.temporaryEnchant,
  }).list;
  // A new flask seen only in the Stamina: the log doesn't say which one.
  if (flask && !flask.id && !found.some((c) => c.category === 'Flask')) found.push({ category: 'Flask', name: flask.name, icon: flask.icon, simulated: false });
  // A guessed flask keeps "(guessed)" in its name (see likelyNaturalFlask).
  if (flask?.how === 'guess') for (const c of found) if (c.category === 'Flask') c.name = flask.name;
  const has = (...categories: string[]) => found.some((c) => categories.includes(c.category));
  const wrong = wrongFlask(playerIcon, found.find((c) => c.category === 'Flask')?.simId);
  return {
    flask: has('Flask'),
    ...(wrong ? { wrongFlask: wrong } : {}),
    noElixirs: missingElixirs(playerIcon, found.flatMap((c) => (c.category === 'Elixir' && c.simId ? [c.simId] : []))),
    food: has('Food'),
    weapon: OIL_USERS.test(playerIcon) ? has('Weapon (MH)') : undefined,
    used: found.flatMap((c) => {
      const category = USED_CATEGORY[c.category];
      return category ? [{ category, ...weaponLabel(c.name, c.icon, playerIcon) }] : [];
    }),
  };
}

// Potions, by cast spell ID.
const POTIONS = Object.keys(POTION_INFO).map(Number);

/** The whole log's events for the raid pages, both the same request, so they share it through the cache. */
export const fetchRaidLog = (client: Pick<WclClient, 'events'>, report: string, fights: WclFightsResponse) =>
  raidLogEvents(client, report, fights, [...POTIONS, ...RUNES, ...OTHER_CASTS]);

/** One kill's part of the raid log: everyone's combatant info at the pull, and the deaths, potions and runes. */
export function killEvents(log: WclEvent[], f: WclFight) {
  const infos = (log.filter((e) => isPullInfo(e, f.start_time)) as unknown as Info[]).map(normalizeCombatantInfo);
  // Pre-pull potions are drunk a second or two before the pull.
  const events = log.filter((e) => (e.type === 'cast' || e.type === 'death') && e.timestamp >= f.start_time - 5000 && e.timestamp <= f.end_time);
  return { infos, events };
}

/** A player's combatant info on the latest kill that has it. */
export function latestPull(log: WclEvent[], kills: WclFight[], source: number): Info | undefined {
  const own = log.filter((e) => e.type === 'combatantinfo' && e.sourceID === source);
  for (const f of [...kills].reverse()) {
    const info = killEvents(own, f).infos[0];
    if (info) return info;
  }
  return undefined;
}

/** When the player died on the kill (their first death, not a hunter's Feign Death), as `{ diedAtSec }`, or nothing. */
export function diedAt(events: WclEvent[], f: WclFight, source: number) {
  const death = events.find((e) => e.type === 'death' && !e.feign && e.targetID === source && e.timestamp >= f.start_time && e.timestamp <= f.end_time);
  return death ? { diedAtSec: Math.round((death.timestamp - f.start_time) / 1000) } : {};
}

/**
 * Each player's first death on the kill, in order. The log has a hunter's Feign Death as a death too, marked `feign`;
 * those are left out, and so are pets and adds.
 */
export function raidDeaths(events: WclEvent[], f: WclFight, players: WclActor[]): GuildSummary['bosses'][number]['deaths'] {
  const first = new Map<number, number>();
  for (const e of events) {
    if (e.type !== 'death' || e.feign || e.targetID === undefined || e.timestamp < f.start_time || e.timestamp > f.end_time) continue;
    if (players.some((p) => p.id === e.targetID)) first.set(e.targetID, Math.min(first.get(e.targetID) ?? Infinity, e.timestamp));
  }
  return [...first].map(([source, at]) => ({ source, atSec: (at - f.start_time) / 1000 })).sort((a, b) => a.atSec - b.atSec);
}

/**
 * Potions and runes each player used on the kill. A potion drunk before the pull has no cast here (Warcraft Logs
 * returns no events between fights), but its buff is in the player's combatant info at the pull, so `info` adds it
 * as pre-pull, unless the log has its cast in the first seconds (the same drink).
 */
export function potionsUsed(events: WclEvent[], source: number, info?: Info, pullStart?: number): PotionUse[] {
  const casts = events.filter((e) => e.type === 'cast' && e.sourceID === source && e.ability && (POTIONS.includes(e.ability.guid) || RUNES.includes(e.ability.guid)));
  const prepull = (info?.auras ?? [])
    .filter((a) => POTION_INFO[a.ability] && !casts.some((e) => e.ability!.guid === a.ability && e.timestamp <= (pullStart ?? 0) + 3000))
    .map((a) => potionUse(a.ability, `${potionName(a.ability, a.name ?? '')} (pre-pull)`, a.icon));
  return [...prepull, ...casts.map((e) => potionUse(e.ability!.guid, potionName(e.ability!.guid, e.ability!.name), e.ability!.abilityIcon))];
}
/** What else a player used on the kill: Thistle Tea, healthstones, mana gems, tubers and explosives. */
export const othersUsed = (events: WclEvent[], source: number): GuildFight['others'] =>
  events.flatMap((e) => {
    const item = e.type === 'cast' && e.sourceID === source && e.ability && OTHER_CASTS.includes(e.ability.guid) ? consumableBySpell(e.ability.guid) : undefined;
    return item ? [{ name: item.name, icon: item.i, item: item.id }] : [];
  });
// With the item's own icon: the log has the same one for both runes, and an ability's or "temp" for some potions.
function potionUse(id: number, name: string, logIcon?: string): PotionUse {
  const item = consumableBySpell(id);
  const classes = item?.pc ?? [];
  return {
    name,
    icon: item?.i ?? logIcon?.replace(/\.jpg$/, ''),
    item: item?.id,
    // A Mighty Rage Potion is both a resource and an offensive potion: it's drunk for the damage.
    kind: RUNES.includes(id) ? 'rune' : classes.includes(PotionClass.Offensive) ? 'power' : classes.includes(PotionClass.Resource) ? 'mana' : 'defence',
  };
}
// Potion casts are named after their effect ("Haste", "Restore Mana").
const potionName = (id: number, name: string) => POTION_INFO[id]?.name ?? name;

// Who a raid buff is for. Bare class icons ("Druid") are left out of the role-bound buffs.
const CASTER = /^(Mage|Warlock|Priest-Shadow|Shaman-Elemental|Druid-Balance)/;
const MANA_USER = /^(Mage|Warlock|Priest|Shaman|Druid-(Balance|Restoration)|Paladin|Hunter)/;
const PHYSICAL = /^(Warrior-(Fury|Arms)|Rogue|Shaman-Enhancement|Druid-Feral|Paladin-Retribution|Hunter)/;
const PHYSICAL_OR_TANK = /^(Warrior|Rogue|Shaman-Enhancement|Druid-(Feral|Guardian)|Paladin-Retribution|Hunter)/;
// Battle Shout and Blessing of Might give only melee attack power: not a hunter's (ranged) damage.
const MELEE_OR_TANK = /^(Warrior|Rogue|Shaman-Enhancement|Druid-(Feral|Guardian)|Paladin-Retribution)/;

// Raid buffs, with the classes or specs that bring each. In WoW Forever buffs and totems reach the whole raid (only a
// shadow priest's Dark Inspiration and Tremor Totem stay in the party), so a gap means nobody brought it, a late
// rebuff or a player out of an aura's range. Shaman totems have rows of their own
// (raidTotems.ts). Trueshot Aura gives
// only ranged attack power, so it's on a hunter's own analysis instead. Battle Shout, Leader of the Pack and Moonkin
// Aura show only when they change: a player without any of their events counts as covered (eventBuffs.ts).
// for: who it helps, which is who its coverage is counted over.
const [CRIT_SLOT] = BUFF_SLOTS;
const RAID_BUFFS: { name: string; by: string[]; names: string[]; ids: number[]; icon: string; for: 'all' | 'melee' | 'mana' | 'caster' }[] = [
  { name: 'Battle Shout', by: ['Warrior'], names: ['Battle Shout'], ids: [11551, 25289], icon: 'ability_warrior_battleshout', for: 'melee' },
  // One slot: either gives the whole raid its crit (BUFF_SLOTS).
  { name: CRIT_SLOT.name, by: ['Druid-Feral', 'Druid-Guardian', 'Druid-Balance'], names: CRIT_SLOT.members, ids: [24932, 24907], icon: 'spell_nature_unyeildingstamina', for: 'all' },
  { name: 'Blessing of Might', by: ['Paladin'], names: ['Greater Blessing of Might', 'Blessing of Might'], ids: [25782, 25916, 19838, 25291], icon: 'spell_holy_fistofjustice', for: 'melee' },
  { name: 'Arcane Intellect', by: ['Mage'], names: ['Arcane Intellect', 'Arcane Brilliance'], ids: [10157, 23028], icon: 'spell_holy_magicalsentry', for: 'mana' },
  { name: 'Blessing of Wisdom', by: ['Paladin'], names: ['Greater Blessing of Wisdom', 'Blessing of Wisdom'], ids: [25894, 25918, 19854, 25290], icon: 'spell_holy_sealofwisdom', for: 'mana' },
  { name: 'Blessing of Kings', by: ['Paladin'], names: ['Greater Blessing of Kings', 'Blessing of Kings'], ids: [25898, 20217], icon: 'spell_magic_magearmor', for: 'all' },
  { name: 'Mark of the Wild', by: ['Druid'], names: ['Mark of the Wild', 'Gift of the Wild'], ids: [9885, 21850], icon: 'spell_nature_regeneration', for: 'all' },
  { name: 'Fortitude', by: ['Priest'], names: ['Power Word: Fortitude', 'Prayer of Fortitude'], ids: [10938, 21564], icon: 'spell_holy_wordfortitude', for: 'all' },
];
const RAID_BUFF_TARGET = 90;

const helps = (b: (typeof RAID_BUFFS)[number], icon: string) =>
  b.for === 'all' || (b.for === 'melee' ? MELEE_OR_TANK : b.for === 'mana' ? MANA_USER : CASTER).test(icon);
const isRaidBuff = (b: (typeof RAID_BUFFS)[number], a: { guid: number; name: string }) => b.ids.includes(a.guid) || b.names.includes(spellName(a.guid, a.name));
const canBring = (by: string[], actors: WclActor[]) => by.filter((x) => actors.some((a) => a.icon === x || a.icon.startsWith(`${x}-`)));

/** When a buff was up on each player of a kill (auraBands). A player without any event of it isn't in the map. */
function buffBands(log: WclEvent[], id: number, f: WclFight): Map<number, [number, number][]> {
  const byPlayer = new Map<number, WclEvent[]>();
  for (const e of log) {
    if (e.ability?.guid !== id || e.targetID === undefined || e.timestamp < f.start_time || e.timestamp > f.end_time) continue;
    const own = byPlayer.get(e.targetID);
    if (own) own.push(e);
    else byPlayer.set(e.targetID, [e]);
  }
  return new Map([...byPlayer].map(([player, events]) => [player, auraBands(events, f.start_time, f.end_time)]));
}

/**
 * The players of one kill with the spec they played on it, from its damage table. The log's player list has only the
 * class ("Druid") for someone who changed spec during the raid, which would leave them out of the buffs' coverage.
 * Someone without damage (a healer) isn't in the table: their talents at the pull tell, when `infos` has them.
 */
export function withKillSpecs(players: WclActor[], damage: Pick<WclTableEntries, 'entries'>, infos: Info[] = []): WclActor[] {
  return players.map((p) => {
    if (p.icon.includes('-')) return p;
    const played = damage.entries.find((e) => e.id === p.id)?.icon;
    const icon = played?.startsWith(`${p.icon}-`) ? played : iconByTalents(p.icon, infos.find((i) => i.sourceID === p.id));
    return icon === p.icon ? p : { ...p, icon };
  });
}

/** Whether someone was a DPS on a kill, by their spec there (withKillSpecs). With only a class left, nothing says they were. */
const wasDps = (p: WclActor) => p.icon.includes('-') && !NOT_DPS.has(p.icon);

/**
 * A player's place among the DPS on one kill, by damage. `players` with the spec they played on it (withKillSpecs), so a
 * healer or tank who changed spec during the raid isn't counted. `among`: their place among only the melee, or only the
 * ranged, when there were others of those. Undefined when the player wasn't a DPS there.
 */
export function placeAmongDps(players: WclActor[], damage: Pick<WclTableEntries, 'entries'>, source: number): RaidBoss['raidRank'] {
  const total = (id: number) => damage.entries.find((e) => e.id === id)?.total ?? 0;
  const dps = players.filter(wasDps).sort((a, b) => total(b.id) - total(a.id));
  const placeIn = (list: WclActor[]) => ({ rank: list.findIndex((p) => p.id === source) + 1, of: list.length });
  const you = dps.find((p) => p.id === source);
  if (!you) return undefined;
  const melee = MELEE_OR_TANK.test(you.icon);
  const same = dps.filter((p) => MELEE_OR_TANK.test(p.icon) === melee);
  return { ...placeIn(dps), ...(same.length > 1 ? { among: { role: melee ? 'melee' : 'ranged', ...placeIn(same) } } : {}) };
}

/**
 * The players who were DPS on at least half of the kills they were at, with the spec they played on most of those and
 * the kills they were DPS on (by index). `kills` hold each kill's players with their spec on it (withKillSpecs).
 */
export function raidDps(kills: WclActor[][]): (WclActor & { dpsOn: Set<number> })[] {
  const seen = new Map<number, { actor: WclActor; at: number; dpsOn: Set<number>; icons: Map<string, number> }>();
  kills.forEach((players, i) => {
    for (const p of players) {
      const s = seen.get(p.id) ?? { actor: p, at: 0, dpsOn: new Set<number>(), icons: new Map<string, number>() };
      seen.set(p.id, s);
      s.at++;
      if (!wasDps(p)) continue;
      s.dpsOn.add(i);
      s.icons.set(p.icon, (s.icons.get(p.icon) ?? 0) + 1);
    }
  });
  return [...seen.values()]
    .filter((s) => s.dpsOn.size > 0 && s.dpsOn.size >= s.at / 2)
    .map((s) => ({ ...s.actor, icon: [...s.icons].sort((a, b) => b[1] - a[1])[0][0], dpsOn: s.dpsOn }));
}

/** Battle Shout on one kill, over the melee DPS and tanks there (withKillSpecs). */
export function shoutsFor(log: WclEvent[], f: WclFight, players: WclActor[]) {
  const [shout] = RAID_BUFFS;
  const brought = bringsBuff(shout.by, players.map((p) => p.icon)) || log.some((e) => e.ability && shout.ids.includes(e.ability.guid) && e.timestamp >= f.start_time && e.timestamp <= f.end_time);
  return battleShoutOn(log, f, players.filter((p) => helps(shout, p.icon)), brought);
}

/**
 * Battle Shout on one kill beyond its coverage: the uptime on the warrior (RaidUptimeRow.onCaster), and what shouts that
 * didn't reach everyone cost (outOfRange; nothing under a point).
 */
export function shoutDetails(log: WclEvent[], f: WclFight, players: WclActor[]) {
  const { up, outOfRange, missed } = shoutsFor(log, f, players);
  const duration = f.end_time - f.start_time;
  const warriors = players.filter((p) => p.icon.startsWith('Warrior')).map((p) => up.get(p.id) ?? 0);
  const pct = up.size ? ([...outOfRange.values()].reduce((s, ms) => s + ms, 0) / (up.size * duration)) * 100 : 0;
  return {
    ...(warriors.length && duration > 0 ? { onCaster: (Math.max(...warriors) / duration) * 100 } : {}),
    ...(pct >= 1 ? { outOfRange: { pct, shouts: missed } } : {}),
  };
}

/**
 * Raid buff coverage on one kill: per buff, the share of the players it helps that had it, times the share of the
 * fight (100 = all of them, all fight). All of it from the raid log's events (fetchRaidLog); the long class buffs with
 * the rest of the log as evidence (see longBuffs.ts). A buff that helps nobody in the kill gets no number.
 */
export function raidBuffCoverage(log: WclEvent[], f: WclFight, players: WclActor[]): Record<string, number> {
  const duration = f.end_time - f.start_time;
  const buffEvents = buffEventsIn(log);
  // The log's own long class buffs, and those taken as up because someone in the kill brings them (see longBuffs.ts).
  const icons = players.map((p) => p.icon);
  const long = new Map(players.map((p) => [p.id, [...longBuffUptimes(log, p.id, f.start_time, f.end_time), ...assumedClassBuffs(icons, p.icon, PHYSICAL_OR_TANK.test(p.icon))]]));
  const out: Record<string, number> = {};
  for (const b of RAID_BUFFS) {
    const helped = players.filter((p) => helps(b, p.icon));
    if (!helped.length || duration <= 0) continue;
    if (LONG_BUFFS.some((l) => l.name === b.name)) {
      const best = (id: number) => Math.max(0, ...(long.get(id) ?? []).filter((u) => longBuffPct([u], b.name) !== undefined).map((u) => u.uptimePct));
      // A blessing no paladin was left to give isn't a gap: only those who could have it, or did, count.
      const could = helped.filter((p) => best(p.id) > 0 || !blessingToSpare(b.name, icons, p.icon, PHYSICAL_OR_TANK.test(p.icon)));
      if (could.length) out[b.name] = Math.min(100, could.reduce((s, p) => s + best(p.id), 0) / could.length);
      continue;
    }
    if (b.name === 'Battle Shout') {
      const { up } = shoutsFor(log, f, players);
      out[b.name] = Math.min(100, ([...up.values()].reduce((s, ms) => s + ms, 0) / (helped.length * duration)) * 100);
      continue;
    }
    // Ranks of one buff, and the buffs of one slot, don't stack: each player counts by the time any of them was up.
    const ranks = b.ids.map((id) => ({ id, bands: buffBands(buffEvents, id, f) })).filter((r) => r.bands.size);
    const seen = ranks.map((r) => r.id);
    // The crit auras log only their changes: a player with none of a brought one's events had it.
    const total = helped.reduce((s, p) => {
      const own = ranks.filter((r) => r.bands.has(p.id));
      const assumed = assumedEventBuffs(icons, p.icon, own.map((r) => r.id), seen).some((a) => b.ids.includes(a.id));
      return s + (assumed ? duration : Math.min(duration, coveredLength(own.flatMap((r) => r.bands.get(p.id)!))));
    }, 0);
    out[b.name] = Math.min(100, (total / (helped.length * duration)) * 100);
  }
  return out;
}

/** The raid's buff rows over its kills: only buffs someone in the raid can bring, or that were seen. */
export function raidBuffRows(kills: WclFight[], coverage: Map<number, Record<string, number>>, actors: WclActor[], shouts: Map<number, ReturnType<typeof shoutDetails>> = new Map()): RaidUptimeRow[] {
  const rows: RaidUptimeRow[] = [];
  for (const b of RAID_BUFFS) {
    const uptime: Record<number, number> = {};
    for (const f of kills) {
      const u = coverage.get(f.id)?.[b.name];
      if (u !== undefined) uptime[f.id] = u;
    }
    const bringers = canBring(b.by, actors);
    if (!bringers.length && !Object.values(uptime).some((u) => u > 0)) continue;
    // Blessings there were too few paladins for on every kill.
    if (b.name.startsWith('Blessing of ') && !Object.keys(uptime).length) continue;
    // Long class buffs are taken as up when someone brings them (the log loses them; see longBuffs.ts).
    const assumed = bringers.length > 0 && LONG_BUFFS.some((l) => l.name === b.name);
    const perKill = b.name === 'Battle Shout' ? [...shouts] : [];
    const onCaster = Object.fromEntries(perKill.flatMap(([id, s]) => (s.onCaster === undefined ? [] : [[id, s.onCaster]])));
    const outOfRange = Object.fromEntries(perKill.flatMap(([id, s]) => (s.outOfRange ? [[id, s.outOfRange]] : [])));
    rows.push({
      name: b.name,
      icon: b.icon,
      by: (bringers.length ? bringers : b.by).map((x) => x.replace('-', ' ')).join(' or '),
      uptime,
      target: RAID_BUFF_TARGET,
      ...(assumed ? { assumed } : {}),
      ...(Object.keys(onCaster).length ? { onCaster } : {}),
      ...(Object.keys(outOfRange).length ? { outOfRange } : {}),
    });
  }
  return rows;
}

/**
 * One player's raid buffs on a kill, from their own buff table: the ones that raise their damage (healers get none),
 * and only those someone in the raid can bring or that they had. `shoutPct`: their Battle Shout uptime from the raid log
 * (shoutsFor), which knows more than their own table.
 */
export function playerRaidBuffs(icon: string, table: WclTableAuras, actors: WclActor[], long: AuraUptime[] = [], shoutPct?: number): RaidBoss['debuffs'] {
  if (NOT_DPS.has(icon)) return [];
  const out: RaidBoss['debuffs'] = [];
  for (const b of RAID_BUFFS) {
    // Mana buffs don't raise damage, but a caster's crit comes from intellect.
    if (b.for === 'mana' ? !(b.name === 'Arcane Intellect' && CASTER.test(icon)) : !helps(b, icon)) continue;
    const best = tableUptime(table.auras.filter((a) => isRaidBuff(b, a)));
    // Long class buffs: the best of the table, the whole log's events and the assumed ones (see longBuffs.ts).
    const assumed = longBuffPct(assumedClassBuffs(actors.map((a) => a.icon), icon, PHYSICAL_OR_TANK.test(icon)), b.name) ?? 0;
    // Battle Shout and the crit auras: up all fight without any of their events, when someone brings them (eventBuffs.ts).
    const known = b.name === 'Battle Shout' ? shoutPct : undefined;
    const eventAssumed = assumedEventBuffs(actors.map((a) => a.icon), icon, table.auras.map((a) => a.guid)).some((a) => b.ids.includes(a.id)) ? 100 : 0;
    const uptime = known ?? Math.max(table.totalTime ? Math.min(100, (best / table.totalTime) * 100) : 0, longBuffPct(long, b.name) ?? 0, assumed, eventAssumed);
    if (!uptime && (!canBring(b.by, actors).length || blessingToSpare(b.name, actors.map((a) => a.icon), icon, PHYSICAL_OR_TANK.test(icon)))) continue;
    out.push({ name: b.name, icon: b.icon, uptime, target: RAID_BUFF_TARGET, ...(known === undefined && (assumed || eventAssumed) ? { assumed: true } : {}) });
  }
  return out;
}

// Raid debuffs on the boss, with the classes or specs that bring each: those that raise the raid's damage, and the
// boss's Thunder Clap and Demoralizing Shout that cut the tanks' damage taken. Sunder and Expose Armor don't stack,
// so they're one row, and so are the debuffs that share a slot (DEBUFF_SLOTS: Faerie Fire and Curse of
// Recklessness can both be up, but only one works). A row's uptime is the time any of its matches was up.
// WoW Forever made Improved Shadow Bolt, Shadow Weaving, Improved Scorch and Winter's Chill raise only their own
// caster's damage, so they aren't the raid's. (Blood Frenzy isn't in the log as a debuff, so it's left out.)
const [FAERIE_FIRE_SLOT, DEMORALIZING_SLOT] = DEBUFF_SLOTS;
const RAID_DEBUFF_TARGET = 90;
const RAID_DEBUFFS: { name: string; by: string[]; names?: string[]; icon: string }[] = [
  { name: 'Sunder or Expose Armor', by: ['Warrior', 'Rogue'], names: ['Sunder Armor', 'Expose Armor'], icon: 'ability_warrior_sunder' },
  { name: FAERIE_FIRE_SLOT.name, by: ['Druid', 'Warlock'], names: FAERIE_FIRE_SLOT.members, icon: 'spell_nature_faeriefire' },
  { name: 'Curse of the Elements', by: ['Warlock'], icon: 'spell_shadow_chilltouch' },
  { name: 'Judgement of the Crusader', by: ['Paladin'], icon: 'spell_holy_holysmite' },
  { name: 'Judgement of Wisdom', by: ['Paladin'], icon: 'spell_holy_righteousnessaura' },
  { name: "Hunter's Mark", by: ['Hunter'], icon: 'ability_hunter_snipershot' },
  { name: 'Thunder Clap', by: ['Warrior'], icon: 'spell_nature_thunderclap' },
  { name: DEMORALIZING_SLOT.name, by: ['Warrior', 'Druid'], names: DEMORALIZING_SLOT.members, icon: 'ability_warrior_warcry' },
];

export function raidDebuffs(
  kills: WclFight[],
  tables: Map<number, { totalTime: number; auras: { guid: number; name: string; abilityIcon?: string; totalUptime: number; bands?: WclAura['bands'] }[] }>,
  actors: WclActor[],
): GuildSummary['debuffs'] {
  const out: GuildSummary['debuffs'] = [];
  for (const d of RAID_DEBUFFS) {
    const matches = (a: { guid: number; name: string }) => (d.names ?? [d.name]).includes(spellName(a.guid, a.name));
    const uptime: Record<number, number> = {};
    for (const f of kills) {
      const t = tables.get(f.id);
      // The time any match was up, from the bands; without them the best match's own uptime.
      const up = tableUptime((t?.auras ?? []).filter(matches));
      uptime[f.id] = t?.totalTime ? Math.min(100, (up / t.totalTime) * 100) : 0;
    }
    const bringers = d.by.filter((by) => actors.some((a) => a.icon === by || a.icon.startsWith(`${by}-`)));
    if (!bringers.length && !Object.values(uptime).some((u) => u > 0)) continue;
    out.push({ name: d.name, icon: d.icon, by: (bringers.length ? bringers : d.by).map((b) => b.replace('-', ' ')).join(' or '), uptime, target: RAID_DEBUFF_TARGET });
  }
  return out;
}

// The raid debuffs that raise a player's damage, by the kind of damage they do. Healers get none.
const PHYSICAL_DEBUFFS = ['Sunder or Expose Armor', FAERIE_FIRE_SLOT.name, 'Judgement of the Crusader', "Hunter's Mark"];
const SPELL_DEBUFFS = ['Curse of the Elements', 'Judgement of the Crusader'];
export function debuffsFor(icon: string): string[] {
  if (NOT_DPS.has(icon)) return [];
  if (PHYSICAL.test(icon)) return PHYSICAL_DEBUFFS;
  return CASTER.test(icon) ? SPELL_DEBUFFS : [];
}

/** Missing enchants, and hit under the cap for the specs we know. WoW Forever has no sockets or gems. */
export function gearIssues(icon: string, info: Info): GearIssue[] {
  const issues: GearIssue[] = [];
  for (const [index, slot] of Object.entries(WCL_SLOTS)) {
    const g = info.gear?.[Number(index)];
    if (!g?.id) continue;
    const data = itemInfo(g.id);
    // The sim's list has a question mark for some new items; the log has their icon.
    const known = data?.i && data.i !== 'inv_misc_questionmark' ? data.i : undefined;
    const item = { id: g.id, name: data?.n ?? `Item ${g.id}`, icon: known ?? g.icon?.replace(/\.jpg$/, '') ?? 'inv_misc_questionmark', quality: data?.q ?? g.quality ?? 0 };
    const wanted = enchantable(slot, g.id) || (slot === 'Ranged' && icon.startsWith('Hunter'));
    if (wanted && !g.permanentEnchant) issues.push({ kind: 'enchant', slot, item, text: `${slot}: no enchant` });
  }
  const hit = hitShort(icon, info);
  if (hit) issues.push({ kind: 'hit', text: hit });
  return issues;
}

/**
 * Hit under the cap against a raid boss, for the specs with a full analysis, worked out as on the DPS page
 * (collect.ts hitChance): the gear's hit rating, the talents from the log (else the closest standard build), and
 * for melee the main hand's weapon skill. Combatant info has no race, so a Dwarf's 1% isn't counted; the full
 * percent of slack below covers it. Only flagged a full percent or more below the cap.
 */
function hitShort(icon: string, info: Info): string | undefined {
  const split: [number, number, number] = [info.talents?.[0]?.id ?? 0, info.talents?.[1]?.id ?? 0, info.talents?.[2]?.id ?? 0];
  const spec = specForIcon(icon, split);
  if (!spec) return undefined;
  const hit = hitChance(spec, info, info.talentsString ?? closestTalentPreset(spec, split), '');
  if (!hit || hit.pct >= hit.capPct - 1) return undefined;
  return `Hit ${hit.pct.toFixed(1)}% of ${hit.capPct}%`;
}
