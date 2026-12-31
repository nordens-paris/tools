// What the players you're compared with do differently, from the logs alone: per ability the casts, the targets each hit
// lands on and the DPS, yours next to the group's median. No sim, so it holds where the sims fit a kill poorly.
import { aliveSec } from './death.ts';
import type { PlayerFight } from './types.ts';

/** One side of an ability: yours, or the group's median. */
export interface AbilitySide {
  /** Per second alive, like the casts: over the whole kill, a player who died would seem to hit too weakly with everything. */
  dps: number;
  /** The part of `dps` on adds. */
  addDps: number;
  /** Casts per minute alive; undefined for what has none (melee, procs, pets). */
  perMinute?: number;
  /** Hits per minute alive, for what has no casts. */
  hitsPerMinute: number;
  /** Targets hit at once, on average. 0 when it wasn't used. */
  targets: number;
  /** Ticks each cast of a channel or a DoT got. */
  ticksPerCast?: number;
}

export interface AbilityDiff {
  name: string;
  icon?: string;
  you: AbilitySide;
  group: AbilitySide;
  /** The group's median DPS minus yours. */
  gap: number;
  /** How many of the group used it. */
  users: number;
  /** Channelled: a cast with fewer ticks was cut short. */
  channel?: true;
  /** Damage on charmed raid members: nothing to copy. */
  onRaid?: true;
  /** You and most of the group only cast it on this proc: how often it came a minute alive, and what gives it. */
  proc?: { name: string; fedBy: string[]; you: number; group: number; /** You cast it as often as the proc came, or as good as. */ used: boolean };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return !s.length ? 0 : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Fewer than this share of theirs is a real difference in casts, targets or damage per cast. */
const FEWER = 0.8;

/** The row for damage on raid members a boss had charmed. */
export const CHARMED = 'Charmed raid members';

/** An ability's name for the page, and the cast behind its damage: the log calls Hellfire's burn "Hellfire Effect". */
export const abilityLabel = (name: string) => name.replace(/^Pet: /, '').replace(/ Effect$/, '');

function sideOf(p: PlayerFight, name: string): AbilitySide {
  const d = p.abilityDamage?.find((a) => a.name === name);
  const cast = [name, name.replace(/ Effect$/, '')].flatMap((n) => p.casts.find((c) => c.name === n) ?? [])[0];
  const alive = aliveSec(p);
  return {
    dps: d && alive > 0 ? d.damage / alive : 0,
    addDps: d && alive > 0 ? d.addDamage / alive : 0,
    ...(cast ? { perMinute: cast.perMinute } : {}),
    hitsPerMinute: d && alive > 0 ? (d.hits * 60) / alive : 0,
    targets: d?.targets ?? 0,
    ...(d?.ticks && cast?.casts ? { ticksPerCast: d.ticks / cast.casts } : {}),
  };
}

/** The proc a spell waits for, when that's how you and most of those who cast it play it. */
function procOf(you: PlayerFight, group: PlayerFight[], name: string): AbilityDiff['proc'] {
  const use = (p: PlayerFight) => p.procs?.find((x) => x.spell === name);
  const mine = use(you);
  const theirs = group.filter((p) => p.casts.some((c) => c.name === name));
  const waiting = theirs.filter((p) => use(p)?.only);
  if (!mine?.only || !waiting.length || waiting.length < theirs.length / 2) return undefined;
  const rate = (p: PlayerFight) => (aliveSec(p) > 0 ? (use(p)!.uses * 60) / aliveSec(p) : 0);
  // The last buff of a kill can have too few stacks for a cast when the boss dies, so one short is all of them.
  const used = mine.casts >= mine.uses - 1 || mine.casts >= FEWER * mine.uses;
  return { name: mine.proc, fedBy: mine.fedBy, you: rate(you), group: median(waiting.map(rate)), used };
}

/**
 * Every ability you or the group did damage with, biggest difference first (either way). Medians are over the whole
 * group, so what fewer than half of them use counts as 0; `targets` only over those who used it.
 */
export function abilityDiffs(you: PlayerFight, top: PlayerFight[]): AbilityDiff[] {
  const group = top.filter((p) => p.abilityDamage?.length);
  if (!you.abilityDamage?.length || !group.length) return [];
  const names = new Set([you, ...group].flatMap((p) => p.abilityDamage!.map((a) => a.name)));
  return [...names]
    .map((name): AbilityDiff => {
      const mine = sideOf(you, name);
      const theirs = group.map((p) => sideOf(p, name));
      const used = theirs.filter((s) => s.dps > 0);
      // A spell is one with casts when anyone's log has them: then no casts means 0, for you and for them. Not when
      // most of its users have none: a Windfury Totem someone set down themself does its damage on swings.
      const users = [mine, ...theirs].filter((s) => s.dps > 0);
      const hasCasts = users.filter((s) => s.perMinute !== undefined).length > users.length / 2;
      const icon = [you, ...group].flatMap((p) => p.abilityDamage!.find((a) => a.name === name)?.icon ?? [])[0];
      const dps = median(theirs.map((s) => s.dps));
      const ticks = used.flatMap((s) => s.ticksPerCast ?? []);
      const proc = procOf(you, group, name);
      const channel = [you, ...group].some((p) => p.abilityDamage!.find((a) => a.name === name)?.channel);
      return {
        name,
        ...(icon ? { icon } : {}),
        you: { ...mine, perMinute: hasCasts ? (mine.perMinute ?? 0) : undefined },
        group: {
          dps,
          addDps: median(theirs.map((s) => s.addDps)),
          ...(hasCasts ? { perMinute: median(theirs.map((s) => s.perMinute ?? 0)) } : {}),
          hitsPerMinute: median(theirs.map((s) => s.hitsPerMinute)),
          targets: median(used.map((s) => s.targets)),
          ...(ticks.length ? { ticksPerCast: median(ticks) } : {}),
        },
        gap: dps - mine.dps,
        users: used.length,
        ...(channel ? { channel } : {}),
        ...(proc ? { proc } : {}),
        ...(name === CHARMED ? { onRaid: true as const } : {}),
      };
    })
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap));
}

export type DiffReason = 'fewerProcs' | 'unused' | 'casts' | 'targets' | 'castsAndTargets' | 'fewerTicks' | 'perCast' | 'theySkip' | 'more' | 'even' | 'onRaid';

/** Your casts of a channel or a DoT ticked less often than theirs: channels cut short, DoTs renewed too soon or on a dying target. */
export const fewerTicks = ({ you, group }: AbilityDiff) => you.ticksPerCast !== undefined && (group.ticksPerCast ?? 0) >= 1.5 && you.ticksPerCast < FEWER * group.ticksPerCast!;

/** A channel you cut short, by its ticks a cast. */
export const cutShort = (diff: AbilityDiff) => !!diff.channel && fewerTicks(diff);

/** Why the DPS on an ability differs: what you did less of. */
export function diffReason(diff: AbilityDiff): DiffReason {
  const { you, group, gap } = diff;
  if (diff.onRaid) return 'onRaid';
  if (group.dps < 1) return 'theySkip';
  const uses = (s: AbilitySide) => s.perMinute ?? s.hitsPerMinute;
  const fewerCasts = uses(you) < FEWER * uses(group);
  // Nothing to cast more often: the proc came less.
  if (fewerCasts && gap > 0 && diff.proc?.used) return 'fewerProcs';
  if (you.dps <= 0) return 'unused';
  const fewerTargets = group.targets >= 1.5 && you.targets < FEWER * group.targets;
  if (gap <= 0) return -gap > 0.1 * group.dps ? 'more' : 'even';
  if (fewerCasts && fewerTargets) return 'castsAndTargets';
  if (fewerCasts) return 'casts';
  if (fewerTargets) return 'targets';
  if (fewerTicks(diff)) return 'fewerTicks';
  return gap > 0.1 * group.dps ? 'perCast' : 'even';
}

export interface AbilityFix {
  diff: AbilityDiff;
  reason: 'unused' | 'casts' | 'targets' | 'castsAndTargets' | 'fewerTicks';
  /** The DPS behind you that the missing casts, targets and ticks explain; the rest is gear, buffs and damage per hit. */
  dps: number;
}

/** What you did less of with an ability, as numbers: "0.3 casts a minute, theirs 4.0". Undefined when it isn't that. */
export function diffText(diff: AbilityDiff): string | undefined {
  const { you, group } = diff;
  const n = (x: number, digits: number) => x.toFixed(digits);
  const casts = group.perMinute === undefined ? undefined : `${n(you.perMinute ?? 0, 1)} casts a minute, theirs ${n(group.perMinute, 1)}`;
  const targets = `${n(you.targets, 0)} target${n(you.targets, 0) === '1' ? '' : 's'} at a time, theirs ${n(group.targets, 0)}`;
  switch (diffReason(diff)) {
    case 'unused':
      return group.perMinute ? `you didn’t cast it, they did ${n(group.perMinute, 1)} times a minute` : undefined;
    case 'casts':
      return casts;
    case 'fewerProcs':
      return `${n(diff.proc!.you, 1)} ${diff.proc!.name} procs a minute, theirs ${n(diff.proc!.group, 1)}`;
    case 'targets':
      return targets;
    case 'castsAndTargets':
      return casts ? `${casts}; ${targets}` : targets;
    case 'fewerTicks':
      return `${n(you.ticksPerCast!, 1)} ticks a cast, theirs ${n(group.ticksPerCast!, 1)}`;
    default:
      return undefined;
  }
}

/**
 * The ability the group gets most out of by casting it more often, on more targets or (a channel) for longer than you:
 * something to do, unlike a proc or a harder hit. `skip`: abilities another card covers. `bossOnly`: the adds have a card of their own, so only
 * the damage on the boss counts. Casting it takes the place of something else, so it's never worth more than what the
 * group is ahead with over all they cast: with none of that, your own choice was as good. `aliveShare`: the DPS here is per second
 * alive, and a card's is of the whole kill.
 */
export function abilityToFix(diffs: AbilityDiff[], opts: { minDps: number; skip?: string[]; bossOnly?: boolean; aliveShare?: number }): AbilityFix | undefined {
  const { minDps, skip = [], bossOnly, aliveShare = 1 } = opts;
  const part = (s: AbilitySide) => (bossOnly ? s.dps - s.addDps : s.dps);
  const ahead = diffs.filter((d) => d.group.perMinute !== undefined && !skip.includes(d.name)).reduce((sum, d) => sum + part(d.group) - part(d.you), 0);
  const fixes = diffs.flatMap((diff): AbilityFix[] => {
    const { you, group } = diff;
    const reason = diffReason(diff);
    if (group.perMinute === undefined || skip.includes(diff.name)) return [];
    if (reason !== 'unused' && reason !== 'casts' && reason !== 'targets' && reason !== 'castsAndTargets' && !(reason === 'fewerTicks' && cutShort(diff))) return [];
    // A spell for procs can't be cast more often than they came.
    const goal = diff.proc ? Math.min(group.perMinute, diff.proc.you) : group.perMinute;
    const lost = group.perMinute > 0 ? Math.min(1, Math.max(0, goal - (you.perMinute ?? 0)) / group.perMinute) : 0;
    const casts = 1 - lost;
    const targets = !bossOnly && group.targets >= 1.5 ? Math.min(1, you.targets / group.targets) : 1;
    const ticks = cutShort(diff) ? you.ticksPerCast! / group.ticksPerCast! : 1;
    const dps = aliveShare * Math.min(ahead, part(group) - part(you), part(group) * (1 - (reason === 'unused' && !diff.proc ? 0 : casts * targets * ticks)));
    return dps >= minDps ? [{ diff, reason, dps }] : [];
  });
  return fixes.sort((a, b) => b.dps - a.dps)[0];
}
