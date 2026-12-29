// Boss debuffs that were up for part of the kill (or of a tank's opener). WoWSims has a debuff up all fight or not at all, so a sim splits
// its iterations over the sets of debuffs the log shows, each set by the share of the kill it was up: with Sunder Armor
// down for a third of the kill, a third of the iterations fight a boss without it. The same for the raid's totems
// (partialBuffs): Windfury Totem dropped for half the kill is up in half of the iterations.
import type { SpecConfig } from '../specs/types.ts';
import type { SimEnvironment } from './environment.ts';
import { buildRequest } from './request.ts';
import type { SimDps, SimPlayerMetrics } from './runner.ts';

/** A set of debuffs up for less of the kill than this doesn't get iterations of its own. */
const MIN_SHARE = 0.02;

const PHYSICAL = ['sunderArmor', 'exposeArmor', 'faerieFire', 'curseOfRecklessness', 'giftOfArthas', 'armorShatter'];
/** They lower what the boss does, or heal: no part of a DPS sim. */
const NOT_DAMAGE = ['demoralizingShout', 'demoralizingRoar', 'hexOfWeakness', 'demoralizingScreech', 'vindication', 'thunderClap', 'judgementOfLight'];

/** Whether a debuff changes this spec's damage in the sim. For one that doesn't, splitting only costs time. */
function matters(field: string, spec: Pick<SpecConfig, 'caster' | 'wcl'>): boolean {
  const { actorType } = spec.wcl;
  if (NOT_DAMAGE.includes(field)) return false;
  if (PHYSICAL.includes(field)) return !spec.caster;
  if (field === 'huntersMark') return actorType === 'Hunter';
  if (field === 'judgementOfTheCrusader') return actorType === 'Paladin';
  if (field === 'judgementOfWisdom') return actorType !== 'Warrior' && actorType !== 'Rogue';
  return true;
}

/** The environment with only the partly-up debuffs that change this spec's damage; the rest go by the 40% rule. */
export function forDamageOf(spec: Pick<SpecConfig, 'caster' | 'wcl'>, env: SimEnvironment): SimEnvironment {
  const kept = Object.entries(env.partialDebuffs ?? {}).filter(([field]) => matters(field, spec));
  // The totems with times (Windfury, Strength of Earth, Grace of Air) do nothing for a caster.
  return { ...env, partialDebuffs: Object.fromEntries(kept), partialBuffs: spec.caster ? {} : env.partialBuffs };
}

/** For warriors and bears tanking, these are worth 0.1% of their threat (measured on 15 of the guild's kills): not worth more sims. */
const TINY_FOR_TANKS = ['curseOfElements', 'judgementOfWisdom'];

/** The same for a tank sim: what lowers the boss's damage splits it too. */
export function forTank(spec: Pick<SpecConfig, 'caster' | 'wcl'>, env: SimEnvironment): SimEnvironment {
  const splits = (field: string) => {
    if (TINY_FOR_TANKS.includes(field)) return spec.wcl.actorType === 'Paladin';
    return matters(field, spec) || (NOT_DAMAGE.includes(field) && field !== 'judgementOfLight');
  };
  const kept = Object.entries(env.partialDebuffs ?? {}).filter(([field]) => splits(field));
  return { ...env, partialDebuffs: Object.fromEntries(kept), partialBuffs: {} };
}

/** The sets of debuffs (and totems) in the kill, longest first, with the iterations each gets (at least one, `iterations` in all). */
export function debuffSets(
  env: Pick<SimEnvironment, 'debuffs' | 'partialDebuffs'> & Partial<Pick<SimEnvironment, 'raidBuffs' | 'partialBuffs'>>,
  iterations: number,
): { debuffs: SimEnvironment['debuffs']; raidBuffs?: SimEnvironment['raidBuffs']; iterations: number }[] {
  // A field is a debuff or a raid buff, never both.
  const partial = [...Object.entries(env.partialDebuffs ?? {}), ...Object.entries(env.partialBuffs ?? {})];
  if (!partial.length) return [{ debuffs: env.debuffs, iterations }];
  const cuts = [...new Set([0, 1, ...partial.flatMap(([, d]) => d.bands.flat())])].sort((a, b) => a - b);
  const shares = new Map<string, number>();
  for (let i = 1; i < cuts.length; i++) {
    const at = (cuts[i - 1] + cuts[i]) / 2;
    const up = partial.filter(([, d]) => d.bands.some(([from, to]) => at >= from && at < to)).map(([field]) => field);
    shares.set(up.join(), (shares.get(up.join()) ?? 0) + cuts[i] - cuts[i - 1]);
  }
  const all = [...shares].sort((a, b) => b[1] - a[1]);
  const sets = all.filter(([, share], i) => i === 0 || share >= MIN_SHARE);
  const total = sets.reduce((s, [, share]) => s + share, 0);
  // Whole iterations, the ones left over to the largest remainders.
  const exact = sets.map(([, share]) => (share / total) * iterations);
  const counts = exact.map(Math.floor);
  const byRemainder = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  const left = iterations - counts.reduce((s, n) => s + n, 0);
  for (const [, i] of byRemainder.slice(0, left)) counts[i]++;
  /** What's up in a set: what was up all kill, and those of the partly-up ones that are in it. */
  const upIn = (all: Record<string, unknown> = {}, partly: SimEnvironment['partialDebuffs'] = {}, set: string[]) => ({
    ...Object.fromEntries(Object.entries(all).filter(([field]) => !partly[field])),
    ...Object.fromEntries(set.flatMap((field) => (partly[field] ? [[field, partly[field].value]] : []))),
  });
  const hasBuffs = Object.keys(env.partialBuffs ?? {}).length > 0;
  return sets.flatMap(([key], i) => {
    const up = key ? key.split(',') : [];
    return counts[i] ? [{ debuffs: upIn(env.debuffs, env.partialDebuffs, up), ...(hasBuffs ? { raidBuffs: upIn(env.raidBuffs, env.partialBuffs, up) } : {}), iterations: counts[i] }] : [];
  });
}

/** Adds up the same things (actions, auras) of several sims; a second one with the same ID in a sim stays a second one. */
function byId<T extends { id: unknown }>(lists: T[][], merge: (same: { item: T; sim: number }[]) => T): T[] {
  const groups = new Map<string, { item: T; sim: number }[]>();
  lists.forEach((list, sim) => {
    const seen = new Map<string, number>();
    for (const item of list) {
      const { spellId, itemId, otherId, tag } = item.id as SimPlayerMetrics['actions'][number]['id'];
      const id = [spellId, itemId, otherId, tag].join();
      const nth = seen.get(id) ?? 0;
      seen.set(id, nth + 1);
      groups.set(`${id}#${nth}`, [...(groups.get(`${id}#${nth}`) ?? []), { item, sim }]);
    }
  });
  return [...groups.values()].map(merge);
}

/**
 * One result from the sims of each set of debuffs: averages by iterations, totals added up. `values` are moved to one
 * average per set: how far the sets lie apart is known, not noise, so it stays out of the ± (noise.ts).
 * `weight`: what a set counts for when that isn't its iterations (a shorter sim, whose whole iterations round the shares).
 */
export function mergeSims(parts: { result: SimDps; iterations: number; weight?: number }[]): SimDps {
  if (parts.length === 1) return parts[0].result;
  const weightOf = (p: (typeof parts)[number]) => p.weight ?? p.iterations;
  const total = parts.reduce((s, p) => s + weightOf(p), 0);
  const average = (of: (r: SimDps) => number) => parts.reduce((s, p) => s + of(p.result) * weightOf(p), 0) / total;
  const avg = average((r) => r.avg);
  const values = parts.every((p) => p.result.values?.length === p.iterations) ? parts.flatMap((p) => p.result.values!.map((v) => v - p.result.avg + avg)) : undefined;
  const perSecond = (key: 'threat' | 'dtps') => (parts[0].result.player[key] ? { [key]: { ...parts[0].result.player[key], avg: average((r) => r.player[key]?.avg ?? 0) } } : {});
  const actions = (lists: SimPlayerMetrics['actions'][]) => byId(lists, (same) => ({ ...same[0].item, targets: same.flatMap((x) => x.item.targets) }));
  const petCount = Math.max(...parts.map((p) => p.result.player.pets?.length ?? 0));
  const pets = Array.from({ length: petCount }, (_, i) => ({
    ...parts.find((p) => p.result.player.pets?.[i])!.result.player.pets![i],
    actions: actions(parts.map((p) => p.result.player.pets?.[i]?.actions ?? [])),
  }));
  const auraAverage = (same: { item: SimPlayerMetrics['auras'][number]; sim: number }[], key: 'uptimeSecondsAvg' | 'procsAvg') =>
    same.reduce((s, x) => s + (x.item[key] ?? 0) * weightOf(parts[x.sim]), 0) / total;
  return {
    avg,
    stdev: Math.sqrt(average((r) => r.stdev ** 2)),
    ...(values ? { values } : {}),
    player: {
      ...parts[0].result.player,
      ...perSecond('threat'),
      ...perSecond('dtps'),
      actions: actions(parts.map((p) => p.result.player.actions)),
      auras: byId(parts.map((p) => p.result.player.auras), (same) => ({ ...same[0].item, uptimeSecondsAvg: auraAverage(same, 'uptimeSecondsAvg'), procsAvg: auraAverage(same, 'procsAvg') })),
      ...(petCount ? { pets } : {}),
    },
  };
}

/**
 * Runs a sim with its iterations split over the debuff sets. Each set takes over the random numbers where the one
 * before stopped, so iteration i starts from the same ones in every sim, split or not, and they still pair (noise.ts).
 * `within`: a shorter sim to hold against one with that many iterations. It takes the first of each of that one's sets,
 * so every iteration has its twin there.
 */
export async function simWithDebuffs(run: (request: unknown) => Promise<SimDps>, opts: Parameters<typeof buildRequest>[0] & { within?: number }): Promise<SimDps> {
  const { within = opts.iterations, ...request } = opts;
  const share = opts.iterations / within;
  let done = 0;
  const jobs = debuffSets(opts.env, within).map(({ debuffs, raidBuffs = opts.env.raidBuffs, iterations: all }) => {
    const [first, iterations] = [done, Math.max(1, Math.round(all * share))];
    done += all;
    return run(buildRequest({ ...request, env: { ...opts.env, debuffs, raidBuffs }, iterations, firstIteration: first })).then((result) => ({ result, iterations, weight: all, first }));
  });
  const parts = await Promise.all(jobs);
  return { ...mergeSims(parts), seeds: parts.map((p) => [p.first, p.iterations]) };
}

/** What was detected, for the page: a partly-up debuff or totem with its uptime. */
export function detectedWithUptimes(env: SimEnvironment): string[] {
  const partial = [...Object.values(env.partialBuffs ?? {}), ...Object.values(env.partialDebuffs ?? {})];
  return [...env.detected.filter((d) => !partial.some((p) => p.label === d.replace(/ \(rank \d\)$/, ''))), ...partial.map((p) => `${p.label} (${Math.round(uptimeOf(p) * 100)}% of the kill)`)];
}

/** The share of the kill (0-1) a partly-up debuff was up; its bands don't overlap. */
export const uptimeOf = (d: { bands: [number, number][] }) => d.bands.reduce((s, [from, to]) => s + to - from, 0);
