// How much of a sim number, or of a difference between two sims, is the sims' own noise.
// Every sim runs with randomSeed 1 (the parts of a split one go on from there, debuffSplit.ts), so iteration i of
// two sims starts from the same random numbers: subtracting them iteration by iteration cancels most of the shared noise. WoWSims' own stat
// weights do the same (core/statweight.go). Needs every iteration's DPS (SimDps.values).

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

/**
 * The sims' own noise in the tiles' group averages, from every iteration's DPS: per iteration, the
 * group's average difference to you (gear: their setup on your kill time − yours; kill: their own
 * kill time − your kill time; play: their own sim − yours; hits: what the hits they took add − the same for
 * you), then its standard error. Gear and kill are of the sims without those hits (`bare`), where there are any. Paired by
 * iteration like pairedSe, so noise the sims share cancels; you may have more iterations than the group, whose sims
 * all have the same number. Undefined if any sim lacks its values.
 */
export function groupGapSe(
  you: number[] | undefined,
  group: { own?: number[]; onYourTime?: number[]; bare?: number[] }[],
  yourBare = you,
): { gearSe: number; killSe: number; playSe: number; hitsSe?: number } | undefined {
  const n = group[0]?.own?.length ?? 0;
  if (!you || n < 2 || you.length < n || group.some((g) => g.own?.length !== n || g.onYourTime?.length !== n || (g.bare && g.bare.length !== n))) return undefined;
  if (!yourBare || yourBare.length !== you.length) return undefined;
  const average = (f: (g: (typeof group)[number]) => number[]) => Array.from({ length: n }, (_, i) => group.reduce((s, g) => s + f(g)[i], 0) / group.length);
  const own = average((g) => g.own!);
  const onYourTime = average((g) => g.onYourTime!);
  const bare = average((g) => g.bare ?? g.own!);
  const minus = (a: number[], b: number[]) => a.map((x, i) => x - b[i]);
  const hits = yourBare !== you || group.some((g) => g.bare && g.bare !== g.own);
  return {
    gearSe: pairedSe(yourBare, onYourTime)!,
    killSe: pairedSe(onYourTime, bare)!,
    playSe: pairedSe(you, own)!,
    ...(hits ? { hitsSe: pairedSe(minus(you, yourBare), minus(own, bare))! } : {}),
  };
}
