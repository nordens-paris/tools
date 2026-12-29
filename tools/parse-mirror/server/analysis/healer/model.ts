// The shared view of one fight for the healer metrics: who the tanks and healers are, every
// player's HP over time, max HP, deaths, and mana read from the log.
//
// Log facts this relies on:
// - hitPoints/maxHitPoints on events are for the actor named by resourceActor (1 = source, 2 = target). WoW Forever
//   logs them as points (8057 of 9359); TBC Anniversary logged a PERCENT (0-100) with maxHitPoints 100, and absolute
//   HP needed a max-HP estimate. The timelines here are percents either way.
// - classResources comes in two layouts: amount/max/type 0/cost (most logs), or shifted one field
//   (amount = max mana, max = cost, type = current mana) in some loggers' logs, our guild's included.
// - A hunter's Feign Death is logged as a death marked `feign`.
import { deadSpans } from '../../../shared/death.ts';
import { TANK_ICON, healerSpecFor, type HealerSpec } from '../../specs/healers.ts';
import { specNameFor } from '../../specs/trees.ts';
import type { WclActor, WclEvent } from '../../wcl/types.ts';
import { median } from '../stats.ts';
import type { HealerFightData } from './data.ts';

export interface LogEvent extends WclEvent {
  amount?: number;
  overheal?: number;
  absorbed?: number;
  tick?: boolean;
  hitPoints?: number;
  maxHitPoints?: number;
  resourceActor?: number;
  classResources?: { amount?: number; max?: number; type?: number; cost?: number }[];
  sourceIsFriendly?: boolean;
  stack?: number;
  resourceChange?: number;
  resourceChangeType?: number;
  waste?: number;
  hitType?: number;
  unmitigatedAmount?: number;
  blocked?: number;
  armor?: number;
  attackPower?: number;
}

/** Base health at level 60 per class, before stamina (WoWSims Forever sim/core/base_stats.go). */
const BASE_HEALTH: Record<string, number> = { Warrior: 1689, Paladin: 1381, Hunter: 1467, Rogue: 1523, Priest: 1397, Shaman: 1280, Mage: 1370, Warlock: 1414, Druid: 1483 };

export interface Mana {
  current: number;
  max: number;
  cost: number;
}

/** Reads the healer's own mana from an event's classResources, in either layout. */
export function manaOf(e: LogEvent): Mana | undefined {
  const c = e.classResources?.[0];
  if (!c) return undefined;
  // Normal layout has type 0 (mana) and max >= amount. Shifted: current mana sits in `type`.
  if (c.type === 0 && (c.max ?? 0) >= (c.amount ?? 0)) return { current: c.amount ?? 0, max: c.max ?? 0, cost: c.cost ?? 0 };
  // A druid's rage or energy also has another type: there the maximum isn't below the amount, as a cost is.
  if (c.type === undefined || !c.amount || (c.max ?? 0) >= c.amount) return undefined;
  return { current: c.type, max: c.amount, cost: c.max ?? 0 };
}

/** A sorted series of (time, value) with "value at time t" lookups. */
class Series {
  readonly t: number[] = [];
  readonly v: number[] = [];
  push(t: number, v: number) {
    this.t.push(t);
    this.v.push(v);
  }
  /** Last value at or before `time`, else `fallback`. */
  at(time: number, fallback: number) {
    let lo = 0;
    let hi = this.t.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (this.t[mid] <= time) {
        found = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return found >= 0 ? this.v[found] : fallback;
  }
}

/** What a totem's healing is called in the log, by the cast it comes from. */
const TOTEM_HEALS: Record<string, string> = { 'Healing Stream': 'Healing Stream Totem' };

export class FightModel {
  readonly T0: number;
  readonly T1: number;
  readonly durationSec: number;
  readonly players = new Map<number, WclActor>();
  readonly healing: LogEvent[];
  readonly damage: LogEvent[];
  readonly casts: LogEvent[];
  readonly buffs: LogEvent[];
  readonly resources: LogEvent[];
  /** Spec icon per player: table icons first, they carry the spec more often. */
  readonly icons = new Map<number, string>();
  readonly tanks: number[];
  /** Tank-spec players only (the definition peers are picked by). */
  readonly tankSpecs = new Set<number>();
  readonly healers = new Map<number, HealerSpec>();
  /**
   * Players in a heal spec who did under 5% of the raid's healing: not counted as the raid's
   * healers (for context, peers and the reference pool), but analysed when asked about, and checked
   * for holding back (shared/healerScore.ts heldBack).
   */
  readonly minorHealers = new Map<number, HealerSpec>();
  readonly effectiveBySource = new Map<number, number>();
  readonly raidEffective: number;
  /** The raid's damage taken per second, absorbed damage included. */
  readonly raidDtps: number;
  /** The same without absorbed damage, as the raid rankings count it. */
  readonly raidDtpsRanked: number;
  private readonly hp = new Map<number, Series>();
  private readonly deathTimes = new Map<number, number[]>();
  private readonly dead = new Map<number, { from: number; to: number }[]>();
  private readonly maxHpCache = new Map<number, { value: number; from: 'log' | 'damage' | 'stamina' }>();
  /** Max HP as the log states it (WoW Forever), by actor, with the event it came on. */
  private readonly loggedMax = new Map<number, { e: LogEvent; max: number }[]>();
  private readonly stamina = new Map<number, number>();
  private readonly dropsBelow = new Map<number, { t: number; id: number }[]>();

  constructor(readonly data: HealerFightData) {
    this.T0 = data.fight.start_time;
    this.T1 = data.fight.end_time;
    this.durationSec = (this.T1 - this.T0) / 1000;
    for (const p of data.players) {
      this.players.set(p.id, p);
      this.icons.set(p.id, p.icon);
    }
    for (const e of [...data.meleeTaken, ...data.healingDone]) if (this.players.has(e.id) && e.icon.includes('-')) this.icons.set(e.id, e.icon);
    const byTime = (a: WclEvent, b: WclEvent) => a.timestamp - b.timestamp;
    // A totem's healing is its shaman's (Healing Stream Totem), under the name of the cast. Its own mana and health
    // aren't theirs.
    const owners = new Map((data.pets ?? []).filter((p) => this.players.has(p.owner)).map((p) => [p.id, p.owner]));
    const asOwners = (e: LogEvent): LogEvent => {
      const owner = e.sourceID !== undefined && !this.players.has(e.sourceID) ? owners.get(e.sourceID) : undefined;
      if (owner === undefined) return e;
      const ability = e.ability && TOTEM_HEALS[e.ability.name] ? { ...e.ability, name: TOTEM_HEALS[e.ability.name] } : e.ability;
      return { ...e, sourceID: owner, ability, ...(e.resourceActor === 1 ? { resourceActor: undefined } : {}) };
    };
    this.healing = (data.healing as LogEvent[]).map(asOwners).sort(byTime);
    this.damage = (data.damage as LogEvent[]).slice().sort(byTime);
    this.casts = (data.casts as LogEvent[]).slice().sort(byTime);
    this.buffs = (data.buffs as LogEvent[]).slice().sort(byTime);
    this.resources = data.resources as LogEvent[];
    for (const c of data.combatants) this.stamina.set(c.sourceID, Number((c as unknown as { stamina?: number }).stamina) || 0);

    // HP timelines from every event that carries an actor's HP.
    for (const e of [...this.healing, ...this.damage, ...this.casts].sort(byTime)) {
      if (e.resourceActor === undefined || e.hitPoints === undefined) continue;
      const who = e.resourceActor === 1 ? e.sourceID : e.targetID;
      if (who === undefined || !this.players.has(who)) continue;
      let s = this.hp.get(who);
      if (!s) this.hp.set(who, (s = new Series()));
      const max = e.maxHitPoints && e.maxHitPoints > 100 ? e.maxHitPoints : undefined;
      if (max) {
        const logged = this.loggedMax.get(who);
        if (logged) logged.push({ e, max });
        else this.loggedMax.set(who, [{ e, max }]);
      }
      s.push(e.timestamp, max ? (e.hitPoints / max) * 100 : e.hitPoints);
    }
    for (const e of data.deaths) {
      const who = e.targetID;
      if (who === undefined || !this.players.has(who)) continue;
      if (e.feign) continue;
      this.deathTimes.set(who, [...(this.deathTimes.get(who) ?? []), e.timestamp]);
    }
    for (const [id, times] of this.deathTimes) {
      this.dead.set(id, deadSpans(times, this.casts.filter((e) => e.sourceID === id).map((e) => e.timestamp), { spiritOfRedemption: this.icon(id).startsWith('Priest') }));
    }

    // Tanks: tank specs with a real share of the boss's melee, or anyone tanking a lot of it
    // (Bloodboil's Fel Rage target).
    const meleeTotal = data.meleeTaken.reduce((s, e) => s + e.total, 0) || 1;
    this.tanks = data.meleeTaken
      .filter((e) => this.players.has(e.id) && ((TANK_ICON.test(e.icon) && e.total > 0.05 * meleeTotal) || e.total > 0.2 * meleeTotal))
      .map((e) => e.id);
    for (const [id, icon] of this.icons) if (TANK_ICON.test(icon)) this.tankSpecs.add(id);

    // Healers: a heal spec (by icon, or by the heals cast) and at least 5% of the raid's healing.
    const spells = new Map<number, Set<string>>();
    for (const e of this.healing) {
      if (e.sourceID === undefined || !this.players.has(e.sourceID)) continue;
      this.effectiveBySource.set(e.sourceID, (this.effectiveBySource.get(e.sourceID) ?? 0) + (e.amount ?? 0));
      if (!spells.has(e.sourceID)) spells.set(e.sourceID, new Set());
      if (e.ability) spells.get(e.sourceID)!.add(e.ability.name);
    }
    this.raidEffective = [...this.effectiveBySource.values()].reduce((s, v) => s + v, 0);
    for (const [id, eff] of this.effectiveBySource) {
      const spec = this.healerSpecOf(id, spells.get(id));
      if (spec && eff > 0.05 * this.raidEffective) this.healers.set(id, spec);
      else if (spec) this.minorHealers.set(id, spec);
    }
    // In a heal spec by icon but no healing at all.
    for (const [id, icon] of this.icons) {
      const spec = !this.effectiveBySource.has(id) && healerSpecFor(icon);
      if (spec) this.minorHealers.set(id, spec);
    }
    // Absorbed damage counts: healing counts the shields that took it (Power Word: Shield is a Discipline priest's
    // main heal), so without it healing could read as several times the damage taken.
    let taken = 0;
    let absorbed = 0;
    for (const e of this.damage) {
      if (e.targetID === undefined || !this.players.has(e.targetID)) continue;
      taken += e.amount ?? 0;
      absorbed += e.absorbed ?? 0;
    }
    this.raidDtps = this.durationSec ? (taken + absorbed) / this.durationSec : 0;
    this.raidDtpsRanked = this.durationSec ? taken / this.durationSec : 0;
  }

  /**
   * The healer spec of a player who healed. A bare class icon goes by its talents, which show the
   * spec: one Flash of Light doesn't make a Retribution paladin a healer, and a Discipline priest
   * needs no Pain Suppression on the fight to be one. Without talents, by the heals cast.
   */
  private healerSpecOf(id: number, healsCast?: Iterable<string>) {
    const icon = this.icons.get(id) ?? '';
    const t = this.data.combatants.find((c) => c.sourceID === id)?.talents;
    const tree = !icon.includes('-') && t?.length ? specNameFor(icon, [t[0]?.id ?? 0, t[1]?.id ?? 0, t[2]?.id ?? 0]) : undefined;
    return tree ? healerSpecFor(`${icon}-${tree}`) : healerSpecFor(icon, healsCast);
  }

  name(id: number | undefined) {
    return (id !== undefined && this.players.get(id)?.name) || String(id);
  }

  icon(id: number) {
    return this.icons.get(id) ?? this.players.get(id)?.icon ?? '';
  }

  /** HP percent at a time (100 before anything is known). */
  hpAt(id: number, t: number) {
    return this.hp.get(id)?.at(t, 100) ?? 100;
  }

  hasHp(id: number) {
    return this.hp.has(id);
  }

  /** The (time, pct) points of a player's HP between two times. */
  hpPoints(id: number, from: number, to: number): [number, number][] {
    const s = this.hp.get(id);
    if (!s) return [];
    const out: [number, number][] = [];
    for (let i = 0; i < s.t.length; i++) if (s.t[i] >= from && s.t[i] <= to) out.push([s.t[i], s.v[i]]);
    return out;
  }

  /** Times a player's HP crossed from at/above `pct` to below it. */
  drops(pct: number): { t: number; id: number }[] {
    let out = this.dropsBelow.get(pct);
    if (out) return out;
    out = [];
    for (const [id, s] of this.hp) {
      for (let i = 1; i < s.t.length; i++) if (s.v[i - 1] >= pct && s.v[i] < pct) out.push({ t: s.t[i], id });
    }
    out.sort((a, b) => a.t - b.t);
    this.dropsBelow.set(pct, out);
    return out;
  }

  deaths(): { id: number; t: number }[] {
    return [...this.deathTimes].flatMap(([id, ts]) => ts.map((t) => ({ id, t }))).sort((a, b) => a.t - b.t);
  }

  /** Alive at time t: after a death, again from their first cast once someone brought them back. */
  alive(id: number, t: number) {
    return !this.dead.get(id)?.some((d) => d.from <= t && t < d.to);
  }

  /** Alive at time t and still `ms` later, without dying in between. */
  livedOn(id: number, t: number, ms: number) {
    return this.alive(id, t) && !(this.deathTimes.get(id) ?? []).some((d) => d > t && d <= t + ms);
  }

  /** Seconds of the fight the player was dead. */
  deadSec(id: number) {
    return (this.dead.get(id) ?? []).reduce((s, d) => s + Math.max(0, Math.min(d.to, this.T1) - d.from), 0) / 1000;
  }

  /**
   * Max HP: as the log states it (WoW Forever, the median over the fight), else from big hits and the HP percent they
   * took off, else from stamina: the class's base health plus 10 per stamina point (1 each for the first 20).
   * `skip`: hits to leave out (a tank's hits under a big temporary buff); not cached.
   */
  maxHp(id: number, skip?: (e: LogEvent) => boolean) {
    let m = skip ? undefined : this.maxHpCache.get(id);
    if (m) return m;
    const logged = (this.loggedMax.get(id) ?? []).filter((x) => !skip?.(x.e)).map((x) => x.max);
    if (logged.length) {
      m = { value: median(logged), from: 'log' };
      if (!skip) this.maxHpCache.set(id, m);
      return m;
    }
    const ests: number[] = [];
    for (const e of this.damage) {
      if (e.targetID !== id || e.resourceActor !== 2 || e.hitPoints === undefined || (e.amount ?? 0) <= 1200 || skip?.(e)) continue;
      const drop = this.hpAt(id, e.timestamp - 1) - e.hitPoints;
      if (drop >= 8) ests.push(((e.amount ?? 0) * 100) / drop);
    }
    m = ests.length >= 3 ? { value: median(ests), from: 'damage' } : { value: (BASE_HEALTH[this.players.get(id)?.icon.split('-')[0] ?? ''] ?? 1450) + Math.max(0, (this.stamina.get(id) || 300) * 10 - 180), from: 'stamina' };
    if (!skip) this.maxHpCache.set(id, m);
    return m;
  }
}
