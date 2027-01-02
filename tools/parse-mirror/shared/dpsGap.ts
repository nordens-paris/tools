// Splits each top player's real DPS difference to you into gear, cooldowns and weaves, raid buffs, kill length, adds, hits taken, time dead, play and luck.
// The sim's numbers are scaled by how much of their simmed DPS the top players turn into luck-free
// real DPS (their median), so an overall sim bias doesn't show up as play. The parts add up exactly.
import type { AbilityPlay, SimPlayerResult } from './types.ts';

export const GAP_PARTS = ['gear', 'cooldowns', 'buffs', 'kill', 'adds', 'hits', 'dead', 'play', 'luck'] as const;
export type GapPart = (typeof GAP_PARTS)[number];
/** Parts that are only there for some: specs whose sims use cooldowns when the log did, kills with adds, warriors who were hit, and kills someone died on. */
const SOMETIMES: GapPart[] = ['cooldowns', 'adds', 'hits', 'dead'];
/** How far crit, miss and proc rolls alone move this player's DPS on 95% of kills like theirs. Undefined when it isn't known. */
export const chanceDps = (l: Pick<SimPlayerResult['luck'], 'critSeDps' | 'avoidSeDps' | 'procSeDps'>) => (l.critSeDps ? NOISE_Z * Math.hypot(l.critSeDps, l.avoidSeDps ?? 0, l.procSeDps ?? 0) : undefined);
/** Luck within what chance alone gives is normal. Without that range, under 3% of the DPS. */
export function luckVerdict(l: Pick<SimPlayerResult['luck'], 'critSeDps' | 'avoidSeDps' | 'procSeDps' | 'luckDps' | 'luckPct'>): 'normal' | 'lucky' | 'unlucky' {
  const chance = chanceDps(l);
  if (chance !== undefined ? Math.abs(l.luckDps) <= chance : Math.abs(l.luckPct) < 3) return 'normal';
  return l.luckDps > 0 ? 'lucky' : 'unlucky';
}
/** The parts to show: one of SOMETIMES only when it's a real number for someone in the group. */
export const shownParts = (split: Record<GapPart, number>[]) => GAP_PARTS.filter((key) => !SOMETIMES.includes(key) || split.some((p) => Math.abs(p[key]) >= 0.5));

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The players you're compared with: not you, and not a player whose sim is missing a weapon or more (partialSim). */
export const groupRows = (rows: SimPlayerResult[]) => rows.filter((e) => e.rank && !e.partialSim);

/** Groups smaller than this are too few to scale the sim by: one or two players' own play would set it. */
export const MIN_SCALE_ROWS = 3;

/** Whether the group is large enough to scale the sims by. Without it, execution is against each player's own sim. */
export const simIsScaled = (rows: SimPlayerResult[]) => groupRows(rows).filter((e) => e.simDps > 0).length >= MIN_SCALE_ROWS;

/** The sim of a player's setup for the time they were alive: what their real DPS is held against. */
export const aliveSimDps = (p: SimPlayerResult) => p.simDps - (p.deadSimDps ?? 0);

/**
 * Median of (real − luck) / sim DPS over the top players; 1 when there's too little to go on (a small
 * reference group, or baseline mode's one "Your sim" row, which is 1 by construction).
 */
export function simScale(rows: SimPlayerResult[]): number {
  if (!simIsScaled(rows)) return 1;
  return median(groupRows(rows).filter((e) => e.simDps > 0).map((e) => (e.actualDps - e.luck.luckDps) / aliveSimDps(e)));
}

/** How far the sims can sit from what the group really did before the split between setup and play is doubtful. */
const FIT = { from: 0.85, to: 1.15 };
/** The sim's scale when it's outside FIT: the scaling takes out the group's typical miss, not that setups differ in it. */
export function poorFit(rows: SimPlayerResult[]): number | undefined {
  const k = simScale(rows);
  return k < FIT.from || k > FIT.to ? k : undefined;
}

export function gapParts(e: SimPlayerResult, you: SimPlayerResult, k: number): Record<GapPart, number> {
  // What's left of real DPS after luck and the scaled sim: how well they played their setup.
  const play = (p: SimPlayerResult) => p.actualDps - p.luck.luckDps - k * aliveSimDps(p);
  // A result without one of the sims in between keeps that step in the part before it.
  const unhit = (p: SimPlayerResult) => p.simDps - (p.hitsSimDps ?? 0);
  const onYourTime = e.simDpsOnYourTime ?? unhit(e);
  const yourBuffs = e.simDpsYourBuffs ?? onYourTime;
  const yourCooldowns = e.simDpsYourCooldowns ?? yourBuffs;
  const yourAdds = e.simDpsYourAdds ?? unhit(e);
  return {
    // One step at a time from your sim to theirs: their gear, talents and consumes, when they used their cooldowns and what they weave in, their raid, their kill's length
    // (and execute phase), then the adds they hit.
    gear: k * (yourCooldowns - unhit(you)),
    cooldowns: k * (yourBuffs - yourCooldowns),
    buffs: k * (onYourTime - yourBuffs),
    kill: k * (yourAdds - onYourTime),
    adds: k * (unhit(e) - yourAdds),
    // Rage and Enrage from the hits they took, less the same for you.
    hits: k * ((e.hitsSimDps ?? 0) - (you.hitsSimDps ?? 0)),
    // What your setup would have done while you were dead, less the same for them.
    dead: k * ((you.deadSimDps ?? 0) - (e.deadSimDps ?? 0)),
    play: play(e) - play(you),
    luck: e.luck.luckDps - you.luck.luckDps,
  };
}

/** ± ranges are about 95%: 1.96 standard errors. */
export const NOISE_Z = 1.96;
/** A what-if that changes nothing: within the sims' own noise, or ±0 as shown. */
export const changesNothing = (s: { deltaVsBaseline: number; deltaSe?: number }) => Math.abs(s.deltaVsBaseline) <= (s.deltaSe ?? 0) * NOISE_Z || Math.round(s.deltaVsBaseline) === 0;

const meanOf = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

export interface GapNoise {
  /** Standard error of each tile (the group average of a part), and its 95% half-width. */
  parts: Record<GapPart, { se: number; half: number }>;
}

/**
 * How sure the tiles are about these players: only what is measured with noise. The group is the
 * comparison, not a sample, so which top players happen to be in it adds nothing. That leaves the
 * sims' own noise (paired by iteration on the server, noise.group on your row; older results get a
 * conservative bound from each player's standard errors) and the noise in the luck estimates.
 */
export function gapNoise(rows: SimPlayerResult[], you: SimPlayerResult): GapNoise {
  const others = groupRows(rows);
  const k = simScale(rows);
  const avgSe = (f: (e: SimPlayerResult) => number | undefined) => meanOf(others.map((e) => f(e) ?? 0));
  const group = you.noise?.group;
  const sim: Record<'gear' | 'cooldowns' | 'buffs' | 'kill' | 'adds' | 'hits' | 'play', number> = group
    ? { gear: group.gearSe, cooldowns: group.cooldownsSe ?? 0, buffs: group.buffsSe ?? 0, kill: group.killSe, adds: group.addsSe ?? 0, hits: group.hitsSe ?? 0, play: group.playSe }
    : {
        gear: avgSe((e) => e.noise?.gearSe),
        cooldowns: avgSe((e) => e.noise?.cooldownsSe),
        buffs: avgSe((e) => e.noise?.buffsSe),
        kill: avgSe((e) => e.noise?.killSe),
        adds: avgSe((e) => e.noise?.addsSe),
        hits: avgSe((e) => e.noise?.hitsSe) + (you.noise?.hitsSe ?? 0),
        play: avgSe((e) => e.noise?.simSe) + (you.noise?.simSe ?? 0),
      };
  // Time dead is a share of a player's own sim, with that share of its noise.
  const deadSe = (p: SimPlayerResult) => (p.simDps > 0 ? ((p.noise?.simSe ?? 0) * (p.deadSimDps ?? 0)) / p.simDps : 0);
  // The group's luck estimates and yours come from separate sims.
  const luckSe = Math.hypot(group?.luckSe ?? avgSe((e) => e.luck.estimateSeDps), you.luck.estimateSeDps ?? 0);
  const se: Record<GapPart, number> = { gear: k * sim.gear, cooldowns: k * sim.cooldowns, buffs: k * sim.buffs, kill: k * sim.kill, adds: k * sim.adds, hits: k * sim.hits, dead: k * (avgSe(deadSe) + deadSe(you)), play: Math.hypot(k * sim.play, luckSe), luck: luckSe };
  return { parts: Object.fromEntries(GAP_PARTS.map((part) => [part, { se: se[part], half: NOISE_Z * se[part] }])) as GapNoise['parts'] };
}

/**
 * One ability in Play by ability: how you used it against the sim of your setup, the same for the
 * group against theirs, and what the difference is worth in DPS.
 */
export interface AbilityGapRow {
  name: string;
  icon?: string;
  byHits?: boolean;
  /** The proc you only cast it on. */
  proc?: string;
  /** Casts more (+) or fewer (-) from luck with procs (AbilityPlay). They're out of `castsPct` and the play. */
  procCasts?: number;
  /**
   * Casts (or hits) as a share of the sim's (1 = as many as the sim), yours and the average of the
   * group players whose sim uses it. Undefined when the sim doesn't cast it.
   */
  castsPct?: number;
  groupCastsPct?: number;
  /** Damage per cast with luck removed as a share of the sim's, yours and the group's average. */
  perCastPct?: number;
  groupPerCastPct?: number;
  /** The group's lowest and highest of each share: what's normal among them. */
  groupCastsRange?: [number, number];
  groupPerCastRange?: [number, number];
  /** The facts behind them: casts per minute (yours, the sim's, the group's median) and damage per cast. */
  perMinute?: number;
  simPerMinute?: number;
  groupPerMinute?: number;
  perCast?: number;
  simPerCast?: number;
  /**
   * Yours: real DPS, the sim's and luck. Luck is its direct crit, miss and resist luck plus its
   * share (by damage) of the knock-on and proc luck.
   */
  realDps: number;
  simDps: number;
  luckDps: number;
  /**
   * Your real − luck − sim on it split in two, against the sim as it is: casting it more or less
   * often, and damage per cast. For the finding's wording.
   */
  castsPart?: number;
  perCastPart?: number;
  /**
   * Play like the tile (real − luck − k × sim), yours and the group's average, and the gap
   * (theirs − yours). The gaps and other's add up to the Play tile.
   */
  play: number;
  groupPlay: number;
  gap: number;
}

/** A share of the sim: yours, the group's average and their lowest and highest. */
export interface SimShare {
  you?: number;
  group?: number;
  range?: [number, number];
}

export interface PlayByAbility {
  /**
   * Over every ability the sim uses: casts as a share of the sim's (weighted by the sim's damage
   * per cast) and damage per cast as a share of the sim's, luck removed. Multiplied, they are real
   * DPS without luck ÷ the sim's on those abilities, so the group's product is close to k.
   */
  overall: { casts: SimShare; perCast: SimShare };
  /** Abilities over the share threshold, biggest gap first. */
  rows: AbilityGapRow[];
  /** Everything else: smaller abilities (named, biggest first) and damage the sim names differently. */
  other: { play: number; groupPlay: number; gap: number; names: string[] };
  /** The Play tile: your play, the group's average and the gap. Rows plus other add up to these. */
  total: { play: number; groupPlay: number; gap: number };
}

const medianOf = (xs: number[]) => (xs.length ? median(xs) : undefined);
/** Average and lowest-to-highest of the defined values. */
function spread(xs: (number | undefined)[]): { group?: number; range?: [number, number] } {
  const ok = xs.filter((x): x is number => x !== undefined);
  return ok.length ? { group: meanOf(ok), range: [Math.min(...ok), Math.max(...ok)] } : {};
}

/**
 * Splits Play (real − luck − k × the sim while alive) by ability: play_a = real_a − luck_a − k × sim_a, with the
 * luck that isn't on any one ability (knock-on, procs) shared out by damage. Casts from more or
 * fewer procs than expected are luck of that spell, and of the one cast in its place. What's left of a
 * player's play after the shown abilities is "other". The gap per ability is the group's average
 * play_a minus yours, like the tiles, so the gaps and other add up to the Play tile exactly.
 * Abilities under `minShare` of your (or the group's typical) DPS go into other.
 *
 * The table explains each gap with shares of the sim, which need no k: casts ÷ the sim's casts and
 * damage per cast ÷ the sim's, yours next to the group's.
 */
export function playByAbility(rows: SimPlayerResult[], you: SimPlayerResult, k: number, minShare = 0.02): PlayByAbility | undefined {
  if (!you.abilities?.length) return undefined;
  const mineAll = you.abilities;
  const others = groupRows(rows);
  const playOf = (p: SimPlayerResult) => p.actualDps - p.luck.luckDps - k * aliveSimDps(p);
  // Casts without the ones luck with procs gave or took, and what those are worth: as many casts as in the sim's own.
  const fairCasts = (a: AbilityPlay) => a.casts - (a.procCasts ?? 0);
  const procCastDps = (a: AbilityPlay) => (a.procCasts && a.simCasts > 0 ? (a.procCasts * a.simDps) / a.simCasts : 0);
  // Each ability's luck per cast: its direct luck plus its share of the rest of the player's luck.
  const castLuckOf = (p: SimPlayerResult, a: AbilityPlay) => {
    const all = p.abilities ?? [];
    const real = all.reduce((s, x) => s + x.realDps, 0);
    const spread = p.luck.luckDps - all.reduce((s, x) => s + x.luckDps + procCastDps(x), 0);
    return a.luckDps + (real > 0 ? (spread * a.realDps) / real : 0);
  };
  const luckOf = (p: SimPlayerResult, a: AbilityPlay) => castLuckOf(p, a) + procCastDps(a);
  const find = (p: SimPlayerResult, name: string) => p.abilities?.find((x) => x.name === name);
  const abilityPlay = (p: SimPlayerResult, name: string) => {
    const a = find(p, name);
    return a ? a.realDps - luckOf(p, a) - k * a.simDps : 0;
  };
  const castsPct = (a?: AbilityPlay) => (a && a.simCasts > 0 ? fairCasts(a) / a.simCasts : undefined);
  const perCastPct = (p: SimPlayerResult, a?: AbilityPlay) =>
    a && a.casts > 0 && a.simCasts > 0 && a.simDps > 0 ? (a.realDps - castLuckOf(p, a)) / a.casts / (a.simDps / a.simCasts) : undefined;
  // Of the time alive, as the sim's casts are.
  const perMinute = (p: SimPlayerResult, casts: number) => {
    const alive = (p.durationSec ?? 0) - (p.deadSec ?? 0);
    return alive > 0 ? casts / (alive / 60) : undefined;
  };

  const names = new Set([...mineAll.map((a) => a.name), ...others.flatMap((e) => (e.abilities ?? []).map((a) => a.name))]);
  const shown: AbilityGapRow[] = [];
  const hidden: { name: string; dps: number }[] = [];
  for (const name of names) {
    const mine = find(you, name);
    const groupShare = medianOf(others.map((e) => (e.simDps ? (find(e, name)?.simDps ?? 0) / e.simDps : 0))) ?? 0;
    const share = Math.max(mine && you.simDps ? mine.simDps / you.simDps : 0, mine && you.actualDps ? mine.realDps / you.actualDps : 0, groupShare);
    if (share < minShare) {
      const dps = Math.max(mine?.realDps ?? 0, mine?.simDps ?? 0, ...others.map((e) => find(e, name)?.realDps ?? 0));
      if (dps > 0) hidden.push({ name, dps });
      continue;
    }

    const play = abilityPlay(you, name);
    const luck = mine ? luckOf(you, mine) : 0;
    const groupPlay = meanOf(others.map((e) => abilityPlay(e, name)));
    // The group's shares only over players whose sim uses it, with the same kind of count as yours.
    const same = (a?: AbilityPlay): a is AbilityPlay => !!a && !!a.byHits === !!mine?.byHits;
    const theirs = others.map((e) => ({ e, a: find(e, name) }));
    const groupCasts = spread(theirs.map(({ a }) => (same(a) ? castsPct(a) : undefined)));
    const groupPerCast = spread(theirs.map(({ e, a }) => (same(a) ? perCastPct(e, a) : undefined)));
    const icon = mine?.icon ?? theirs.find(({ a }) => a?.icon)?.a?.icon;
    const row: AbilityGapRow = {
      name,
      ...(icon ? { icon } : {}),
      ...(mine?.byHits ? { byHits: true } : {}),
      ...(mine?.proc ? { proc: mine.proc } : {}),
      ...(mine?.procCasts ? { procCasts: mine.procCasts } : {}),
      castsPct: castsPct(mine),
      groupCastsPct: groupCasts.group,
      groupCastsRange: groupCasts.range,
      perCastPct: perCastPct(you, mine),
      groupPerCastPct: groupPerCast.group,
      groupPerCastRange: groupPerCast.range,
      groupPerMinute: medianOf(
        // Only players who used it: a spell only their sim cast says nothing about the pace.
        theirs.flatMap(({ e, a }) => {
          const pm = same(a) && a.casts > 0 ? perMinute(e, a.casts) : undefined;
          return pm === undefined ? [] : [pm];
        }),
      ),
      realDps: mine?.realDps ?? 0,
      simDps: mine?.simDps ?? 0,
      luckDps: luck,
      play,
      groupPlay,
      gap: groupPlay - play,
    };
    if (mine) {
      row.perMinute = perMinute(you, mine.casts);
      if (you.durationSec && mine.casts > 0) row.perCast = ((mine.realDps - castLuckOf(you, mine)) * you.durationSec) / mine.casts;
    }
    if (mine && mine.simCasts > 0) {
      // real − sim = (casts − simCasts) × simPerCast + (perCast − simPerCast) × casts, all ÷ kill
      // length. Luck comes off the per-cast side, where it happened, and luck with procs off the casts.
      const simPerCastDps = mine.simDps / mine.simCasts;
      row.castsPart = (fairCasts(mine) - mine.simCasts) * simPerCastDps;
      row.perCastPart = mine.realDps - mine.casts * simPerCastDps - castLuckOf(you, mine);
      row.simPerMinute = perMinute(you, mine.simCasts);
      if (you.durationSec) row.simPerCast = simPerCastDps * you.durationSec;
    } else if (mine && mine.casts > 0 && !mine.byHits) {
      // A spell the sim never casts: all of it comes from casting it.
      row.castsPart = mine.realDps - luck - mine.simDps;
      row.perCastPart = 0;
    }
    shown.push(row);
  }
  shown.sort((a, b) => b.gap - a.gap);

  // Overall shares: C = Σ casts × sim per cast, S = Σ sim, R = Σ (real − luck) over the abilities
  // the sim uses; casts = C ÷ S and per cast = R ÷ C.
  const overallOf = (p: SimPlayerResult) => {
    let c = 0, sim = 0, r = 0;
    for (const a of p.abilities ?? []) {
      if (a.simCasts <= 0 || a.simDps <= 0) continue;
      c += (fairCasts(a) * a.simDps) / a.simCasts;
      sim += a.simDps;
      r += a.realDps - luckOf(p, a);
    }
    return { casts: sim > 0 ? c / sim : undefined, perCast: c > 0 ? r / c : undefined };
  };
  const mineOverall = overallOf(you);
  const theirOverall = others.map(overallOf);
  const overall = {
    casts: { you: mineOverall.casts, ...spread(theirOverall.map((o) => o.casts)) },
    perCast: { you: mineOverall.perCast, ...spread(theirOverall.map((o) => o.perCast)) },
  };

  const play = playOf(you);
  const groupPlay = meanOf(others.map(playOf));
  const otherPlay = play - shown.reduce((s, r) => s + r.play, 0);
  const otherGroup = groupPlay - shown.reduce((s, r) => s + r.groupPlay, 0);
  return {
    overall,
    rows: shown,
    other: { play: otherPlay, groupPlay: otherGroup, gap: otherGroup - otherPlay, names: hidden.sort((a, b) => b.dps - a.dps).map((h) => h.name) },
    total: { play, groupPlay, gap: groupPlay - play },
  };
}

/**
 * The ability that costs you most against the group, when it's at least `minShare` of your DPS,
 * and why: fewer casts than your setup allows, less per cast (whichever loses you at least a
 * quarter of the gap, the bigger one first), or else the group got more out of it than their sims.
 */
export function biggestAbilityGap(t: PlayByAbility, you: SimPlayerResult, minShare = 0.03): { row: AbilityGapRow; reason: 'casts' | 'perCast' | 'group' } | undefined {
  const row = t.rows[0];
  if (!row || row.gap < minShare * you.actualDps) return undefined;
  const casts = row.castsPart ?? 0;
  const perCast = row.perCastPart ?? 0;
  const matters = (v: number) => v < -0.25 * row.gap;
  const reason = matters(casts) && casts <= perCast ? 'casts' : matters(perCast) ? 'perCast' : 'group';
  return { row, reason };
}
