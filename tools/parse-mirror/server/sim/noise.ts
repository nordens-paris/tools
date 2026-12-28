// How much of a sim number, or of a difference between two sims, is the sims' own noise.
// Every sim runs with randomSeed 1 (the parts of a split one go on from there, debuffSplit.ts), so iteration i of
// two sims starts from the same random numbers: subtracting them iteration by iteration cancels most of the shared noise. WoWSims' own stat
// weights do the same (core/statweight.go). Needs every iteration's DPS (SimDps.values).

import type { SimDps } from './runner.ts';

function mean(xs: number[]): number {
  return xs.reduce((s, x) => s + x, 0) / xs.length;
}

function sd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Standard error of a sim's average DPS: the spread over iterations ÷ √iterations. */
export function meanSe(values?: number[]): number | undefined {
  return values && values.length > 1 ? sd(values) / Math.sqrt(values.length) : undefined;
}

/**
 * Standard error of b's average minus a's, paired by iteration. Undefined without every iteration's DPS from both.
 *
 * One may have more iterations than the other (compared players get half of yours): the shorter one's are then the same
 * seeds as the longer one's first. With n shared of N, the longer average is (n/N) × its shared part + the rest, so
 * only that share of its noise can cancel, and its other N − n iterations add their own.
 */
export function pairedSe(a?: number[], b?: number[]): number | undefined {
  if (!a || !b || a.length < 2 || b.length < 2) return undefined;
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  const [N, n] = [long.length, short.length];
  const shared = sd(short.map((v, i) => v - (n / N) * long[i])) / Math.sqrt(n);
  return N === n ? shared : Math.hypot(shared, (sd(long) * Math.sqrt(N - n)) / N);
}

/** What each random number a difference of averages was made with adds to its error, by where the iteration started. */
export type SeedNoise = Map<number, number>;

/**
 * How much more `other` does than `base`, where `other` can be a shorter sim of the same (simWithDebuffs' `within`). Held
 * against its twins in `base` alone when that's the surer one, else against all of it. Undefined without every iteration's DPS.
 */
export function seededDelta(base: SimDps, other: SimDps): { dps: number; noise: SeedNoise } | undefined {
  const [all, theirs] = [bySeed(base), bySeed(other)];
  if (!all || !theirs) return undefined;
  const against = (from: Map<number, number>) => {
    const noise: SeedNoise = new Map();
    const add = (values: Map<number, number>, sign: number) => {
      const m = mean([...values.values()]);
      for (const [seed, v] of values) noise.set(seed, (noise.get(seed) ?? 0) + (sign * (v - m)) / Math.sqrt(values.size * (values.size - 1)));
      return m;
    };
    return { dps: add(theirs, 1) - add(from, -1), noise };
  };
  const twins = new Map([...all].filter(([seed]) => theirs.has(seed)));
  const whole = against(all);
  if (twins.size !== theirs.size || twins.size === all.size) return whole;
  const paired = against(twins);
  return seedSe([paired.noise]) < seedSe([whole.noise]) ? paired : whole;
}

function bySeed(sim: SimDps): Map<number, number> | undefined {
  const { values } = sim;
  if (!values || values.length < 2) return undefined;
  const seeds = (sim.seeds ?? [[0, values.length]]).flatMap(([first, n]) => Array.from({ length: n }, (_, i) => first + i));
  return new Map(values.map((v, i) => [seeds[i], v]));
}

/** Adds up errors that share random numbers: what cancels between them does. */
export function sumSeeds(parts: SeedNoise[]): SeedNoise {
  const sum: SeedNoise = new Map();
  for (const part of parts) for (const [seed, v] of part) sum.set(seed, (sum.get(seed) ?? 0) + v);
  return sum;
}

/** Standard error of the average of differences (one: of itself). Players share the random numbers, so theirs isn't ÷ √players. */
export const seedSe = (parts: SeedNoise[]) => (parts.length ? Math.sqrt([...sumSeeds(parts).values()].reduce((s, v) => s + v * v, 0)) / parts.length : 0);

/**
 * The sims' own noise in the tiles' group averages, from every iteration's DPS: per iteration, the
 * group's average difference to you (gear: their setup on your kill with your raid buffs and cooldown use − yours; cooldowns: with
 * their cooldown use − with yours; buffs: the same
 * with their raid buffs − with yours; kill: their own kill length with your adds − your kill; adds: with their adds −
 * with yours; play: their own sim − yours; hits: what the hits they took add − the same for
 * you), then its standard error. All but play are of the sims without those hits (`bare`), where there are any. Without
 * `yourCooldowns`, `yourBuffs` or `yourAdds`, that step is no step: it's in gear, or in kill. Paired by
 * iteration like pairedSe, so noise the sims share cancels; you may have more iterations than the group, and the group's
 * steps (onYourTime, yourCooldowns, yourBuffs, yourAdds) fewer than its own sims, each the same number for everyone. Undefined if any sim lacks its values.
 */
export function groupGapSe(
  you: number[] | undefined,
  group: { own?: number[]; onYourTime?: number[]; bare?: number[]; yourCooldowns?: number[]; yourBuffs?: number[]; yourAdds?: number[] }[],
  yourBare = you,
): { gearSe: number; cooldownsSe: number; buffsSe: number; killSe: number; addsSe: number; playSe: number; hitsSe?: number } | undefined {
  const n = group[0]?.own?.length ?? 0;
  const steps = group[0]?.onYourTime?.length ?? 0;
  if (!you || steps < 2 || n < steps || you.length < n) return undefined;
  if (group.some((g) => g.own?.length !== n || g.onYourTime?.length !== steps || (g.bare && g.bare.length !== n) || [g.yourCooldowns, g.yourBuffs, g.yourAdds].some((v) => v && v.length !== steps))) return undefined;
  if (!yourBare || yourBare.length !== you.length) return undefined;
  // Someone without adds of their own to take away has their own sim here, with more iterations: as many as all have count.
  const average = (f: (g: (typeof group)[number]) => number[]) =>
    Array.from({ length: Math.min(...group.map((g) => f(g).length)) }, (_, i) => group.reduce((s, g) => s + f(g)[i], 0) / group.length);
  const own = average((g) => g.own!);
  const onYourTime = average((g) => g.onYourTime!);
  const bare = average((g) => g.bare ?? g.own!);
  const yourBuffs = average((g) => g.yourBuffs ?? g.onYourTime!);
  const yourCooldowns = average((g) => g.yourCooldowns ?? g.yourBuffs ?? g.onYourTime!);
  const yourAdds = average((g) => g.yourAdds ?? g.bare ?? g.own!);
  const minus = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);
  const hits = yourBare !== you || group.some((g) => g.bare && g.bare !== g.own);
  return {
    gearSe: pairedSe(yourBare, yourCooldowns)!,
    cooldownsSe: pairedSe(yourCooldowns, yourBuffs)!,
    buffsSe: pairedSe(yourBuffs, onYourTime)!,
    killSe: pairedSe(onYourTime, yourAdds)!,
    addsSe: pairedSe(yourAdds, bare)!,
    playSe: pairedSe(you, own)!,
    ...(hits ? { hitsSe: pairedSe(minus(you, yourBare), minus(own, bare))! } : {}),
  };
}
