// When Strength of Earth and Grace of Air were on a player. The log has no buff for either, but every cast carries the
// caster's own armor and attack power, and combatant info everyone's strength and agility at the pull. The two totems
// change those by exact amounts: on 42 kills, armor moving by Grace of Air's 154 or 168 to 170 and casters' attack power
// by Strength of Earth's 42 or 46 came up five times as often as any other step.
import type { WclEvent } from '../wcl/types.ts';
import { joinBands } from './auraSlots.ts';

export type Band = [number, number];
export type StatTotem = 'Strength of Earth' | 'Grace of Air';

/** The strength or agility each gives, by the totem's cast; the first is the best a trainer teaches, the other from a book. */
export const TOTEM_RANKS: Record<StatTotem, { cast: number; buff: number; stat: number }[]> = {
  'Strength of Earth': [{ cast: 10442, buff: 10441, stat: 42 }, { cast: 25361, buff: 25362, stat: 53 }],
  'Grace of Air': [{ cast: 10627, buff: 10626, stat: 77 }, { cast: 25359, buff: 25360, stat: 89 }],
};
/** Enhancing Totems makes both this much stronger (0 to 2 points). */
const TALENT = [1, 1.08, 1.15];
const KINGS = [1, 1.1];
/** Classes that get two attack power from a point of strength; the others get one. */
const TWO_PER_STRENGTH = /^(Warrior|Paladin|Shaman|Druid)/;

/**
 * The steps one player's stat makes when the totem comes or goes, one list per combination of Blessing of Kings and the
 * talent. The game rounds strength and agility, so each is one of two or three values.
 */
export function stepsOf(totem: StatTotem, icon: string, stat = TOTEM_RANKS[totem][0].stat): number[][] {
  // Two armor from a point of agility.
  const per = totem === 'Grace of Air' || TWO_PER_STRENGTH.test(icon) ? 2 : 1;
  return TALENT.flatMap((t) => KINGS.map((k) => [...new Set([Math.floor(stat * t * k), Math.ceil(stat * t * k)])].map((n) => n * per)));
}

export interface StatSample {
  /** Seconds from the pull. */
  t: number;
  armor: number;
  attackPower: number;
}

/** A player's own armor and attack power on each of their casts. */
export function statSamples(events: WclEvent[], source: number, start: number): StatSample[] {
  type Stats = { resourceActor?: number; armor?: number; attackPower?: number };
  return events
    .filter((e) => e.type === 'cast' && e.sourceID === source && e.timestamp >= start && (e as Stats).resourceActor === 1 && (e as Stats).armor !== undefined && (e as Stats).attackPower !== undefined)
    .map((e) => ({ t: (e.timestamp - start) / 1000, armor: (e as Stats).armor!, attackPower: (e as Stats).attackPower! }))
    .sort((a, b) => a.t - b.t);
}

/** This many casts with the totem and this many without it make a step; fewer can be two procs. */
const MIN_CASTS = 2;
/**
 * From the first cast that tells to the last, at least this share has to, or the pairs are chance: a warrior's procs give
 * dozens of attack powers. Casts outside don't count, as another buff ending for good (Battle Shout) leaves no pairs.
 */
const MIN_SHARE = 0.4;
/** The step itself has to show, between two casts at most this far apart. */
const STEP_SEC = 10;

/**
 * Which of a player's casts had the totem, by its step: a value counts as with it when the same player also had exactly
 * the step less, and as without it when they also had the step more. Other buffs (a proc's armor) come and go in both
 * states, so they don't matter. Nothing when the value never made the step: it was on, or off, all along.
 */
export function totemCasts(totem: StatTotem, samples: StatSample[], icon: string, stat?: number): { t: number; on: boolean }[] {
  const value = (s: StatSample) => (totem === 'Grace of Air' ? s.armor : s.attackPower);
  const values = new Set(samples.map(value));
  let best: { t: number; on: boolean }[] = [];
  for (const steps of stepsOf(totem, icon, stat)) {
    const casts = samples.flatMap((s) => {
      const on = steps.some((d) => values.has(value(s) - d));
      const off = steps.some((d) => values.has(value(s) + d));
      return on === off ? [] : [{ t: s.t, on }];
    });
    const stepped = samples.some((s, i) => i > 0 && s.t - samples[i - 1].t <= STEP_SEC && steps.includes(Math.abs(value(s) - value(samples[i - 1]))));
    const between = samples.filter((s) => s.t >= (casts[0]?.t ?? 0) && s.t <= (casts.at(-1)?.t ?? 0)).length;
    const enough = stepped && casts.length >= between * MIN_SHARE && casts.filter((c) => c.on).length >= MIN_CASTS && casts.filter((c) => !c.on).length >= MIN_CASTS;
    if (enough && casts.length > best.length) best = casts;
  }
  return best;
}

/** The casts as bands: each state holds until a cast shows the other one, the first from the pull. */
export function bandsOf(casts: { t: number; on: boolean }[], durationSec: number): Band[] {
  const bands: Band[] = [];
  let from: number | undefined = casts[0]?.on ? 0 : undefined;
  for (const c of casts) {
    if (c.on) from ??= c.t;
    else if (from !== undefined) {
      if (c.t > from) bands.push([from, c.t]);
      from = undefined;
    }
  }
  if (from !== undefined && from < durationSec) bands.push([from, durationSec]);
  return bands;
}

/**
 * Whether the totem stood at the pull, from the strength or agility of the raid's cloth wearers in the combatant info:
 * their gear has neither, so it is 40 to 70 strength without Strength of Earth and 90 to 118 with it, and 50 to 105
 * agility without Grace of Air and 130 to 190 with it (42 kills). Undefined when no cloth wearer is clearly either.
 */
export function upAtPull(totem: StatTotem, infos: { icon: string; strength?: number; agility?: number }[]): boolean | undefined {
  const [off, on] = totem === 'Grace of Air' ? [108, 128] : [72, 85];
  const seen = infos
    .filter((i) => /^(Mage|Priest|Warlock)/.test(i.icon))
    .map((i) => (totem === 'Grace of Air' ? i.agility : i.strength))
    .filter((v): v is number => v !== undefined && v > 0 && (v <= off || v >= on));
  // One is enough: someone still running in is out of its range.
  return seen.length ? seen.some((v) => v >= on) : undefined;
}

/** A gap or stretch this short isn't enough to say the player should have gained or lost the totem in it. */
const CLEAR_SEC = 8;

/**
 * When one player had the totem, given when the raid did. Without a step of their own: they had it with the raid when
 * nothing shows otherwise, and never when they cast both while the raid had it and while it hadn't, unchanged.
 */
export function playerBands(casts: { t: number; on: boolean }[], samples: StatSample[], raid: Band[], durationSec: number): Band[] {
  if (casts.length) return bandsOf(casts, durationSec);
  const inside = (t: number) => raid.some(([a, b]) => t >= a + CLEAR_SEC && t <= b - CLEAR_SEC);
  const outside = (t: number) => raid.every(([a, b]) => t <= a - CLEAR_SEC || t >= b + CLEAR_SEC);
  const both = samples.filter((s) => inside(s.t)).length >= MIN_CASTS && samples.filter((s) => outside(s.t)).length >= MIN_CASTS;
  return both ? [] : raid;
}

/** With no more than this share of the players making the step, it's them who moved: the totem stayed as it was at the pull. */
const FEW = 1 / 3;

/**
 * When the totem stood anywhere in the raid. `players`: what each one's casts show (totemCasts), empty for those whose
 * stats never made the step. While most never did, it stayed as at the pull; otherwise it stood while at least `least` of
 * the others had it. Undefined when neither a cast nor the pull says anything.
 */
export function raidBands(players: { t: number; on: boolean }[][], atPull: boolean | undefined, durationSec: number, least = 1): Band[] | undefined {
  const known = players.filter((p) => p.length);
  if (!known.length && atPull === undefined) return undefined;
  if (atPull !== undefined && known.length <= players.length * FEW) return atPull ? [[0, durationSec]] : [];
  const need = Math.min(least, known.length);
  // On and off per player, swept in order of time.
  const edges = known.flatMap((p) => bandsOf(p, durationSec)).flatMap(([a, b]) => [{ t: a, by: 1 }, { t: b, by: -1 }]);
  edges.sort((a, b) => a.t - b.t || b.by - a.by);
  const up: Band[] = [];
  let count = 0;
  let from: number | undefined;
  for (const e of edges) {
    count += e.by;
    if (count >= need) from ??= e.t;
    else if (from !== undefined) {
      if (e.t > from) up.push([from, e.t]);
      from = undefined;
    }
  }
  return joinBands(up);
}
