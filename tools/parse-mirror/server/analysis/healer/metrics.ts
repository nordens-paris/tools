// Healer metrics for one healer in one fight, and the raid's deaths. See model.ts for the log
// facts these rely on. Thresholds were tuned on nine BT/Hyjal kills.
import { type OwnDeath, ownDeathOf } from '../../../shared/death.ts';
import healRanks from '../../../data/wowsims/heal-ranks.json' with { type: 'json' };
import type { HealerDeath, HealerFightSummary, HealerMetrics, HealerRankRow, HealerRole, HealerSpellRow, HealerUpkeep } from '../../../shared/types.ts';
import { BadRequest } from '../../errors.ts';
import { AUTO_HEALS, COOLDOWN_TALENTS, DISPELS, HEALER_COOLDOWNS, HOTS, IMPROVED_HEALING, PENANCE_MANA, PENANCE_MS, SHIELDS, talentRank } from '../../specs/healers.ts';
import { FREE_MANA_BOSSES } from '../../wcl/forever.ts';
import { median } from '../stats.ts';
import { type FightModel, type LogEvent, manaOf } from './model.ts';

/** HP below this counts as "needed healing" for idle time. */
const NEEDED_PCT = 70;
/** A drop below this starts a reaction measurement. */
const REACTION_PCT = 50;
/** A drop below this, pulled back up, is a save. */
const SAVE_PCT = 25;
/** A heal landing this soon after a drop is the same server tick, not a reaction. */
const SAME_TICK_MS = 150;
/** A heal later than this after a drop doesn't answer it. */
const ANSWER_MS = 6000;

/** A stretch this long in which no healer casts, and the others cast less than this share of their usual, is the fight's doing. */
const BREAK_TICKS = 20;
const BREAK_CASTS = 0.5;
/** Cooldowns that can go to someone else. */
const GIVEN = new Set(['Innervate', 'Power Infusion']);
/** Innervate, when the log doesn't show it running out. */
const INNERVATE_MS = 20_000;

/** The rank of a healing spell by its ID. */
const rankOf = (guid: number) => (healRanks as Record<string, number>)[guid];

/** Heals over time put on someone the healer picked. */
const AIMED_HOTS = new Set([...HOTS].filter((n) => n !== 'Wild Growth'));

const isDirectHeal = (e: LogEvent) => e.type === 'heal' && !e.tick && !AUTO_HEALS.has(e.ability?.name ?? '');

/** The latest a heal or buff lands after the cast it came from. */
const LAND_MS = 1500;

/**
 * A player's casts (cast starts and finished casts, oldest first), paired. A cast start ends with its own cast within
 * 5 s; another cast start first means it was cancelled. Other casts in between (trinkets, racials, off-GCD items used
 * while casting) don't end it.
 */
class CastLog {
  /** Per cast start: its finished cast (none if cancelled) and when it ended. */
  private readonly ends = new Map<number, { j?: number; end: number }>();
  /** When each finished cast was begun, by its place in `casts`. */
  private readonly begun = new Map<number, number>();
  private readonly byName = new Map<string, number[]>();

  constructor(readonly casts: LogEvent[]) {
    for (const [i, e] of casts.entries()) {
      if (e.type === 'begincast') {
        const f = this.finish(i);
        this.ends.set(i, f);
        if (f.j !== undefined) this.begun.set(f.j, e.timestamp);
      } else if (e.ability) {
        const list = this.byName.get(e.ability.name);
        if (list) list.push(i);
        else this.byName.set(e.ability.name, [i]);
      }
    }
  }

  private finish(i: number): { j?: number; end: number } {
    const e = this.casts[i];
    for (let j = i + 1; j < this.casts.length; j++) {
      const x = this.casts[j];
      if (x.timestamp - e.timestamp > 5000 || x.type === 'begincast') return { end: x.timestamp - e.timestamp > 5000 ? e.timestamp + 1500 : x.timestamp };
      if (x.type === 'cast' && x.ability?.guid === e.ability?.guid) return { j, end: x.timestamp };
    }
    return { end: e.timestamp + 1500 };
  }

  finishOf(i: number) {
    return this.ends.get(i)!;
  }

  /** Whether a finished cast had a cast start. */
  hadStart(j: number) {
    return this.begun.has(j);
  }

  /**
   * The cast behind a heal or buff that landed at `t` on `target`: the last of that name before it, on that target if
   * there is one (Chain Heal's jumps and group heals land on others). `start`: when it was begun, for a spell with a
   * cast time.
   */
  behind(name: string | undefined, t: number, target: number | undefined): { cast: LogEvent; start?: number } | undefined {
    const list = (name && this.byName.get(name)) || [];
    let any: number | undefined;
    for (let k = list.length - 1; k >= 0; k--) {
      const x = this.casts[list[k]];
      // The log can put the landing a moment before the cast.
      if (x.timestamp > t + 50) continue;
      if (x.timestamp < t - LAND_MS) break;
      any ??= list[k];
      if (x.targetID === target) {
        any = list[k];
        break;
      }
    }
    return any === undefined ? undefined : { cast: this.casts[any], start: this.begun.get(any) };
  }
}

/** A heal, shield or heal over time a player put on someone: when it landed and when they chose it. */
interface Answer {
  t: number;
  /** The cast start, or the cast for an instant. */
  chosen: number;
  source: number;
}

interface HealsByTarget {
  /** What players chose to put on each target, oldest first. */
  answers: Map<number, Answer[]>;
  /** Direct heals and shields from anyone. */
  savers: Map<number, LogEvent[]>;
  /** Each player's casts. */
  casts: Map<number, CastLog>;
}
const healIndexes = new WeakMap<FightModel, HealsByTarget>();
/** Everyone's heals per target, once per fight: each healer looks through them for every HP drop. */
function healsByTarget(m: FightModel) {
  let index = healIndexes.get(m);
  if (index) return index;
  const casts = new Map<number, LogEvent[]>();
  const push = <T,>(to: Map<number, T[]>, key: number, v: T) => void (to.get(key)?.push(v) ?? to.set(key, [v]));
  for (const e of m.casts) if (e.sourceID !== undefined && (e.type === 'cast' || e.type === 'begincast')) push(casts, e.sourceID, e);
  index = { answers: new Map(), savers: new Map(), casts: new Map([...casts].map(([id, list]) => [id, new CastLog(list)])) };
  for (const e of m.healing) {
    if (e.targetID === undefined || !((e.amount ?? 0) > 0)) continue;
    if (isDirectHeal(e) && e.sourceID !== undefined && m.players.has(e.sourceID)) {
      const from = index.casts.get(e.sourceID)?.behind(e.ability?.name, e.timestamp, e.targetID);
      push(index.answers, e.targetID, { t: e.timestamp, chosen: from?.start ?? from?.cast.timestamp ?? e.timestamp, source: e.sourceID });
    }
    if (isDirectHeal(e) || e.type === 'absorbed') push(index.savers, e.targetID, e);
  }
  // Heals over time and shields answer a drop as much as a heal does. Only from a cast: a buff can come from a proc.
  for (const e of m.buffs) {
    if ((e.type !== 'applybuff' && e.type !== 'refreshbuff') || e.targetID === undefined || e.sourceID === undefined || !m.players.has(e.targetID)) continue;
    if (!HOTS.has(e.ability?.name ?? '') && !SHIELDS.has(e.ability?.name ?? '')) continue;
    const from = index.casts.get(e.sourceID)?.behind(e.ability!.name, e.timestamp, e.targetID);
    if (from) push(index.answers, e.targetID, { t: e.timestamp, chosen: from.start ?? from.cast.timestamp, source: e.sourceID });
  }
  for (const list of index.answers.values()) list.sort((a, b) => a.t - b.t);
  healIndexes.set(m, index);
  return index;
}

/** A Penance's casts after the first: the log has one per bolt. */
function laterBolts(casts: LogEvent[]) {
  const later = new Set<LogEvent>();
  let first = -Infinity;
  for (const e of casts) {
    if (e.type !== 'cast' || e.ability?.name !== 'Penance') continue;
    if (e.timestamp - first < PENANCE_MS) later.add(e);
    else first = e.timestamp;
  }
  return later;
}

/** When a player was casting, in 100 ms ticks: cast start to finish, one global cooldown for instants, bolt to bolt for Penance. */
function castingTicks(m: FightModel, log: CastLog) {
  const last = Math.floor(m.durationSec * 10);
  const busy = new Uint8Array(last + 1);
  const mark = (from: number, to: number) => busy.fill(1, Math.max(0, Math.floor((from - m.T0) / 100)), Math.min(last, Math.floor((to - m.T0) / 100)) + 1);
  const bolts = laterBolts(log.casts);
  for (const [i, e] of log.casts.entries()) {
    if (e.type === 'begincast') mark(e.timestamp, log.finishOf(i).end);
    else if (bolts.has(e)) mark(e.timestamp - 1000, e.timestamp);
    else if (!log.hadStart(i)) mark(e.timestamp, e.timestamp + 1500);
  }
  return busy;
}

const breaks = new WeakMap<FightModel, Uint8Array>();
/**
 * The ticks in which the fight stopped the whole raid (Sonya's Deepening Shadows, Del'lynar's Time Stop, Gharalis under
 * Kathris): two seconds or more without a cast from any healer, while the others cast less than half as often as usual. No
 * healer casting alone isn't enough: with two of them, both can stand idle in the middle of a fight.
 */
function breakTicks(m: FightModel) {
  let out = breaks.get(m);
  if (out) return out;
  const last = Math.floor(m.durationSec * 10);
  out = new Uint8Array(last + 1);
  const healers = [...m.healers.keys(), ...m.minorHealers.keys()];
  const { casts } = healsByTarget(m);
  const busy = new Uint8Array(last + 1);
  for (const id of healers) castingTicks(m, casts.get(id) ?? new CastLog([])).forEach((b, k) => b && (busy[k] = 1));
  const others = new Uint16Array(last + 1);
  let total = 0;
  for (const e of m.casts) {
    const k = Math.floor((e.timestamp - m.T0) / 100);
    if (e.type !== 'cast' || healers.includes(e.sourceID!) || k < 0 || k > last) continue;
    others[k]++;
    total++;
  }
  for (let from = 0; from < last; from++) {
    if (busy[from]) continue;
    let to = from;
    let seen = 0;
    while (to < last && !busy[to]) seen += others[to++];
    if (to - from >= BREAK_TICKS && seen / (to - from) < (BREAK_CASTS * total) / last) out.fill(1, from, to);
    from = to;
  }
  breaks.set(m, out);
  return out;
}

export function healerMetrics(m: FightModel, id: number): HealerMetrics {
  const spec = m.healers.get(id) ?? m.minorHealers.get(id);
  if (!spec) throw new BadRequest(`${m.name(id)} isn't one of this fight's healers`);
  const { T0, T1, durationSec: dur } = m;
  const mine = m.healing.filter((e) => e.sourceID === id);
  const { answers, savers, casts } = healsByTarget(m);
  const log = casts.get(id) ?? new CastLog([]);
  const mc = log.casts;
  const talents = m.data.combatants.find((c) => c.sourceID === id);
  const bolts = laterBolts(mc);
  const penanceCost = 1 - 0.05 * talentRank(talents?.talentsString ?? '', IMPROVED_HEALING);
  const costOf = (e: LogEvent) => {
    if (e.type !== 'cast' || e.resourceActor !== 1) return 0;
    if (e.ability?.name === 'Penance') return bolts.has(e) ? 0 : Math.round((PENANCE_MANA[rankOf(e.ability.guid) - 1] ?? 0) * penanceCost);
    return manaOf(e)?.cost ?? 0;
  };
  const effective = mine.reduce((s, e) => s + (e.amount ?? 0), 0);
  const absorbed = mine.filter((e) => e.type === 'absorbed').reduce((s, e) => s + (e.amount ?? 0), 0);
  const overhealTotal = mine.filter((e) => e.type === 'heal').reduce((s, e) => s + (e.overheal ?? 0), 0);

  // Assignment
  const byTarget = new Map<number, number>();
  for (const e of mine) if (e.targetID !== undefined) byTarget.set(e.targetID, (byTarget.get(e.targetID) ?? 0) + (e.amount ?? 0));
  const shareOn = (ids: Iterable<number>) => {
    let s = 0;
    for (const t of ids) s += byTarget.get(t) ?? 0;
    return effective ? s / effective : 0;
  };
  const tankShare = shareOn(m.tanks);
  const role: HealerRole = tankShare >= 0.5 ? 'tank' : tankShare >= 0.25 ? 'mixed' : 'raid';
  const assigned = new Set<number>(
    role === 'tank' ? m.tanks : role === 'raid' ? m.players.keys() : [...m.tanks, ...[...byTarget].filter(([, v]) => v > 0.08 * effective).map(([t]) => t)],
  );
  const topTargets = [...byTarget]
    .filter(([t]) => m.players.has(t))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([t, v]) => ({ name: m.name(t), icon: m.icon(t), share: effective ? v / effective : 0 }));

  // Mana: the healer's own mana rides on their casts and on heals they're the source of.
  const own = [...mc, ...mine]
    .filter((e) => e.resourceActor === 1)
    .map((e) => ({ t: e.timestamp, mana: manaOf(e) }))
    .filter((x): x is { t: number; mana: NonNullable<ReturnType<typeof manaOf>> } => !!x.mana)
    .sort((a, b) => a.t - b.t);
  const manaAt = (t: number) => {
    let v: number | undefined;
    for (const x of own) {
      if (x.t > t) break;
      v = x.mana.current;
    }
    return v ?? own[0]?.mana.current;
  };
  const free = FREE_MANA_BOSSES.has(m.data.fight.boss);
  let mana: HealerMetrics['mana'];
  if (own.length) {
    const max = Math.max(...own.map((x) => x.mana.max));
    const spent = mc.reduce((s, e) => s + costOf(e), 0);
    // Mana on spells that never heal (dispels, totems, damage) isn't part of how well they healed for their mana.
    const heals = new Set([...HOTS, ...SHIELDS, ...AUTO_HEALS, ...mine.map((e) => e.ability?.name)]);
    const other = new Map<string, number>();
    for (const e of mc) {
      const cost = e.ability && !heals.has(e.ability.name) ? costOf(e) : 0;
      if (cost) other.set(e.ability!.name, (other.get(e.ability!.name) ?? 0) + cost);
    }
    const otherSpent = [...other.values()].reduce((s, v) => s + v, 0);
    let below10 = 0;
    for (let i = 1; i < own.length; i++) if (own[i - 1].mana.current / max < 0.1) below10 += own[i].t - own[i - 1].t;
    const curve: { t: number; pct: number }[] = [];
    const step = Math.max(2, Math.round(dur / 120));
    for (let s = 0; s <= dur; s += step) curve.push({ t: s, pct: (manaAt(T0 + s * 1000) ?? 0) / max });
    mana = {
      max,
      spent,
      curve,
      lowest: Math.min(...own.map((x) => x.mana.current)) / max,
      end: own[own.length - 1].mana.current / max,
      secBelow10: Math.round(below10 / 1000),
      ...(free ? { free } : { healPerMana: spent > otherSpent ? effective / (spent - otherSpent) : 0 }),
      other: otherSpent,
      otherSpells: [...other].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount),
    };
  }
  const manaPctAt = (t: number) => (mana && manaAt(t) !== undefined ? manaAt(t)! / mana.max : undefined);
  const gained = new Map<string, number>();
  let manaWasted = 0;
  for (const e of m.resources) {
    if (e.targetID !== id || e.resourceChangeType !== 0 || !e.ability) continue;
    gained.set(e.ability.name, (gained.get(e.ability.name) ?? 0) + (e.resourceChange ?? 0) - (e.waste ?? 0));
    manaWasted += e.waste ?? 0;
  }
  const innervated = free ? 0 : innervateMana(m, id, own.map((x) => ({ t: x.t, mana: x.mana.current })), mc.map((e) => ({ t: e.timestamp, cost: costOf(e) })));
  if (innervated) gained.set('Innervate', innervated);

  // Cooldowns used, and the ones others put on the healer.
  const cooldowns: HealerMetrics['cooldowns'] = mc
    .filter((e) => e.type === 'cast' && e.ability && HEALER_COOLDOWNS[e.ability.name])
    .map((e) => ({
      name: HEALER_COOLDOWNS[e.ability!.name],
      icon: e.ability!.abilityIcon,
      atSec: Math.round((e.timestamp - T0) / 1000),
      manaPct: manaPctAt(e.timestamp - 1),
      ...(GIVEN.has(e.ability!.name) && e.targetID !== undefined && e.targetID !== id && m.players.has(e.targetID) ? { to: m.name(e.targetID) } : {}),
    }));
  for (const e of m.buffs) {
    const n = e.ability?.name;
    if (e.targetID === id && e.type === 'applybuff' && n && GIVEN.has(n) && e.sourceID !== id) {
      cooldowns.push({ name: n, icon: e.ability!.abilityIcon, atSec: Math.round((e.timestamp - T0) / 1000), manaPct: manaPctAt(e.timestamp), from: m.name(e.sourceID) });
    }
  }
  cooldowns.sort((a, b) => a.atSec - b.atSec);

  // Spells, by name: PoM / Earth Shield / Lifebloom heal under other IDs than the cast.
  const spells = new Map<string, HealerSpellRow & { byRank: Map<number, HealerRankRow> }>();
  const spell = (e: LogEvent) => {
    const n = e.ability!.name;
    let r = spells.get(n);
    if (!r) spells.set(n, (r = { name: n, icon: e.ability!.abilityIcon, casts: 0, mana: 0, effective: 0, overheal: 0, hits: 0, byRank: new Map() }));
    return r;
  };
  const ofRank = (r: { byRank: Map<number, HealerRankRow> }, e: LogEvent) => {
    const rank = rankOf(e.ability!.guid);
    if (!rank) return undefined;
    let row = r.byRank.get(rank);
    if (!row) r.byRank.set(rank, (row = { rank, casts: 0, mana: 0, effective: 0, overheal: 0 }));
    return row;
  };
  for (const e of mc) {
    if (e.type !== 'cast' || !e.ability || bolts.has(e)) continue;
    const r = spell(e);
    for (const x of [r, ofRank(r, e)]) {
      if (!x) continue;
      x.casts++;
      x.mana += costOf(e);
    }
  }
  for (const e of mine) {
    if (!e.ability) continue;
    const r = spell(e);
    for (const x of [r, ofRank(r, e)]) {
      if (!x) continue;
      x.effective += e.amount ?? 0;
      x.overheal += e.overheal ?? 0;
    }
    r.hits++;
  }
  const spellRows = [...spells.values()]
    .filter((r) => r.effective || r.casts)
    .sort((a, b) => b.effective - a.effective || b.casts - a.casts)
    .map(({ byRank, ...r }) => {
      // Cast ranks only: a rank that just healed was cast before the pull.
      const ranks = [...byRank.values()].filter((x) => x.casts).sort((a, b) => b.rank - a.rank);
      return ranks.length > 1 ? { ...r, ranks } : r;
    });

  // Cancels and tank preheals, from the cast pairs (cast start -> finished cast).
  const begins = mc.filter((e) => e.type === 'begincast');
  const cancels: { lost: number; topped: boolean }[] = [];
  const preheal: number[] = [];
  const reactive: number[] = [];
  let lastDirectTarget: number | undefined;
  let castsClean = 0;
  let castsWithOverheal = 0;
  for (let i = 0; i < mc.length; i++) {
    const e = mc[i];
    if (e.type === 'cast' && e.targetID !== undefined && m.players.has(e.targetID) && !HOTS.has(e.ability?.name ?? '')) lastDirectTarget = e.targetID;
    if (e.type !== 'begincast') continue;
    const { j, end } = log.finishOf(i);
    if (j === undefined) {
      // A cast start has no target; guess the last direct heal's target, and whether it was topped.
      cancels.push({ lost: (end - e.timestamp) / 1000, topped: lastDirectTarget !== undefined && m.hpAt(lastDirectTarget, end) >= 95 });
      continue;
    }
    const next = mc[j];
    const tgt = next.targetID;
    if (tgt === undefined || !m.players.has(tgt)) continue;
    const land = mine.find((x) => x.type === 'heal' && !x.tick && x.targetID === tgt && x.timestamp >= next.timestamp && x.timestamp < next.timestamp + 400);
    if (!land) continue;
    const size = (land.amount ?? 0) + (land.overheal ?? 0);
    if (land.overheal) castsWithOverheal++;
    else castsClean++;
    if (m.tanks.includes(tgt) && size) (m.hpAt(tgt, e.timestamp) >= 90 ? preheal : reactive).push((land.amount ?? 0) / size);
  }

  // Overheal by cause. A heal is judged by the gap when the healer committed: cast start for
  // cast-time spells, just before landing for instants.
  let ownChoice = 0;
  let othersFilled = 0;
  let bounces = 0;
  for (const x of mine) {
    if (x.type !== 'heal' || x.tick || !x.overheal || x.targetID === undefined) continue;
    const name = x.ability?.name ?? '';
    // Procs and auto heals fire on their own: their overheal is nobody's choice.
    if (AUTO_HEALS.has(name)) continue;
    if (name === 'Chain Heal') {
      const c = log.behind(name, x.timestamp, undefined)?.cast;
      if (c && c.targetID !== x.targetID) {
        bounces += x.overheal;
        continue;
      }
    }
    // A pet's health isn't followed, so nothing says whether the gap was there.
    if (!m.players.has(x.targetID)) {
      othersFilled += x.overheal;
      continue;
    }
    const tDecide = log.behind(name, x.timestamp, x.targetID)?.start ?? x.timestamp - 1;
    const gap = ((100 - m.hpAt(x.targetID, tDecide)) / 100) * m.maxHp(x.targetID).value;
    const size = (x.amount ?? 0) + x.overheal;
    const own = Math.min(x.overheal, Math.max(0, size - gap));
    ownChoice += own;
    othersFilled += x.overheal - own;
  }
  // Heals over time by the same measure, over their whole run: what one had in it beyond what was missing when it was
  // cast. Wild Growth picks its own targets, so its ticks are nobody's choice.
  const hotOver = hotChoice(m, id, log);
  ownChoice += hotOver;
  const tickOver = mine.reduce((s, e) => s + (e.tick ? (e.overheal ?? 0) : 0), 0) - hotOver;
  const procOver = mine.reduce((s, e) => s + (!e.tick && AUTO_HEALS.has(e.ability?.name ?? '') ? (e.overheal ?? 0) : 0), 0);
  const ov = overhealTotal || 1;

  // Reaction: assigned targets dropping below 50% -> this healer's first chosen heal, shield or heal over time on them.
  // One already on its way at the drop answers it, but says nothing about how fast they reacted.
  const rts: number[] = [];
  let drops = 0;
  let answered = 0;
  let first = 0;
  for (const d of m.drops(REACTION_PCT)) {
    if (!assigned.has(d.id) || !m.alive(d.id, d.t) || !m.alive(id, d.t)) continue;
    drops++;
    const after = (answers.get(d.id) ?? []).filter((x) => x.t > d.t + SAME_TICK_MS && x.t < d.t + ANSWER_MS);
    const mineAfter = after.find((x) => x.source === id);
    if (mineAfter) answered++;
    if (mineAfter && mineAfter.chosen > d.t + SAME_TICK_MS) rts.push((mineAfter.t - d.t) / 1000);
    if (after[0]?.source === id) first++;
  }

  // Saves: someone below 25% pulled back by this healer (a heal or shield of 10%+ of their HP)
  // within 3 s, who then lived 5 s more.
  let saves = 0;
  for (const d of m.drops(SAVE_PCT)) {
    if (!m.livedOn(d.id, d.t, 5000)) continue;
    const big = 0.1 * m.maxHp(d.id).value;
    const h = (savers.get(d.id) ?? []).find((x) => x.timestamp >= d.t && x.timestamp < d.t + 3000 && (x.amount ?? 0) > big);
    if (h?.sourceID === id) saves++;
  }

  // Activity and idle time, without the breaks the fight gives the whole raid.
  const ticks = Math.floor(dur * 10);
  const busy = castingTicks(m, log);
  const stopped = breakTicks(m);
  let breakTime = 0;
  let aliveTicks = 0;
  let busyTicks = 0;
  let need = 0;
  let idle = 0;
  const watch = [...assigned].filter((p) => m.hasHp(p));
  for (let k = 0; k < ticks; k++) {
    const t = T0 + k * 100;
    if (!m.alive(id, t)) continue;
    if (stopped[k]) {
      breakTime++;
      continue;
    }
    aliveTicks++;
    if (busy[k]) busyTicks++;
    if (watch.some((p) => m.alive(p, t) && m.hpAt(p, t) < NEEDED_PCT)) {
      need++;
      if (!busy[k]) idle++;
    }
  }

  const dead = m.deadSec(id);
  // Without the talents, or with some the table doesn't know, nothing is ruled out.
  const untalented =
    talents?.talentsString && !talents.unknownTalents?.length
      ? Object.entries(COOLDOWN_TALENTS[spec.className] ?? {}).filter(([, at]) => !talentRank(talents.talentsString!, at!)).map(([name]) => name)
      : [];

  // Upkeep of the spec's buffs/HoTs on others.
  const upkeep: HealerUpkeep[] = [];
  for (const buff of spec.upkeep) {
    const up = new Map<number, number>();
    const open = new Map<number, number>();
    const seen = new Set<number>();
    let icon: string | undefined;
    for (const e of m.buffs) {
      if (e.sourceID !== id || e.ability?.name !== buff || e.targetID === undefined || !m.players.has(e.targetID)) continue;
      icon ??= e.ability.abilityIcon;
      // First seen running out or refreshed: it was up from before the pull.
      if ((e.type === 'removebuff' || e.type === 'refreshbuff') && !seen.has(e.targetID)) open.set(e.targetID, T0);
      seen.add(e.targetID);
      if (e.type === 'applybuff') open.set(e.targetID, e.timestamp);
      // Refreshed after the log lost sight of it: up again from here at the latest.
      else if (e.type === 'refreshbuff') open.set(e.targetID, open.get(e.targetID) ?? e.timestamp);
      else if (e.type === 'removebuff' && open.has(e.targetID)) {
        up.set(e.targetID, (up.get(e.targetID) ?? 0) + e.timestamp - open.get(e.targetID)!);
        open.delete(e.targetID);
      }
    }
    for (const [t, from] of open) up.set(t, (up.get(t) ?? 0) + T1 - from);
    if (!up.size) continue;
    const [main, ms] = [...up].sort((a, b) => b[1] - a[1])[0];
    const row: HealerUpkeep = { name: buff, icon, target: m.name(main), uptime: ms / (T1 - T0), targets: up.size, average: [...up.values()].reduce((s, v) => s + v, 0) / Math.max(1, T1 - T0 - dead * 1000) };
    if (buff === 'Lifebloom') row.stack3 = stack3Uptime(m, id, main);
    upkeep.push(row);
  }

  return {
    source: id,
    name: m.name(id),
    durationSec: dur,
    ...(dead > 0 ? { deadSec: dead } : {}),
    ...(m.alive(id, T1) ? {} : { deadAtEnd: true }),
    icon: spec.icon,
    specLabel: spec.label,
    hps: dur ? effective / dur : 0,
    effective,
    absorbed,
    overhealPct: effective - absorbed + overhealTotal ? overhealTotal / (effective - absorbed + overhealTotal) : 0,
    shareOfRaid: m.raidEffective ? effective / m.raidEffective : 0,
    ghostSec: ghostSec(m, id),
    carrionSwarmSec: carrionSwarmSec(m, id),
    role,
    tankShare,
    tankShareIcon: shareOn(m.tankSpecs),
    topTargets,
    mana,
    manaGained: [...gained].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount),
    manaWasted,
    cooldowns,
    ...(untalented.length ? { untalented } : {}),
    spells: spellRows,
    overheal: {
      ownChoice: ownChoice / ov,
      othersFilled: othersFilled / ov,
      chainHealBounces: bounces / ov,
      hotTicks: tickOver / ov,
      procHeals: procOver / ov,
    },
    castsClean,
    castsWithOverheal,
    cancels: {
      count: cancels.length,
      started: begins.length,
      secLost: cancels.reduce((s, c) => s + c.lost, 0),
      likelyTopped: cancels.filter((c) => c.topped).length,
    },
    tankPreheal:
      preheal.length || reactive.length
        ? {
            preheals: preheal.length,
            reactive: reactive.length,
            prehealEffective: preheal.length ? preheal.reduce((s, v) => s + v, 0) / preheal.length : undefined,
            reactiveEffective: reactive.length ? reactive.reduce((s, v) => s + v, 0) / reactive.length : undefined,
          }
        : undefined,
    reaction: { drops, answered, timed: rts.length, medianSec: rts.length ? median(rts) : undefined, firstResponder: drops ? first / drops : undefined },
    saves,
    activity: aliveTicks ? busyTicks / aliveTicks : 0,
    idleWhileNeeded: { sec: idle / 10, ofSec: need / 10 },
    ...(breakTime ? { breakSec: breakTime / 10 } : {}),
    upkeep,
    dispels: mc.filter((e) => e.type === 'cast' && DISPELS.has(e.ability?.name ?? '')).length,
    context: { raidHealers: m.healers.size, raidDtps: m.raidDtps, healPerRaidDamage: m.raidDtps * dur ? effective / (m.raidDtps * dur) : 0 },
  };
}

/**
 * The mana Innervate gave a healer. The log shows the buff but no mana from it, so it's what the mana bar did while it was
 * up (less what they spent and got from elsewhere) beyond what it does the rest of the kill.
 */
function innervateMana(m: FightModel, id: number, bar: { t: number; mana: number }[], casts: { t: number; cost: number }[]) {
  const windows: [number, number][] = [];
  let since: number | undefined;
  for (const e of m.buffs) {
    if (e.targetID !== id || e.ability?.name !== 'Innervate') continue;
    if (e.type === 'removebuff') {
      // Two at once (from two druids) end one after the other.
      if (since === undefined && windows.length) windows[windows.length - 1][1] = e.timestamp;
      else windows.push([since ?? m.T0, e.timestamp]);
      since = undefined;
    } else since ??= e.timestamp;
  }
  if (since !== undefined) windows.push([since, Math.min(m.T1, since + INNERVATE_MS)]);
  if (!windows.length || bar.length < 2) return 0;
  // A cast's logged mana is from before its cost.
  const restored = (from: { t: number; mana: number }, to: { t: number; mana: number }) =>
    to.mana -
    from.mana +
    casts.reduce((s, c) => s + (c.t >= from.t && c.t < to.t ? c.cost : 0), 0) -
    m.resources.reduce((s, e) => s + (e.targetID === id && e.resourceChangeType === 0 && e.timestamp > from.t && e.timestamp <= to.t ? (e.resourceChange ?? 0) - (e.waste ?? 0) : 0), 0);
  let during = 0;
  let ms = 0;
  for (const [a, b] of windows) {
    const from = bar.findLast((x) => x.t <= a) ?? bar[0];
    const to = bar.find((x) => x.t >= b) ?? bar[bar.length - 1];
    if (to.t <= from.t) continue;
    during += restored(from, to);
    ms += to.t - from.t;
  }
  const [first, end] = [bar[0], bar[bar.length - 1]];
  const rest = end.t - first.t - ms;
  const usual = rest > 0 ? Math.max(0, (restored(first, end) - during) / rest) : 0;
  return Math.max(0, Math.round(during - usual * ms));
}

/**
 * Overheal from this healer's heals over time that was their own choice: for each one cast on someone, how much more it
 * had in it than was missing when it landed, up to what its ticks overhealed.
 */
function hotChoice(m: FightModel, id: number, log: CastLog) {
  // Each target's heals over time in turn: what was missing at the cast, and what the ticks came to.
  const running = new Map<string, { gap: number; size: number; over: number }>();
  let own = 0;
  const close = (key: string) => {
    const h = running.get(key);
    if (h) own += Math.min(h.over, Math.max(0, h.size - h.gap));
    running.delete(key);
  };
  const cast = m.buffs.filter((e) => e.sourceID === id && (e.type === 'applybuff' || e.type === 'refreshbuff') && AIMED_HOTS.has(e.ability?.name ?? ''));
  const ticks = m.healing.filter((e) => e.sourceID === id && e.tick && AIMED_HOTS.has(e.ability?.name ?? ''));
  for (const e of [...cast, ...ticks].sort((a, b) => a.timestamp - b.timestamp)) {
    if (e.targetID === undefined || !m.players.has(e.targetID)) continue;
    const name = e.ability!.name;
    const key = `${name}:${e.targetID}`;
    if (e.tick) {
      const h = running.get(key);
      if (h) (h.size += (e.amount ?? 0) + (e.overheal ?? 0)), (h.over += e.overheal ?? 0);
      continue;
    }
    close(key);
    if (log.behind(name, e.timestamp, e.targetID)) running.set(key, { gap: ((100 - m.hpAt(e.targetID, e.timestamp)) / 100) * m.maxHp(e.targetID).value, size: 0, over: 0 });
  }
  for (const key of [...running.keys()]) close(key);
  return own;
}

/** Seconds as Teron's ghost: up to 60 after Shadow of Death runs out, until the fight ends. */
function ghostSec(m: FightModel, id: number) {
  let sec = 0;
  for (const e of m.data.debuffs?.shadowOfDeath ?? []) {
    if (e.targetID === id && e.type === 'removedebuff') sec += Math.max(0, Math.min(m.T1, e.timestamp + 60_000) - e.timestamp) / 1000;
  }
  return sec;
}

/** Seconds under Carrion Swarm (undefined off Anetheron). A new hit refreshes it, so one stretch can outlast 20 s. */
function carrionSwarmSec(m: FightModel, id: number) {
  const swarm = m.data.debuffs?.carrionSwarm;
  if (!swarm) return undefined;
  // It stops counting when they die (for good): it isn't why they healed less after that.
  const end = m.alive(id, m.T1) ? m.T1 : (m.deaths().findLast((d) => d.id === id)?.t ?? m.T1);
  let ms = 0;
  let since: number | undefined;
  for (const e of swarm) {
    if (e.targetID !== id) continue;
    if (e.type === 'removedebuff') {
      ms += Math.max(0, Math.min(e.timestamp, end) - (since ?? m.T0));
      since = undefined;
    } else since ??= e.timestamp;
  }
  if (since !== undefined) ms += Math.max(0, end - since);
  return ms / 1000;
}

/** Never under this, and a healer had mana to spare: no potion was missed. */
const RAN_LOW = 0.4;
export const ranLow = (h: Pick<HealerMetrics, 'mana'>) => !!h.mana && !h.mana.free && h.mana.lowest < RAN_LOW;

// Overheal from the healer's own choices, as a share of all healing they put out (shared: the
// healer score in the browser needs it too).
export { ownOverheal } from '../../../shared/healerScore.ts';

/** Share of the fight a healer's Lifebloom sat at 3 stacks on one target. */
function stack3Uptime(m: FightModel, id: number, target: number) {
  let stacks = 0;
  let since: number | undefined;
  let total = 0;
  for (const e of m.buffs) {
    if (e.sourceID !== id || e.targetID !== target || e.ability?.name !== 'Lifebloom') continue;
    if (e.type === 'applybuff') stacks = 1;
    else if (e.type === 'applybuffstack') stacks = e.stack ?? stacks + 1;
    else if (e.type === 'removebuffstack') stacks = e.stack ?? stacks - 1;
    else if (e.type === 'removebuff') stacks = 0;
    if (stacks >= 3 && since === undefined) since = e.timestamp;
    if (stacks < 3 && since !== undefined) {
      total += e.timestamp - since;
      since = undefined;
    }
  }
  if (since !== undefined) total += m.T1 - since;
  return total / (m.T1 - m.T0);
}

/** The analysed player's own death on the kill, as `{ died }` (the model already leaves out a hunter's Feign Death). */
export function ownDeath(m: FightModel, id: number): { died?: OwnDeath } {
  const died = ownDeathOf(
    m.deaths().filter((d) => d.id === id).map((d) => d.t),
    m.casts.filter((e) => e.sourceID === id).map((e) => e.timestamp),
    m.data.fight.start_time,
    m.data.fight.end_time,
    { spiritOfRedemption: m.icon(id).startsWith('Priest') },
  );
  return died ? { died } : {};
}

/** Each death: how it happened, whether there was time to save them, and what the healers did. */
export function healerDeaths(m: FightModel): HealerDeath[] {
  // Boss abilities on a timer: group hits within 1.5 s, check the spacing is regular.
  const hits = new Map<string, number[]>();
  for (const e of m.damage) {
    // Melee swings are regular by nature (and not always ability 1), so they never count.
    if (e.targetID === undefined || !m.players.has(e.targetID) || e.sourceIsFriendly || e.tick || !e.ability || e.ability.name === 'Melee') continue;
    const ts = hits.get(e.ability.name) ?? [];
    if (!ts.length || e.timestamp - ts[ts.length - 1] > 1500) ts.push(e.timestamp);
    hits.set(e.ability.name, ts);
  }
  const periodic = (name: string) => {
    const ts = hits.get(name) ?? [];
    if (ts.length < 3) return undefined;
    const iv = ts.slice(1).map((t, i) => t - ts[i]);
    const mean = iv.reduce((s, v) => s + v, 0) / iv.length;
    const sd = Math.sqrt(iv.reduce((s, v) => s + (v - mean) ** 2, 0) / iv.length);
    return mean && sd / mean < 0.3 ? Math.round(mean / 100) / 10 : undefined;
  };

  return m.deaths().map(({ id, t }) => {
    const last = m.damage.findLast((e) => e.targetID === id && e.timestamp <= t + 50);
    const before = m.hpAt(id, (last?.timestamp ?? t) - 1);
    const points = m.hpPoints(id, t - 8000, t);
    // Time from the first reading under 50% (after the last one at 50%+) to the death; 0 when
    // the killing blow came straight from 50%+. Under 50% for all 8 s: at least that long.
    let secBelow50: number | undefined;
    for (let i = points.length - 1; i >= 0; i--) {
      if (points[i][1] >= 50) {
        const firstBelow = points.slice(i + 1).find((p) => p[1] < 50 && p[0] < t);
        secBelow50 = firstBelow ? (t - firstBelow[0]) / 1000 : 0;
        break;
      }
    }
    if (secBelow50 === undefined && points.length && points[0][0] < t) secBelow50 = (t - points[0][0]) / 1000;
    const kind: HealerDeath['kind'] = before >= 60 && (secBelow50 ?? 0) < 1.5 ? 'burst' : (secBelow50 ?? 0) < 2 ? 'fast' : 'window';
    const dmg = new Map<string, number>();
    for (const e of m.damage) {
      if (e.targetID === id && e.timestamp >= t - 5000 && e.timestamp <= t && e.ability) {
        dmg.set(e.ability.name, (dmg.get(e.ability.name) ?? 0) + (e.amount ?? 0) + (e.absorbed ?? 0));
      }
    }
    const from = t - (secBelow50 ?? 2) * 1000 - 500;
    const killedBy = last?.ability?.name ?? 'Unknown';
    return {
      player: m.name(id),
      icon: m.icon(id),
      atSec: Math.round((t - m.T0) / 1000),
      killedBy,
      kind,
      secBelow50,
      periodicSec: periodic(killedBy),
      damage5s: [...dmg].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount).slice(0, 3),
      hp: points.slice(-6).map(([pt, v]) => [Math.round((pt - t) / 100) / 10, v] as [number, number]),
      healers: [...m.healers.keys()].map((h) => ({
        name: m.name(h),
        ...(h !== id && !m.alive(h, t) ? { dead: true } : {}),
        casts: m.casts
          .filter((e) => e.sourceID === h && e.type === 'cast' && e.timestamp >= from && e.timestamp <= t)
          .slice(-3)
          // A cast without a target (Nature's Swiftness, Blessed Water) is just its name.
          .map((e) => (e.targetID === undefined || e.targetID < 0 ? (e.ability?.name ?? '?') : `${e.ability?.name ?? '?'} → ${m.name(e.targetID)}`)),
      })),
    };
  });
}

/** Every healer's metrics and the deaths for one fight. */
export function healerFightSummary(m: FightModel): HealerFightSummary {
  return {
    fight: m.data.fight.id,
    encounter: { id: m.data.fight.boss, name: m.data.fight.name },
    durationSec: m.durationSec,
    tanks: m.tanks.map((t) => ({ name: m.name(t), icon: m.icon(t) })),
    raid: { effective: m.raidEffective, hps: m.durationSec ? m.raidEffective / m.durationSec : 0, dtps: m.raidDtps, healers: m.healers.size },
    healers: [...m.healers.keys()].map((h) => healerMetrics(m, h)),
    deaths: healerDeaths(m),
  };
}
