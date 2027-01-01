// A warlock's Infernal (Inferno). The sim casts it when the log did (spec.sim.timedCooldowns); what one you didn't summon is worth is measured from the group's kills.
import type { CooldownUse, Finding, PlayerFight } from '../../shared/types.ts';
import type { WclReader } from '../wcl/reader.ts';
import type { WclActor, WclFightsResponse } from '../wcl/types.ts';
import { median } from './stats.ts';

export const INFERNO = 'Inferno';
export const INFERNO_ID = 1122;
/** The Infernal's NPC ID, the same in every log language. */
const INFERNAL_NPC = 89;
const COOLDOWN_SEC = 3600;
/** The Infernal obeys for 5 minutes. */
const LASTS_SEC = 300;
/**
 * What it costs in casting time in the fight (before the pull it's next to nothing: the sims lose 0 to 5 DPS): the 2 s cast, and about two Life Taps (1.5 s each) for its mana, all of a warlock's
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

/**
 * When the player summoned an Infernal anywhere in the log: their Inferno casts, and the fights their Infernal was in
 * with no cast to explain it. A log has no casts between fights, so one summoned just before a pull shows only as the
 * pet; it counts from that pull. One request.
 */
export async function infernoUses(client: Pick<WclReader, 'events'>, report: string, fights: WclFightsResponse, fightId: number, player: Pick<WclActor, 'id' | 'name'>): Promise<InfernoUse[]> {
  const here = fights.fights.find((f) => f.id === fightId)!;
  const end = Math.max(0, ...fights.fights.map((f) => f.end_time));
  const events = await client.events('casts', report, 0, end, { filter: `type="cast" and ability.id=${INFERNO_ID} and source.name="${player.name.replace(/"/g, '\\"')}"` });
  const times = events.map((e) => e.timestamp);
  const petFights = new Set((fights.friendlyPets ?? []).filter((p) => p.petOwner === player.id && p.guid === INFERNAL_NPC).flatMap((p) => p.fights.map((f) => f.id)));
  for (const f of fights.fights.filter((x) => petFights.has(x.id)).sort((a, b) => a.start_time - b.start_time)) {
    if (!times.some((t) => t <= f.end_time && t >= f.start_time - LASTS_SEC * 1000)) times.push(f.start_time);
  }
  return times
    .sort((a, b) => a - b)
    .map((t) => {
      const on = fights.fights.find((f) => f.boss && t >= f.start_time && t <= f.end_time);
      return { fight: on && on.id !== here.id && on.boss === here.boss ? (on.start_time < here.start_time ? 'an earlier try' : 'a later try') : on?.name, beforePullSec: (here.start_time - t) / 1000 };
    });
}

/**
 * What an Infernal would have added to your DPS: its landing (logged as the warlock's own Inferno) and its damage per
 * second out, the group's medians, over your kill from when they summon it, less the casting time it costs you in the fight.
 */
export function infernalWorth(you: PlayerFight, top: PlayerFight[]) {
  const users = top.flatMap((p) => {
    const pet = infernalOf(p);
    const at = castAt(p) ?? 0;
    const out = Math.min(LASTS_SEC, p.durationSec - at);
    if (!pet || out <= 0) return [];
    const landing = p.abilityDamage?.find((a) => a.name === INFERNO)?.damage ?? 0;
    return [{ at, landing, perSec: pet.damage / out, dps: (landing + pet.damage) / p.durationSec }];
  });
  if (!users.length || !you.durationSec) return undefined;
  const at = median(users.map((u) => u.at));
  const out = Math.max(0, Math.min(LASTS_SEC, you.durationSec - at));
  const gross = out ? (median(users.map((u) => u.landing)) + median(users.map((u) => u.perSec)) * out) / you.durationSec : 0;
  const cost = at > 0 ? (COST_SEC / you.durationSec) * you.dps : 0;
  return { users: users.length, at, theirs: median(users.map((u) => u.dps)), gross, cost, net: gross - cost };
}

/** Fewer than this many of the group with an Infernal is too few to measure it well: then it's a minor finding. */
const MIN_USERS = 3;

/**
 * No Infernal on a boss where the group summoned one (so it works there: Inferno is outdoors only). `uses`: your other
 * Infernos in the log, undefined when they couldn't be read. One within the hour before the pull means it wasn't ready,
 * and one within the hour after means it was saved for that: only a note then, not something to fix.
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
        detail: `${did} here. You had summoned yours ${on(before)} ${minutes(before.beforePullSec)} before this pull, and it has a 1-hour cooldown.`,
      },
    ];
  }
  // Not worth its cast on this kill (a very short one).
  if (dps < 1) return [];
  const after = uses?.filter((u) => u.beforePullSec <= 0 && -u.beforePullSec < COOLDOWN_SEC).sort((a, b) => b.beforePullSec - a.beforePullSec)[0];
  if (after) {
    return [
      {
        severity: 'info',
        area: 'Cooldowns',
        title: 'You saved your Infernal',
        detail: `${did} here. You used yours ${on(after)} ${minutes(-after.beforePullSec)} after this pull, so with its 1-hour cooldown it's one or the other. Here it would have been worth about ${dps} DPS${worth.cost ? ', after the casting time it costs you' : ''}.`,
      },
    ];
  }
  const share = you.dps ? worth.net / you.dps : 0;
  const severity = worth.users < MIN_USERS || share < 0.02 ? 'low' : worth.users >= top.length / 2 && share >= 0.08 ? 'high' : 'medium';
  return [
    {
      severity,
      area: 'Cooldowns',
      title: 'No Infernal',
      detail:
        `${did}. On your kill that's about ${Math.round(worth.gross)} DPS${worth.cost ? `, or ${dps} after the casting time it costs you (a 2 s cast, and Life Taps for its mana)` : ', summoned before the pull as most of them did'}. ` +
        'Measured from their logs. ' +
        'It has a 1-hour cooldown, and you used none within an hour of this pull. ' +
        'It takes an Infernal Stone and works outdoors only.',
      fix: {
        title: 'Summon your Infernal',
        text: `${worth.users} of ${top.length} ${group} did, ${worth.at < 5 ? 'at the pull' : `about ${Math.round(worth.at)} s in`}.`,
        dps,
      },
    },
  ];
}
