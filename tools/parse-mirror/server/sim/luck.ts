// How much of a parse was RNG? Compares a player's actual crits, avoided attacks
// (miss/dodge/parry/full resist) and, for spells, partial resists per ability with what the sim
// expects for that exact setup, and turns the difference into DPS. Positive = lucky.
// This is the direct part (the damage of the extra crits themselves); scenarios.ts adds the
// knock-on effects and proc luck by re-running the sim as if it had rolled like the player.
import type { LuckSummary } from '../../shared/types.ts';
import type { AbilityOutcome, PlayerFightRaw } from '../analysis/collect.ts';
import { consumableById } from '../data/consumes.ts';
import { itemInfo, spellName } from '../data/db.ts';
import type { SimPlayerMetrics } from './runner.ts';

export interface SimRates {
  /** All damage (DoT ticks included), and casts: the most any one of the ability's actions had (main- and off-hand hits both count the cast). Totals over all iterations. */
  damage: number;
  casts: number;
  /** DoT ticks, crits included: what the log counts as hits of a bleed it shows without casts (Deep Wound). */
  ticks: number;
  /** DoT ticks that crit (Forever's DoTs crit), and the damage of normal and crit ticks, for the tick crit multiplier. */
  critTicks: number;
  normalTickDmg: number;
  critTickDmg: number;
  landed: number;
  crits: number;
  avoided: number;
  /** Direct hits only: damage done by resisted and unresisted hits, and how many of each. */
  resistedDmg: number;
  resistedHits: number;
  unresistedDmg: number;
  unresistedHits: number;
  /** Direct damage of normal hits and of crits (crits' count is `crits`), for the crit multiplier. */
  normalDmg: number;
  normalHits: number;
  critDmg: number;
}

/** How much more a crit does than a normal hit in the sim (talents included), if it had both. */
function simCritMultiplier(r: SimRates): number | undefined {
  return r.crits && r.normalHits && r.normalDmg && r.critDmg ? r.critDmg / r.crits / (r.normalDmg / r.normalHits) : undefined;
}

/** The same for DoT ticks. */
function simTickCritMultiplier(r: SimRates): number | undefined {
  const normalTicks = r.ticks - r.critTicks;
  return r.critTicks && normalTicks && r.normalTickDmg && r.critTickDmg ? r.critTickDmg / r.critTicks / (r.normalTickDmg / normalTicks) : undefined;
}

/** Share of the damage partial resists took off direct hits, 0..1. */
function simResistShare(r: SimRates): number {
  if (!r.resistedHits || !r.unresistedHits) return 0;
  // Resists and crits are rolled independently, so the averages compare like for like.
  const lostPerHit = r.unresistedDmg / r.unresistedHits - r.resistedDmg / r.resistedHits;
  const lost = lostPerHit * r.resistedHits;
  return lost / (r.resistedDmg + r.unresistedDmg + lost);
}

/**
 * Damage the sim books under an item ID that isn't gear (so not in the item list), by the log's name: the spell a bomb or
 * scroll casts (Scroll of Greater Cryoblast's Greater Cryoblast).
 */
const itemSpell = (id: number) => {
  const spell = consumableById(id)?.buffs?.[0];
  return spell ? spellName(spell, '') || undefined : undefined;
};

/**
 * Sim actions reported under another spell than the log's: Flametongue Totem's hit is the totem's summon (16387,
 * tagged 1) in the sim and "Flametongue Attack" (16368) in the log.
 */
const SIM_ACTION_NAMES: Record<number, string> = { 16387: 'Flametongue Attack' };

/**
 * The sim's abilities by the names the log uses, with their totals over all iterations.
 * `allDamage` (Play by ability) also names what the luck analysis leaves out: other white attack tags, and item
 * actions (sappers), by the item's name. WoW Forever's Windfury Totem hit is its own spell (10610) on both sides.
 */
export function simRatesByName(player: SimPlayerMetrics, allDamage = false): Map<string, SimRates> {
  const rates = new Map<string, SimRates>();
  // Pets' and guardians' abilities are "Pet: <name>", like the log side (see collect.ts).
  const actions = [
    ...player.actions.map((a) => ({ a, prefix: '' })),
    ...(player.pets ?? []).flatMap((p) => p.actions.map((a) => ({ a, prefix: 'Pet: ' }))),
  ];
  for (const { a, prefix } of actions) {
    const isWhite = a.id.otherId === 'OtherActionAttack';
    // White MH/OH swings (tags 14 and 15 in the Forever sim) are "Melee" in the log; skip other attack tags here.
    if (isWhite && a.id.tag !== 14 && a.id.tag !== 15 && !allDamage) continue;
    // The ranged auto attack (bow, gun) is "Auto Shot" in the log.
    const item = allDamage && !a.id.spellId && a.id.itemId ? (itemSpell(a.id.itemId) ?? itemInfo(a.id.itemId)?.n) : undefined;
    const base = isWhite ? 'Melee' : a.id.otherId === 'OtherActionShoot' ? 'Auto Shot' : (item ?? SIM_ACTION_NAMES[a.id.spellId ?? -1] ?? spellName(a.id.spellId ?? a.id.itemId ?? -1, ''));
    if (!base) continue;
    const name = prefix + base;
    const r = rates.get(name) ?? { damage: 0, casts: 0, ticks: 0, critTicks: 0, normalTickDmg: 0, critTickDmg: 0, landed: 0, crits: 0, avoided: 0, resistedDmg: 0, resistedHits: 0, unresistedDmg: 0, unresistedHits: 0, normalDmg: 0, normalHits: 0, critDmg: 0 };
    // White swings have no casts to compare (Windfury Totem's extra swings count some); Auto Shot's shots do.
    if (!isWhite) r.casts = Math.max(r.casts, a.targets.reduce((s, t) => s + (t.casts ?? 0), 0));
    for (const t of a.targets) {
      r.damage += t.damage ?? 0;
      // The sim counts normal and crit ticks apart; the log's tick count has both.
      r.ticks += (t.ticks ?? 0) + (t.critTicks ?? 0);
      r.critTicks += t.critTicks ?? 0;
      r.critTickDmg += t.critTickDamage ?? 0;
      r.normalTickDmg += (t.tickDamage ?? 0) - (t.critTickDamage ?? 0);
      // WoWSims "hits" excludes crits and glancing blows; resisted hits are a subset of hits/crits.
      r.landed += (t.hits ?? 0) + (t.crits ?? 0) + (t.glances ?? 0);
      r.crits += t.crits ?? 0;
      r.avoided += (t.misses ?? 0) + (t.dodges ?? 0) + (t.parries ?? 0);
      const resistedDirect = (t.resistedDamage ?? 0) - (t.resistedTickDamage ?? 0);
      const resistedHits = (t.resistedHits ?? 0) + (t.resistedCrits ?? 0);
      r.resistedDmg += resistedDirect;
      r.resistedHits += resistedHits;
      r.unresistedDmg += (t.damage ?? 0) - (t.tickDamage ?? 0) - resistedDirect;
      r.unresistedHits += (t.hits ?? 0) + (t.crits ?? 0) - resistedHits;
      // Older sim builds don't send crit and glance damage; then there's no multiplier.
      // Crit damage includes crit ticks, which are tick damage too.
      if (t.critDamage !== undefined) {
        const directCrit = t.critDamage - (t.critTickDamage ?? 0);
        r.critDmg += directCrit;
        r.normalDmg += (t.damage ?? 0) - (t.tickDamage ?? 0) - directCrit - (t.glanceDamage ?? 0);
        r.normalHits += t.hits ?? 0;
      }
    }
    rates.set(name, r);
  }
  return rates;
}

/** Main- and off-hand hits of one ability (e.g. Whirlwind) are separate log entries; merge them. */
export function mergeByName(outcomes: AbilityOutcome[]): AbilityOutcome[] {
  const byName = new Map<string, AbilityOutcome>();
  for (const o of outcomes) {
    const m = byName.get(o.name);
    if (!m) {
      byName.set(o.name, { ...o, resists: o.resists && { ...o.resists } });
      continue;
    }
    // Averages weighted by hit counts (normal hits = landed - crits).
    const normals = (x: AbilityOutcome) => Math.max(0, x.landed - x.crits);
    const wAvg = (a: number, wa: number, b: number, wb: number) => (wa + wb ? (a * wa + b * wb) / (wa + wb) : 0);
    m.normalAvg = wAvg(m.normalAvg, normals(m), o.normalAvg, normals(o));
    m.critAvg = wAvg(m.critAvg, m.crits, o.critAvg, o.crits);
    m.total += o.total;
    m.landed += o.landed;
    m.crits += o.crits;
    m.avoided += o.avoided;
    if (o.ticks) m.ticks = (m.ticks ?? 0) + o.ticks;
    if (o.applications) m.applications = (m.applications ?? 0) + o.applications;
    if (o.tickRolls) {
      const a = m.tickRolls ?? { landed: 0, crits: 0, normalAvg: 0, critAvg: 0 };
      const b = o.tickRolls;
      m.tickRolls = {
        landed: a.landed + b.landed,
        crits: a.crits + b.crits,
        normalAvg: wAvg(a.normalAvg, a.landed - a.crits, b.normalAvg, b.landed - b.crits),
        critAvg: wAvg(a.critAvg, a.crits, b.critAvg, b.crits),
      };
    }
    if (o.resists) m.resists = { resisted: (m.resists?.resisted ?? 0) + o.resists.resisted, potential: (m.resists?.potential ?? 0) + o.resists.potential };
  }
  // Several pets or guardians can share an ability name ("Pet: Melee"); the sim merges them too.
  return [...byName.values()];
}

/** Landed-weighted crit and avoid rates (0..100) the sim got on the named abilities. */
export function simRollRates(sim: SimPlayerMetrics, names: string[]): { critPct: number; avoidPct: number } {
  const rates = simRatesByName(sim);
  let crits = 0;
  let avoided = 0;
  // Crit rating raises the crit chance of DoT ticks too, so they count in the crit rate.
  let critRolls = 0;
  // A DoT without direct hits can only miss its application: its casts are the attempts.
  let attempts = 0;
  for (const name of names) {
    const r = rates.get(name);
    if (!r) continue;
    crits += r.crits + r.critTicks;
    critRolls += r.landed + r.ticks;
    avoided += r.avoided;
    attempts += r.landed ? r.landed + r.avoided : Math.max(r.casts, r.avoided);
  }
  return { critPct: critRolls ? (crits / critRolls) * 100 : 0, avoidPct: attempts ? (avoided / attempts) * 100 : 0 };
}

export interface DirectLuck {
  summary: LuckSummary;
  /** The player's own abilities the comparison used (not pets'), for measuring the sim's rates on the same set. */
  names: string[];
  critDps: number;
  avoidDps: number;
}

export function computeLuck(raw: PlayerFightRaw, sim: SimPlayerMetrics): DirectLuck {
  const rates = simRatesByName(sim);
  const totalDamage = raw.outcomes.reduce((s, o) => s + o.total, 0) || 1;
  let critExcess = 0;
  let critVariance = 0;
  // Variance of the luck in damage, pets included: binomial counts times the damage per crit or hit.
  let critDmgVariance = 0;
  let avoidDmgVariance = 0;
  let critsActual = 0;
  let critsExpected = 0;
  let landedAll = 0;
  let avoidActual = 0;
  let avoidExpected = 0;
  let attemptsAll = 0;
  let resistedActual = 0;
  let resistedExpected = 0;
  let resistPotential = 0;
  let luckDamage = 0;
  let critDamage = 0;
  let avoidDamage = 0;
  const names: string[] = [];
  const abilities: LuckSummary['abilities'] = [];

  for (const o of mergeByName(raw.outcomes)) {
    const r = rates.get(o.name);
    // Only abilities that matter and that the sim also used. Direct hits roll crits and misses; in WoW Forever DoT
    // ticks roll crits too. A DoT's application can miss, but the log gives no count of applications on the boss to
    // set against the misses, so DoT misses aren't counted.
    const direct = !!r && r.landed >= 1 && o.landed >= 1;
    const tr = r && r.ticks >= 1 ? o.tickRolls : undefined;
    if (!r || (!direct && !tr?.landed) || o.total / totalDamage < 0.02) continue;
    // A DoT without direct hits: its casts on the boss are the attempts its misses count against.
    const dot = !direct && !!o.applications && r.casts > 0;
    const pCrit = direct ? r.crits / r.landed : 0;
    const pAvoid = direct ? r.avoided / (r.landed + r.avoided) : dot ? Math.min(1, r.avoided / r.casts) : 0;
    const landed = direct ? o.landed : 0;
    const attempts = direct ? o.landed + o.avoided : dot ? Math.max(o.applications!, o.avoided) : 0;
    const crits = direct ? o.crits : 0;
    const avoided = direct || dot ? o.avoided : 0;

    const expCrits = landed * pCrit;
    const expAvoid = attempts * pAvoid;
    // Damage per direct hit: the ability's total less its ticks.
    const tickDamage = tr ? tr.normalAvg * (tr.landed - tr.crits) + tr.critAvg * tr.crits : 0;
    const avgLanded = landed ? Math.max(0, o.total - tickDamage) / landed : 0;
    // Extra damage per extra crit: crit average minus normal average when the log has both,
    // otherwise the normal hit times the sim's crit bonus (double damage if the sim has none).
    const mult = simCritMultiplier(r) ?? 2;
    const normal = !direct ? 0 : o.normalAvg || (o.critAvg ? o.critAvg / mult : avgLanded / (1 + (o.crits / o.landed) * (mult - 1)));
    const perCrit = !direct ? 0 : o.critAvg && o.normalAvg ? o.critAvg - o.normalAvg : normal * (mult - 1);
    // DoT ticks: extra or missing crit ticks at the difference between a crit and a normal tick.
    const pTickCrit = tr ? r.critTicks / r.ticks : 0;
    const expTickCrits = tr ? tr.landed * pTickCrit : 0;
    const tickMult = simTickCritMultiplier(r) ?? simCritMultiplier(r) ?? 1.5;
    const perTickCrit = !tr ? 0 : tr.critAvg && tr.normalAvg ? tr.critAvg - tr.normalAvg : (tr.normalAvg || tr.critAvg / tickMult) * (tickMult - 1);
    const tickCrits = tr?.crits ?? 0;
    const tickLanded = tr?.landed ?? 0;
    const dmgFromCrits = (crits - expCrits) * perCrit + (tickCrits - expTickCrits) * perTickCrit;
    // A missed DoT costs the global cooldown that casts it again: one GCD of the player's damage.
    const perAvoid = direct ? avgLanded : dot ? raw.fight.simComparableDps * 1.5 : 0;
    const dmgFromAvoid = (expAvoid - avoided) * perAvoid;
    // Partial resists (spells): damage the sim expects resists to take off vs what they took.
    const resistShare = simResistShare(r);
    const expResisted = o.resists ? o.resists.potential * resistShare : 0;
    const dmgFromResists = o.resists ? expResisted - o.resists.resisted : 0;
    const dmgFromLuck = dmgFromCrits + dmgFromAvoid + dmgFromResists;
    const critRolls = landed + tickLanded;
    abilities.push({
      name: o.name,
      critPct: critRolls ? ((crits + tickCrits) / critRolls) * 100 : 0,
      expectedCritPct: critRolls ? ((expCrits + expTickCrits) / critRolls) * 100 : 0,
      avoidPct: attempts ? (avoided / attempts) * 100 : 0,
      expectedAvoidPct: pAvoid * 100,
      ...(o.resists?.potential
        ? { resistPct: (o.resists.resisted / o.resists.potential) * 100, expectedResistPct: resistShare * 100 }
        : {}),
      luckDps: dmgFromLuck / raw.fight.durationSec,
    });
    luckDamage += dmgFromLuck;
    critDmgVariance += landed * pCrit * (1 - pCrit) * perCrit ** 2 + tickLanded * pTickCrit * (1 - pTickCrit) * perTickCrit ** 2;
    avoidDmgVariance += attempts * pAvoid * (1 - pAvoid) * perAvoid ** 2;
    // A pet's rolls come from its own stats, so they count as luck but not towards the player's crit
    // and hit (which the knock-on sim re-rolls with the player's rating).
    if (o.pet) continue;

    critExcess += crits + tickCrits - expCrits - expTickCrits;
    critVariance += landed * pCrit * (1 - pCrit) + tickLanded * pTickCrit * (1 - pTickCrit);
    critsActual += crits + tickCrits;
    critsExpected += expCrits + expTickCrits;
    landedAll += critRolls;
    avoidActual += avoided;
    avoidExpected += expAvoid;
    attemptsAll += attempts;
    resistedActual += o.resists?.resisted ?? 0;
    resistedExpected += expResisted;
    resistPotential += o.resists?.potential ?? 0;
    critDamage += dmgFromCrits;
    avoidDamage += dmgFromAvoid;
    names.push(o.name);
  }

  const luckDps = luckDamage / raw.fight.durationSec;
  const summary: LuckSummary = {
    luckDps,
    directDps: luckDps,
    luckPct: raw.fight.simComparableDps ? (luckDps / raw.fight.simComparableDps) * 100 : 0,
    critPct: landedAll ? (critsActual / landedAll) * 100 : 0,
    expectedCritPct: landedAll ? (critsExpected / landedAll) * 100 : 0,
    critZ: critVariance ? critExcess / Math.sqrt(critVariance) : 0,
    critSeDps: Math.sqrt(critDmgVariance) / raw.fight.durationSec,
    avoidSeDps: Math.sqrt(avoidDmgVariance) / raw.fight.durationSec,
    avoidPct: attemptsAll ? (avoidActual / attemptsAll) * 100 : 0,
    expectedAvoidPct: attemptsAll ? (avoidExpected / attemptsAll) * 100 : 0,
    ...(resistPotential
      ? {
          resistPct: (resistedActual / resistPotential) * 100,
          expectedResistPct: (resistedExpected / resistPotential) * 100,
          resistLuckDps: (resistedExpected - resistedActual) / raw.fight.durationSec,
        }
      : {}),
    abilities: abilities.sort((a, b) => Math.abs(b.luckDps) - Math.abs(a.luckDps)),
    knockOnDps: 0,
    procLuckDps: 0,
    procs: [],
  };
  return { summary, names, critDps: critDamage / raw.fight.durationSec, avoidDps: avoidDamage / raw.fight.durationSec };
}
