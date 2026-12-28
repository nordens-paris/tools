// The raid's totems on each kill, for the raid recap: how long each stood, who it reached, and how that is known.
import type { RaidTotemKill, RaidTotemRow } from '../../shared/types.ts';
import type { WclReader } from '../wcl/reader.ts';
import type { WclActor, WclCombatantInfo, WclEvent, WclFight } from '../wcl/types.ts';
import { spellName } from '../data/db.ts';
import { coveredLength, joinBands } from './auraSlots.ts';
import { MANA_SPRING_IDS, MANA_SPRING_TICK_SEC, tickBands } from './collect.ts';
import { STAT_TOTEMS, TOTEMS, WINDFURY_HITS, WINDFURY_TOTEM, totemCastsOf, totemRank, windfuryBands, type TotemElement } from './totems.ts';
import { playerBands, raidBands, statSamples, totemCasts, upAtPull, type Band } from './totemStats.ts';

const MANA_TIDE_TICK = 1325257;
const MANA_TIDE_TICK_SEC = 3;
const MANA_TIDE_TOTEM = 'Mana Tide Totem';
const HEALING_STREAM = 'Healing Stream';
const HEALING_STREAM_TICK_SEC = 2;

/** What the recap reads of these events; everything else is dropped before it's saved. */
const FIELDS = ['timestamp', 'type', 'sourceID', 'targetID', 'ability', 'resourceActor', 'armor', 'attackPower', 'amount'] as const;

/**
 * One kill's events that show totems, in one request (a page or two): everyone's casts, which carry their armor and attack
 * power, deaths, Windfury Totem's extra attacks, and the ticks of the totems that give mana or heal.
 */
export function totemEvents(client: Pick<WclReader, 'events'>, report: string, fight: WclFight): Promise<WclEvent[]> {
  const filter = [
    '(type="cast" and source.type="player")',
    'type="death"',
    `(type="damage" and ability.id in (${WINDFURY_HITS.join(', ')}))`,
    `(type="resourcechange" and ability.id in (${[...MANA_SPRING_IDS, MANA_TIDE_TICK].join(', ')}))`,
    `(type="heal" and ability.name="${HEALING_STREAM}")`,
  ].join(' or ');
  return client.events('summary', report, fight.start_time, fight.end_time, { filter }, FIELDS);
}

// Who a stat totem helps: strength for melee, agility for them and hunters too. Tanks included.
const STRENGTH_USERS = /^(Warrior|Rogue|Shaman-Enhancement|Druid-(Feral|Guardian)|Paladin-(Retribution|Protection))/;
const AGILITY_USERS = /^(Warrior|Rogue|Hunter|Shaman-Enhancement|Druid-(Feral|Guardian)|Paladin-(Retribution|Protection))/;
const MELEE = /^(Warrior|Rogue|Druid-Feral|Paladin-Retribution)/;
/** Two players' stats have to agree that a totem stood: one alone can be a chance pair of procs. */
const LEAST = 2;

const ICONS: Record<string, string> = {
  'Windfury Totem': 'spell_nature_windfury',
  'Mana Spring Totem': 'spell_nature_manaregentotem',
  'Healing Stream Totem': 'inv_spear_04',
  'Mana Tide Totem': 'spell_frost_summonwaterelemental',
  'Strength of Earth Totem': 'spell_nature_earthbindtotem',
  'Grace of Air Totem': 'spell_nature_invisibilitytotem',
};
/** Shown in this order; the others after, by how often they were cast. */
const FIRST = ['Windfury Totem', 'Strength of Earth Totem', 'Grace of Air Totem', 'Mana Spring Totem', 'Healing Stream Totem', 'Mana Tide Totem'];
/** Fire totems last seconds and are part of a shaman's own damage: they'd only show how often they were cast. */
const LEFT_OUT: TotemElement[] = ['fire'];

type Info = WclCombatantInfo & { sourceID: number };

/** One kill's totems, by name ("Strength of Earth Totem"). `players` with the spec they played on it, `infos` from the pull. */
export function totemsOnKill(fight: WclFight, events: WclEvent[], players: WclActor[], infos: Info[]): Record<string, RaidTotemKill & { icon?: string }> {
  const shamans = players.filter((p) => p.icon.startsWith('Shaman'));
  const durationSec = (fight.end_time - fight.start_time) / 1000;
  if (!shamans.length || durationSec <= 0) return {};
  const at = (e: WclEvent) => (e.timestamp - fight.start_time) / 1000;
  const pct = (bands: Band[]) => Math.min(100, (100 * coveredLength(bands)) / durationSec);
  const { known, uses } = totemCastsOf(shamans, fight, events);
  const out: Record<string, RaidTotemKill & { icon?: string }> = {};
  // A Mana Tide set down before the pull has no cast in the log, only ticks before the first one's.
  const firstTide = Math.min(...events.filter((e) => e.type === 'resourcechange' && e.ability?.guid === MANA_TIDE_TICK).map(at));
  const tideAtPull = firstTide < Math.min(...events.filter((e) => e.type === 'cast' && e.ability && spellName(e.ability.guid, e.ability.name) === MANA_TIDE_TOTEM).map(at)) ? 1 : 0;
  const add = (name: string, kill: Omit<RaidTotemKill, 'casts'> & { icon?: string }) => {
    const casts = uses.get(name) ?? 0;
    out[name] = { ...kill, casts, ...(name === MANA_TIDE_TOTEM ? { uses: casts + tideAtPull } : {}) };
  };

  // Windfury: the raid's extra attacks stop while its melee keep going (their casts stand in for their swings).
  const melee = new Set(players.filter((p) => MELEE.test(p.icon)).map((p) => p.id));
  const hits = events.filter((e) => e.type === 'damage' && WINDFURY_HITS.includes(e.ability?.guid ?? 0));
  const attacks = events.filter((e) => e.type === 'cast' && melee.has(e.sourceID!)).map(at);
  if (melee.size) {
    const bands = windfuryBands(hits.map(at), hits.map(at), attacks, durationSec);
    add(WINDFURY_TOTEM, { up: pct(bands), from: 'hits', reached: new Set(hits.map((e) => e.sourceID)).size });
  }

  // Strength of Earth and Grace of Air: from the stats on everyone's casts and at the pull.
  const samples = new Map(players.map((p) => [p, statSamples(events, p.id, fight.start_time)]));
  const icons = new Map(players.map((p) => [p.id, p.icon]));
  const pull = infos.map((i) => ({ ...(i as { strength?: number; agility?: number }), icon: icons.get(i.sourceID) ?? '' }));
  for (const { name } of STAT_TOTEMS) {
    const helps = players.filter((p) => (name === 'Grace of Air' ? AGILITY_USERS : STRENGTH_USERS).test(p.icon));
    if (!helps.length) continue;
    const { stat } = totemRank(name, events);
    const shown = new Map([...samples].filter(([, s]) => s.length).map(([p, s]) => [p.id, totemCasts(name, s, p.icon, stat)]));
    const raid = raidBands([...shown.values()], upAtPull(name, pull), durationSec, LEAST);
    if (!raid) continue;
    const reach = helps.map((p) => pct(playerBands(shown.get(p.id) ?? [], samples.get(p) ?? [], raid, durationSec)));
    add(`${name} Totem`, { up: pct(raid), from: 'stats', reach: reach.reduce((a, b) => a + b, 0) / reach.length });
  }

  // Mana Spring, Mana Tide and Healing Stream: from their ticks. Healing Stream only ticks on someone hurt, so what its
  // casts show counts too.
  const ticks = (totem: string, every: number, own: (e: WclEvent) => boolean, more: Band[] = []) => {
    const mine = events.filter((e) => e.type !== 'cast' && own(e));
    const bands = joinBands([...tickBands(mine.map(at), every, durationSec), ...more].map(([a, b]): Band => [a, b]));
    if (bands.length) add(totem, { up: pct(bands), from: 'ticks', reached: new Set(mine.map((e) => e.targetID)).size, ...(totem === 'Healing Stream Totem' ? { atLeast: true } : {}) });
  };
  ticks('Mana Spring Totem', MANA_SPRING_TICK_SEC, (e) => MANA_SPRING_IDS.includes(e.ability?.guid ?? 0));
  ticks(MANA_TIDE_TOTEM, MANA_TIDE_TICK_SEC, (e) => e.ability?.guid === MANA_TIDE_TICK);
  ticks('Healing Stream Totem', HEALING_STREAM_TICK_SEC, (e) => e.type === 'heal' && spellName(e.ability?.guid ?? 0, e.ability?.name ?? '') === HEALING_STREAM, known.get('Healing Stream Totem'));

  // The rest leave nothing in the log but the cast.
  for (const [name, bands] of known) {
    if (out[name] || !bands.length || LEFT_OUT.includes(TOTEMS[name].element)) continue;
    const icon = events.find((e) => e.type === 'cast' && e.ability && spellName(e.ability.guid, e.ability.name) === name)?.ability?.abilityIcon?.replace(/\.jpg$/, '');
    add(name, { up: pct(bands), from: 'casts', atLeast: true, ...(icon ? { icon } : {}) });
  }
  return out;
}

/** What a raid with a shaman should have up all kill: strength and Windfury for melee. Grace of Air shares Windfury's slot. */
const TARGETS: Record<string, number> = { 'Windfury Totem': 90, 'Strength of Earth Totem': 90, 'Grace of Air Totem': 90 };

/** The raid's totems over its kills, a row each; undefined without a shaman on any of them. */
export function raidTotemRows(kills: { fight: WclFight; events: WclEvent[]; players: WclActor[]; infos: Info[] }[]): RaidTotemRow[] | undefined {
  const perKill = kills.map((k) => ({ id: k.fight.id, shamans: k.players.filter((p) => p.icon.startsWith('Shaman')).length, totems: totemsOnKill(k.fight, k.events, k.players, k.infos) }));
  if (!perKill.some((k) => k.shamans)) return undefined;
  const names = [...new Set(perKill.flatMap((k) => Object.keys(k.totems)))];
  const casts = (name: string) => perKill.reduce((s, k) => s + (k.totems[name]?.casts ?? 0), 0);
  const place = (name: string) => (FIRST.includes(name) ? FIRST.indexOf(name) : FIRST.length);
  return names
    .sort((a, b) => place(a) - place(b) || casts(b) - casts(a) || a.localeCompare(b))
    .map((name) => ({
      name,
      icon: ICONS[name] ?? perKill.map((k) => k.totems[name]?.icon).find(Boolean) ?? 'inv_misc_questionmark',
      kills: Object.fromEntries(
        perKill.flatMap((k) => {
          const t = k.totems[name];
          if (!t) return [];
          const { icon: _, ...kill } = t;
          // With one shaman, Grace of Air can only stand where Windfury doesn't: no gap of its own.
          const target = name === 'Grace of Air Totem' && k.shamans < 2 ? undefined : TARGETS[name];
          return [[k.id, { ...kill, ...(target ? { target } : {}) }]];
        }),
      ),
    }))
    .filter((r) => Object.values(r.kills).some((k) => k.up > 0) || Object.values(r.kills).some((k) => k.target));
}
