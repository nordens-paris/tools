// A warlock's Infernal (Inferno): the sim can't summon one, so what it's worth is measured from the group's kills.
import type { CooldownUse, Finding, PlayerFight } from '../../shared/types.ts';
import type { WclReader } from '../wcl/reader.ts';
import type { WclFightsResponse } from '../wcl/types.ts';
import { median } from './stats.ts';

export const INFERNO = 'Inferno';
const INFERNO_ID = 1122;
const COOLDOWN_SEC = 3600;
/** The Infernal obeys for 5 minutes. */
const LASTS_SEC = 300;
/**
 * What it costs in casting time: the 2 s cast, and about two Life Taps (1.5 s each) for its mana, all of a warlock's
 * base mana (1,373; a Life Tap gives 700-900 with raid gear).
 */
const COST_SEC = 5;

const infernalOf = (p: PlayerFight) => p.pets?.find((x) => x.summon === INFERNO && x.damage > 0);
const castAt = (p: PlayerFight) => p.cooldowns.find((c) => c.name === INFERNO)?.times[0];

/** Whether the player had an Infernal on the kill, by its damage or its cast. */
export const usedInfernal = (p: PlayerFight) => !!infernalOf(p) || castAt(p) !== undefined;

/** The cooldowns with an Infernal summoned before the pull, whose cast isn't in the fight, as a use at 0 s. */
export function withPrepullInfernal(p: PlayerFight): CooldownUse[] {
  return infernalOf(p) && castAt(p) === undefined ? [...p.cooldowns, { name: INFERNO, icon: 'spell_shadow_summoninfernal.jpg', times: [0] }] : p.cooldowns;
}

/** Another use of Inferno in the same log: the fight it was on (or none), and seconds from it to this pull (negative: after the pull). */
export interface InfernoUse {
  fight?: string;
  beforePullSec: number;
}

/** When the player cast Inferno anywhere in the log. One request. */
export async function infernoUses(client: Pick<WclReader, 'events'>, report: string, fights: WclFightsResponse, fightId: number, name: string): Promise<InfernoUse[]> {
  const pull = fights.fights.find((f) => f.id === fightId)!.start_time;
  const end = Math.max(0, ...fights.fights.map((f) => f.end_time));
  const events = await client.events('casts', report, 0, end, { filter: `type="cast" and ability.id=${INFERNO_ID} and source.name="${name.replace(/"/g, '\\"')}"` });
  return events.map((e) => ({
    fight: fights.fights.find((f) => f.boss && e.timestamp >= f.start_time && e.timestamp <= f.end_time)?.name,
    beforePullSec: (pull - e.timestamp) / 1000,
  }));
}

/**
 * What an Infernal would have added to your DPS: its landing (logged as the warlock's own Inferno) and its damage per
 * second out, the group's medians, over your kill from when they summon it, less the casting time it costs you.
 */
export function infernalWorth(you: PlayerFight, top: PlayerFight[]) {
  const users = top.flatMap((p) => {
    const pet = infernalOf(p);
    const at = castAt(p) ?? 0;
    const out = Math.min(LASTS_SEC, p.durationSec - at);
    if (!pet || out <= 0) return [];
    // Everything of Inferno's is what's left out of the DPS the sims are compared with (spec.sim.unmodeledDamage).
    const total = Math.max(pet.damage, (p.dps - p.simComparableDps) * p.durationSec);
    return [{ at, landing: total - pet.damage, perSec: pet.damage / out, dps: total / p.durationSec }];
  });
  if (!users.length || !you.durationSec) return undefined;
  const at = median(users.map((u) => u.at));
  const out = Math.max(0, Math.min(LASTS_SEC, you.durationSec - at));
  const gross = out ? (median(users.map((u) => u.landing)) + median(users.map((u) => u.perSec)) * out) / you.durationSec : 0;
  const cost = (COST_SEC / you.durationSec) * you.dps;
  return { users: users.length, at, theirs: median(users.map((u) => u.dps)), gross, cost, net: gross - cost };
}

/** Fewer than this many of the group with an Infernal is too few to measure it well: then it's a minor finding. */
const MIN_USERS = 3;

/**
 * No Infernal on a boss where the group summoned one (so it works there: Inferno is outdoors only). `uses`: your other
 * Infernos in the log, undefined when they couldn't be read. One within the hour before the pull means it wasn't ready.
 */
export function infernalFindings(you: PlayerFight, top: PlayerFight[], group: string, uses?: InfernoUse[]): Finding[] {
  if (usedInfernal(you)) return [];
  const worth = infernalWorth(you, top);
  if (!worth) return [];
  const dps = Math.round(worth.net);
  const did = `${worth.users} of ${top.length} ${group} summoned one, for a median of ${Math.round(worth.theirs)} DPS`;
  const on = (u: InfernoUse) => (u.fight ? `on ${u.fight}` : 'between bosses');
  const minutes = (sec: number) => `${Math.max(1, Math.round(sec / 60))} min`;
  const before = uses?.filter((u) => u.beforePullSec > 0 && u.beforePullSec < COOLDOWN_SEC).sort((a, b) => a.beforePullSec - b.beforePullSec)[0];
  if (before) {
    return [
      {
        severity: 'info',
        area: 'Cooldowns',
        title: 'Your Infernal was on cooldown',
        detail: `${did} here. You had cast Inferno ${on(before)} ${minutes(before.beforePullSec)} before this pull, and it has a 1-hour cooldown.`,
      },
    ];
  }
  // Not worth its cast on this kill (a very short one).
  if (dps < 1) return [];
  const after = uses?.filter((u) => u.beforePullSec <= 0 && -u.beforePullSec < COOLDOWN_SEC).sort((a, b) => b.beforePullSec - a.beforePullSec)[0];
  const share = you.dps ? worth.net / you.dps : 0;
  const severity = worth.users < MIN_USERS || share < 0.02 ? 'low' : worth.users >= top.length / 2 && share >= 0.08 ? 'high' : 'medium';
  return [
    {
      severity,
      area: 'Cooldowns',
      title: 'No Infernal',
      detail:
        `${did}. On your kill that's about ${Math.round(worth.gross)} DPS, or ${dps} after the casting time it costs you (a 2 s cast, and Life Taps for its mana). ` +
        'Measured from their logs: the sim can’t summon one. ' +
        (after ? `You used yours ${on(after)} ${minutes(-after.beforePullSec)} after this pull, so with its 1-hour cooldown it's one or the other. ` : 'It has a 1-hour cooldown, so pick the boss it does most on. ') +
        'It takes an Infernal Stone and works outdoors only.',
      fix: {
        title: 'Summon your Infernal',
        text: after ? `${worth.users} of ${top.length} ${group} did. You saved yours for ${after.fight ?? 'later'}.` : `${worth.users} of ${top.length} ${group} did, ${worth.at < 5 ? 'at the pull' : `about ${Math.round(worth.at)} s in`}.`,
        dps,
      },
    },
  ];
}
