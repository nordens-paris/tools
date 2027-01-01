// What-ifs that swap one thing in from the players you're compared with: the enchants you're missing, their talents, when
// they use their cooldowns and what they weave into the rotation.
import { WCL_SLOTS, type PlayerFightRaw } from '../analysis/collect.ts';
import { fmtClock, median, mostCommon } from '../analysis/stats.ts';
import { ENCHANT_SLOTS, enchantable, enchantInfo, enchantLabel, itemInfo } from '../data/db.ts';
import { noDpsTalents, talentPoints } from '../data/talents.ts';
import { castOften, type SpecConfig } from '../specs/types.ts';
import type { WclGear } from '../wcl/types.ts';

import { cantCast, setupFromRaw, weavesOf, type SimPlayerSetup } from './request.ts';

/** Most of the group: as many as a missing enchant is a finding for (server/analysis/findings.ts). */
const most = (count: number, of: number) => count >= Math.ceil(of * 0.6);
const slotIndex = new Map(Object.entries(WCL_SLOTS).map(([index, slot]) => [slot, Number(index)]));
/** Two-handers have enchants of their own. */
const isTwoHander = (g: WclGear | undefined) => itemInfo(g?.id ?? 0)?.h === 4;

/** Your gear with the usual enchant on each slot where you have none and most of the group do. Undefined when none is missing. */
export function withMissingEnchants(you: PlayerFightRaw, top: PlayerFightRaw[]): { gear: WclGear[]; changes: string[] } | undefined {
  const others = top.filter((t) => t.combatant);
  if (!you.combatant || !others.length) return undefined;
  const gear = [...you.combatant.gear];
  const changes: string[] = [];
  for (const slot of ENCHANT_SLOTS) {
    const i = slotIndex.get(slot)!;
    const mine = gear[i];
    if (!mine?.id || mine.permanentEnchant || !enchantable(slot, mine.id)) continue;
    const theirs = others.map((t) => t.combatant!.gear[i]).filter((g) => g?.permanentEnchant);
    if (!most(theirs.length, others.length)) continue;
    // One WoWSims knows, for the same kind of weapon.
    const usable = theirs.filter((g) => enchantInfo(g!.permanentEnchant!) && (slot !== 'Main Hand' || isTwoHander(g) === isTwoHander(mine))).map((g) => g!.permanentEnchant!);
    const enchant = mostCommon(usable, String);
    if (!enchant) continue;
    gear[i] = { ...mine, permanentEnchant: enchant };
    changes.push(`${slot}: + ${enchantLabel(enchant, slot) ?? `enchant ${enchant}`}`);
  }
  return changes.length ? { gear, changes } : undefined;
}

/** Fewer points than this in other talents for DPS is a build of the same kind. */
const MIN_TALENT_DIFFERENCE = 3;

/**
 * Your setup with the group's usual talents: the build closest to all of theirs, which is a real player's and so one
 * that can be picked. Undefined without talents in the log, or when yours is about the same for DPS.
 */
export function withGroupTalents(you: PlayerFightRaw, top: PlayerFightRaw[], spec: SpecConfig): { player: SimPlayerSetup; changes: string[] } | undefined {
  // Dual wielders and players with a two-hander take other talents.
  const twoHander = (raw: PlayerFightRaw) => isTwoHander(raw.combatant?.gear[slotIndex.get('Main Hand')!]);
  const known = top.filter((t) => t.fight.talentSource === 'log' && twoHander(t) === twoHander(you));
  if (you.fight.talentSource !== 'log' || known.length < 3) return undefined;
  const pointsOf = (raw: PlayerFightRaw) => talentPoints(spec.className, raw.fight.talents);
  const apart = (a: Map<string, number>, b: Map<string, number>, skip?: Set<string>) => [...a].reduce((sum, [name, n]) => sum + (skip?.has(name) ? 0 : Math.abs(n - (b.get(name) ?? 0))), 0);
  const builds = known.map((raw) => ({ raw, points: pointsOf(raw) }));
  const distance = (b: (typeof builds)[number]) => builds.reduce((sum, other) => sum + apart(b.points, other.points), 0);
  const usual = builds.reduce((best, b) => (distance(b) < distance(best) ? b : best));
  const mine = pointsOf(you);
  const noDps = noDpsTalents(spec.key);
  if (apart(mine, usual.points, noDps) < MIN_TALENT_DIFFERENCE) return undefined;
  const { talents } = usual.raw.fight;
  const own = setupFromRaw({ ...you, fight: { ...you.fight, talents } }, spec);
  const theirs = setupFromRaw(usual.raw, spec);
  // A spell their talents give is one you'd cast, as they do. What they weave in with any talents is a what-if of its own.
  const weaves = new Set(weavesOf(spec).map((w) => w.cast));
  const casts = (setup: SimPlayerSetup) => setup.used?.used ?? [];
  const added = casts(theirs).filter((name) => !casts(own).includes(name) && !weaves.has(name));
  return {
    player: {
      ...own,
      skipSpells: own.skipSpells?.filter((id) => theirs.skipSpells?.includes(id)),
      used: {
        ...own.used!,
        used: [...casts(own), ...added],
        perMinute: { ...own.used?.perMinute, ...Object.fromEntries(added.map((name) => [name, theirs.used?.perMinute?.[name] ?? 0])) },
        ranks: { ...own.used?.ranks, ...Object.fromEntries(added.flatMap((name) => (theirs.used?.ranks?.[name] ? [[name, theirs.used.ranks[name]]] : []))) },
      },
    },
    changes: [...mine].flatMap(([name, n]) => {
      const to = usual.points.get(name) ?? 0;
      return n === to || noDps.has(name) ? [] : [`${name}: ${n} → ${to}`];
    }),
  };
}

/** First uses this close to theirs are the same. */
const SAME_USE_SEC = 10;

/**
 * Your setup with the big cooldowns (those the sims use when the log did) first used when most of the group first did, in
 * seconds: a boss's phase comes by the clock. Whether that's better on your kill is for the sim to say.
 */
export function withGroupCooldowns(you: PlayerFightRaw, top: PlayerFightRaw[], spec: SpecConfig): { player: SimPlayerSetup; changes: string[] } | undefined {
  const own = setupFromRaw(you, spec);
  const first = (raw: PlayerFightRaw, name: string) => raw.fight.cooldowns.find((c) => c.name === name)?.times[0];
  const changes: string[] = [];
  const used: string[] = [];
  const cooldowns = own.timing.cooldowns.map((mine, i) => {
    const { name, prepullSec, onlyIfUsed } = spec.sim.timedCooldowns![i];
    const theirs = top.map((t) => first(t, name)).filter((t) => t !== undefined);
    if (!top.length || theirs.length < Math.max(2, top.length / 2) || mine.prepull || (onlyIfUsed && mine.atSec === undefined) || cantCast(you, spec, name)) return mine;
    const atSec = median(theirs);
    if (atSec >= you.fight.durationSec || (mine.atSec !== undefined && Math.abs(mine.atSec - atSec) <= SAME_USE_SEC)) return mine;
    const when = (sec: number) => (prepullSec && sec === 0 ? 'before the pull' : fmtClock(sec));
    changes.push(`${name}: ${mine.atSec === undefined ? 'not used' : when(mine.atSec)} → ${when(atSec)}`);
    used.push(name);
    return { ...mine, atSec };
  });
  if (!changes.length) return undefined;
  return { player: { ...own, timing: { ...own.timing, cooldowns }, used: { ...own.used!, used: [...new Set([...own.used!.used, ...used])] } }, changes };
}

/** Whose job it is, is the raid's plan. */
const RAID_DUTY = new Set(['Sunder Armor']);

/** Your setup with the abilities most of the group weave into the rotation (a warrior's Overpower, Rend and Hamstring), and without those most don't. */
export function withGroupWeaves(you: PlayerFightRaw, top: PlayerFightRaw[], spec: SpecConfig): { player: SimPlayerSetup; changes: string[] } | undefined {
  const own = setupFromRaw(you, spec);
  const timed = new Set(spec.sim.timedCooldowns?.map((c) => c.name));
  const does = (setup: SimPlayerSetup, w: { cast: string; once: boolean }) => (w.once ? setup.used!.used.includes(w.cast) : castOften(setup.used!, w.cast));
  const others = top.map((t) => setupFromRaw(t, spec));
  if (others.length < 3) return undefined;
  const swaps = weavesOf(spec)
    .filter((w) => !timed.has(w.cast) && !RAID_DUTY.has(w.cast))
    .flatMap((w) => {
      const users = others.filter((o) => does(o, w)).length;
      const add = most(users, others.length);
      return add === does(own, w) || (!add && !most(others.length - users, others.length)) ? [] : [{ ...w, add, users }];
    });
  if (!swaps.length) return undefined;
  // Without a rate it counts as part of the rotation (castOften).
  const perMinute = { ...own.used!.perMinute };
  for (const s of swaps) delete perMinute[s.cast];
  const without = own.used!.used.filter((name) => !swaps.some((s) => s.cast === name));
  return {
    player: { ...own, used: { ...own.used!, used: [...without, ...swaps.filter((s) => s.add).map((s) => s.cast)], perMinute } },
    changes: swaps.map((s) => `${s.cast}: ${s.add ? `+ woven in, as ${s.users} of ${others.length} do` : `left out, as ${others.length - s.users} of ${others.length} do`}`),
  };
}
