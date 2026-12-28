// The analysed player's own death on a kill, shown at the top of every analysis: the time they were dead counts as
// fight time in DPS and healing, so it explains a low number. A DPS player's Execution, idle time, casts
// and uptimes leave it out, and the DPS gap has it as a part of its own.

/** Seconds into the kill: the player's first death, and their first cast after it if a resurrection brought them back. */
export interface OwnDeath {
  atSec: number;
  backAtSec?: number;
}

/** A hunter acting again this soon after a logged death had feigned it: no resurrection is that fast. */
const FEIGN_DEATH_MS = 10_000;
/**
 * Spirit of Redemption: a Holy priest who dies heals on as a spirit for 15 s, and the log shows a death at each end. A
 * second death this soon after the first is the real one.
 */
const SPIRIT_OF_REDEMPTION_MS = 16_000;

/**
 * The player's first death between `start` and `end` (log timestamps, ms) and, from their casts, when they acted again.
 * A cast within a second of the death is from before it (the log can put it after). `feignDeath`: a hunter, whose
 * Feign Death the log shows as a death; one they acted again soon after is skipped. `spiritOfRedemption`: a priest,
 * whose death as a spirit comes 15 s after the first.
 */
export function ownDeathOf(
  deaths: number[],
  casts: number[],
  start: number,
  end: number,
  { feignDeath = false, spiritOfRedemption = false }: { feignDeath?: boolean; spiritOfRedemption?: boolean } = {},
): OwnDeath | undefined {
  const nextCast = (t: number) => casts.filter((c) => c > t + 1000 && c <= end).sort((a, b) => a - b)[0];
  const inFight = deaths.filter((t) => t >= start && t <= end).sort((a, b) => a - b);
  let died = inFight.find((t) => !feignDeath || !(nextCast(t) - t < FEIGN_DEATH_MS));
  const spirit = spiritOfRedemption && died !== undefined ? inFight.find((t) => t > died! && t - died! <= SPIRIT_OF_REDEMPTION_MS) : undefined;
  if (spirit !== undefined) died = spirit;
  if (died === undefined) return undefined;
  // A priest's casts right after the death are the spirit's (the kill can end before its own death is logged).
  const back = nextCast(died + (spiritOfRedemption ? SPIRIT_OF_REDEMPTION_MS - 1000 : 0));
  const sec = (t: number) => Math.round((t - start) / 100) / 10;
  return { atSec: sec(died), ...(back !== undefined ? { backAtSec: sec(back) } : {}) };
}

/** When a player was dead, from each death until their first cast after it (`to` is Infinity when they never acted again). */
export function deadSpans(deaths: number[], casts: number[], { spiritOfRedemption = false }: { spiritOfRedemption?: boolean } = {}): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = [];
  const at = [...deaths].sort((a, b) => a - b);
  const acted = [...casts].sort((a, b) => a - b);
  for (const [i, t] of at.entries()) {
    // Still dead from the one before.
    if (spans.length && t < spans.at(-1)!.to) continue;
    // A priest's spirit heals on: their death is the one that ends it.
    if (spiritOfRedemption && at[i + 1] - t <= SPIRIT_OF_REDEMPTION_MS) continue;
    const from = t + (spiritOfRedemption && !(t - at[i - 1] <= SPIRIT_OF_REDEMPTION_MS) ? SPIRIT_OF_REDEMPTION_MS - 1000 : 0);
    spans.push({ from: t, to: acted.find((c) => c > from + 1000) ?? Infinity });
  }
  return spans;
}

/** Seconds the player was dead on a kill of `durationSec`. */
export const deadSec = (d: OwnDeath, durationSec: number) => Math.max(0, (d.backAtSec ?? durationSec) - d.atSec);

/** The share of the kill a player was alive for. At least a quarter: a few seconds say little about the rest. */
export const aliveShare = (m: { deadSec?: number; durationSec: number }) => (m.durationSec ? Math.max(0.25, 1 - (m.deadSec ?? 0) / m.durationSec) : 1);

/** Dead for good this far into the kill, a player had little or none of its execute phase (the boss's last 20%). */
const EXECUTE_FROM = 0.85;
export const missedExecute = (p: { durationSec: number; diedAtSec?: number; backAtSec?: number }) =>
  p.diedAtSec !== undefined && p.backAtSec === undefined && p.diedAtSec < p.durationSec * EXECUTE_FROM;

/** Seconds a DPS player (PlayerFight) was alive on the kill. */
export const aliveSec = (p: { durationSec: number; diedAtSec?: number; backAtSec?: number }) =>
  p.durationSec - (p.diedAtSec === undefined ? 0 : deadSec({ atSec: p.diedAtSec, backAtSec: p.backAtSec }, p.durationSec));
