// Luck with procs that come one by one (specs/chanceProcs.ts): how many a player got against how many the sim gives for the same hits or casts,
// so playing less of what feeds them isn't bad luck. Procs that hit are worth their damage, which the log has; buffs and Windfury Totem's extra
// attacks are worth what the sim loses without them, per proc.
import type { LuckSummary } from '../../shared/types.ts';
import type { PlayerFightRaw } from '../analysis/collect.ts';
import { talentRank } from '../data/talents.ts';
import type { ChanceProc, SpecConfig } from '../specs/types.ts';
import { mergeByName, simRatesByName, type SimRates } from './luck.ts';
import type { SimPlayerMetrics } from './runner.ts';

/** The sim to hold against the player's own, for what a proc is worth. */
export type Without = { talent: string; rank: number } | 'windfuryTotem';

/** A proc whose worth is the difference to another sim. */
export interface SimmedProc {
  /** Its row in LuckSummary.spellProcs. */
  row: number;
  /** Procs over (+) or under (-) the expected, and one standard deviation of that. */
  off: number;
  sd: number;
  without: Without;
  /** A buff's procs are counted in both sims. */
  aura?: number;
  /** The most one can be worth, in DPS: the casts it gives. */
  most?: number;
  /** Windfury Totem: the DPS of one of its hits in the log, and of all of them in the sim. */
  hit?: { dps: number; simDps: number };
}

export interface ChanceProcLuck {
  rows: NonNullable<LuckSummary['spellProcs']>;
  simmed: SimmedProc[];
  /** One standard deviation of what the rows with a known worth come to by chance, in DPS. */
  seDps: number;
}

/** Further off than this (standard deviations) isn't chance: a totem out of range, a poison or seal that wasn't on, adds the sim hasn't got. */
const NOT_CHANCE = 4;
/** None at all where this many were expected: the log doesn't show it, or they didn't have it. */
const NONE_OF = 3;
/** Fewer expected than this say nothing. */
const MIN_EXPECTED = 0.5;
/** More of the casts than this on areas, and how many of a proc they'd give isn't known. */
const MAX_AREA = 0.2;
/** What a Windfury Totem hit can be worth next to its damage: a two-hander's gives a warrior most of a Mortal Strike's rage. */
const WINDFURY_WORTH = { from: 1, to: 2.5 };
/** Windfury Totem under this share of the sim's DPS is too little to measure what else it gives. */
const MIN_WINDFURY_SHARE = 0.01;
/** The attack tag of the main hand's and the off hand's white swings in the sim. */
const [MAIN_HAND, OFF_HAND] = [14, 15];
const OVERLOAD_TAG = 6;

const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);

/** How many a buff came in the sim, per iteration. */
export const auraProcs = (sim: SimPlayerMetrics, aura: number) => sum(sim.auras.filter((a) => a.id.spellId === aura), (a) => a.procsAvg ?? 0);

/** Direct hits of a tagged action per iteration (misses too), its casts and its damage. */
function tagged(sim: SimPlayerMetrics, match: (id: SimPlayerMetrics['actions'][number]['id']) => boolean, iterations: number) {
  const targets = sim.actions.filter((a) => match(a.id)).flatMap((a) => a.targets);
  const landed = sum(targets, (t) => (t.hits ?? 0) + (t.crits ?? 0) + (t.glances ?? 0)) / iterations;
  return { landed, hits: landed + sum(targets, (t) => t.misses ?? 0) / iterations, casts: sum(targets, (t) => t.casts ?? 0) / iterations, damage: sum(targets, (t) => t.damage ?? 0) / iterations };
}

export function chanceProcLuck(raw: PlayerFightRaw, spec: Pick<SpecConfig, 'className' | 'chanceProcs' | 'castIds'>, sim: SimPlayerMetrics, iterations: number, abilities: LuckSummary['abilities'], hasTotem = true): ChanceProcLuck {
  const out: ChanceProcLuck = { rows: [], simmed: [], seDps: 0 };
  const sec = raw.fight.durationSec;
  if (!spec.chanceProcs?.length || !sec || !iterations) return out;
  const rates = simRatesByName(sim, true);
  const outcomes = new Map(mergeByName(raw.outcomes).map((o) => [o.name, o]));
  const logCasts = new Map<string, number>();
  for (const c of raw.fight.casts) logCasts.set(c.name, (logCasts.get(c.name) ?? 0) + c.casts);
  const onAdds = raw.addAbilities ?? {};
  const landed = (name: string) => (outcomes.get(name)?.landed ?? 0) + (onAdds[name]?.hits ?? 0);
  // An attack that hits several targets rolls once. Where the casts are only the button (a seal, a shaman's own totem), its hits are counted.
  const button = new Set([...Object.keys(spec.castIds ?? {}), ...spec.chanceProcs.flatMap((p) => p.damage ?? [])]);
  const once = (name: string, hits: number, casts: number) => (casts && !button.has(name) ? Math.min(hits, casts) : hits);
  const inLog = (name: string) => once(name, landed(name), logCasts.get(name) ?? 0);
  const inSim = (name: string) => {
    const r: SimRates | undefined = rates.get(name);
    return r ? once(name, r.landed, r.casts) / iterations : 0;
  };
  /** The main hand's share of the swings, as the log doesn't say which hand hit. */
  const mainHandShare = (names: string[]) => {
    const white = (tag: number) => tagged(sim, (id) => id.otherId === 'OtherActionAttack' && id.tag === tag, iterations).landed;
    const instead = sum(names.filter((n) => n !== 'Melee'), inSim);
    const [main, off] = [white(MAIN_HAND) + instead, white(OFF_HAND)];
    return main + off ? main / (main + off) : 1;
  };
  /** What rolled for a proc: the log's and the sim's. */
  const rollsOf = (p: ChanceProc): [number, number] => {
    const { casts = {}, hits = [], mainHand = [] } = p.from;
    const share = mainHand.length ? mainHandShare(mainHand) : 1;
    const side = (count: (name: string) => number, cast: (name: string) => number) => share * sum(mainHand, count) + sum(hits, count) + sum(Object.entries(casts), ([name, weight]) => weight * cast(name));
    return [raw.chanceRolls?.[p.name]?.rolls ?? side(inLog, (n) => logCasts.get(n) ?? 0), side(inSim, (n) => (rates.get(n)?.casts ?? 0) / iterations)];
  };
  let variance = 0;
  const add = (p: ChanceProc, got: number, expected: number, rolls: number, more: { missLuck?: number; dps?: number; simmed?: Omit<SimmedProc, 'row' | 'off' | 'sd'>; casts?: number; hits?: true; within?: string }) => {
    if (!(expected >= MIN_EXPECTED) || (!got && expected > NONE_OF)) return;
    // Hits that missed less than expected are in the rolls' luck.
    const off = got - (more.missLuck ?? 0) - expected;
    const sd = Math.sqrt(expected * Math.max(0, 1 - expected / Math.max(rolls, expected)));
    if (Math.abs(off) > NOT_CHANCE * Math.max(1, sd)) return;
    out.rows.push({
      name: p.name,
      gives: p.gives,
      ...(p.spell ? { spell: p.spell } : {}),
      got,
      expected: expected + (more.missLuck ?? 0),
      ...(more.dps === undefined && !more.simmed ? {} : { dps: off * (more.dps ?? 0) }),
      ...(more.casts ? { casts: off * more.casts } : {}),
      ...(more.hits ? { hits: p.damage } : {}),
      ...(more.within ? { within: more.within } : {}),
    });
    if (more.dps !== undefined) variance += (sd * more.dps) ** 2;
    if (more.simmed) out.simmed.push({ row: out.rows.length - 1, off, sd, ...more.simmed });
  };
  /** Average damage of a landed hit without the luck in it, and how many more landed from missing less than expected. */
  const fairHit = (name: string) => {
    const [o, luck] = [outcomes.get(name), abilities.find((a) => a.name === name)];
    const missLuck = o && luck ? ((o.landed + o.avoided) * (luck.expectedAvoidPct - luck.avoidPct)) / 100 : 0;
    const hits = landed(name) - missLuck;
    return { missLuck, damage: hits > 0 ? Math.max(0, (o?.total ?? 0) - (luck?.luckDps ?? 0) * sec + (onAdds[name]?.damage ?? 0)) / hits : 0 };
  };

  for (const p of spec.chanceProcs) {
    if (p.damage) {
      const perProc = p.perProc ?? 1;
      const simHits = (rates.get(p.damage)?.landed ?? 0) / iterations;
      const [rolls, simRolls] = rollsOf(p);
      if (!simHits || !simRolls) continue;
      const { missLuck, damage } = fairHit(p.damage);
      const dps = (damage * perProc) / sec;
      const simDps = (rates.get(p.damage)?.damage ?? 0) / iterations / sec;
      const measure = p.worth === 'windfuryTotem' && hasTotem && simDps > MIN_WINDFURY_SHARE * (sum([...rates.values()], (r) => r.damage) / iterations / sec);
      add(p, landed(p.damage) / perProc, (rolls * simHits) / simRolls / perProc, rolls, {
        missLuck: missLuck / perProc,
        dps,
        casts: perProc,
        hits: true,
        ...(measure ? { simmed: { without: 'windfuryTotem', hit: { dps, simDps } } } : {}),
      });
    } else if (p.overload) {
      const { spell, cast } = p.overload;
      const log = raw.chanceRolls?.[p.name];
      const [base, extra] = [0, OVERLOAD_TAG].map((tag) => tagged(sim, (id) => id.spellId === cast && (id.tag ?? 0) === tag, iterations));
      const r = rates.get(spell);
      if (!log?.rolls || !base.hits || !extra.hits || !r?.landed) continue;
      // The sim's damage of one, as far as the player's hits are as strong as the sim's.
      const strength = fairHit(spell).damage / (r.damage / r.landed);
      const perOverload = (extra.damage * base.hits) / (extra.hits * (base.casts || base.hits));
      add(p, log.got ?? 0, (log.rolls * extra.hits) / base.hits, log.rolls, { dps: (perOverload * strength) / sec, within: spell });
    } else if (p.aura) {
      const simProcs = auraProcs(sim, p.aura);
      const [rolls, simRolls] = rollsOf(p);
      if (!simProcs || !simRolls) continue;
      const got = raw.fight.buffs.filter((b) => b.id === p.aura).reduce((s, b) => s + b.uses, 0);
      const simCasts = p.spell ? (rates.get(p.spell)?.casts ?? 0) / iterations : 0;
      const casts = Math.min(1, simCasts / simProcs);
      const r = p.spell ? rates.get(p.spell) : undefined;
      if (p.worth === 'spell') {
        if (r?.casts) add(p, got, (rolls * simProcs) / simRolls, rolls, { dps: r.damage / r.casts / sec, casts });
        continue;
      }
      const castOf = (names: string[]) => sum(names, (name) => logCasts.get(name) ?? 0);
      if (p.from.area && castOf(p.from.area) > MAX_AREA * castOf(Object.keys(p.from.casts ?? {}))) continue;
      const due = (rolls * simProcs) / simRolls;
      if (!p.worth || p.worth === 'windfuryTotem') {
        add(p, got, due, rolls, {});
        continue;
      }
      const has = talentRank(spec.className, raw.fight.talents, p.worth.talent);
      const most = r?.casts && casts ? { most: (casts * r.damage) / r.casts / sec } : {};
      if (has) add(p, got, due, rolls, { ...(casts ? { casts } : {}), simmed: { ...most, aura: p.aura, without: { talent: p.worth.talent, rank: p.worth.rank === has ? has + 1 : p.worth.rank } } });
    }
  }
  out.seDps = Math.sqrt(variance);
  return out;
}

/** What one proc is worth, from how much more (`dps`) the player's own sim does than the one without, and how that turns the sims' noise into its own. */
export function worthOf(p: SimmedProc, sim: SimPlayerMetrics, other: SimPlayerMetrics, dps: number): { dps: number; perDps: number } {
  if (p.hit) {
    const perDps = p.hit.dps / p.hit.simDps;
    return { dps: p.hit.dps * Math.min(WINDFURY_WORTH.to, Math.max(WINDFURY_WORTH.from, dps / p.hit.simDps)), perDps };
  }
  const procs = auraProcs(sim, p.aura!) - auraProcs(other, p.aura!);
  // A proc is never a loss; less than nothing is the sims' noise.
  return procs ? { dps: Math.min(p.most ?? Infinity, Math.max(0, dps / procs)), perDps: 1 / procs } : { dps: 0, perDps: 0 };
}
