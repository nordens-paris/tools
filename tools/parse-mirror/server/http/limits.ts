// How much each visitor (by address) may do in an hour, so one person can't use up the server's Warcraft Logs key or
// its memory for everyone.

const HOUR_MS = 60 * 60 * 1000;
/** Visitors remembered before those who stopped coming are forgotten. */
const VISITORS_KEPT = 10_000;

export class HourlyLimit {
  private uses = new Map<string, number[]>();

  constructor(readonly max: number) {}

  /**
   * Counts `weight` uses for this visitor if they fit in the last hour's `max`; false (and nothing counted) if they
   * don't. A request that weighs more than what's left is refused whole, so the limit is never passed.
   */
  spend(visitor: string, weight = 1, now = Date.now()): boolean {
    const hourAgo = now - HOUR_MS;
    if (this.uses.size > VISITORS_KEPT) for (const [ip, times] of this.uses) if (times.at(-1)! <= hourAgo) this.uses.delete(ip);
    const recent = (this.uses.get(visitor) ?? []).filter((t) => t > hourAgo);
    if (recent.length + weight > this.max) {
      this.uses.set(visitor, recent);
      return false;
    }
    for (let i = 0; i < weight; i++) recent.push(now);
    this.uses.set(visitor, recent);
    return true;
  }
}
