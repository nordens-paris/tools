// How much each visitor (by address) may do in an hour, so one person can't use up the server's Warcraft Logs key or
// its memory for everyone.

/**
 * Whose word is taken for who's asking (Express's `trust proxy`): the host's own proxies and Cloudflare, which Render has
 * in front of every site. Both add an address to X-Forwarded-For: "the visitor, Cloudflare" there, one address behind
 * Caddy. The visitor is the last one that isn't on this list, so whatever a visitor writes in the header themselves,
 * further left, counts for nothing. Cloudflare's addresses are from https://www.cloudflare.com/ips (December 2026).
 */
export const TRUSTED_PROXIES = [
  'loopback',
  'linklocal',
  'uniquelocal',
  ...'173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20'.split(' '),
  ...'197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22'.split(' '),
  ...'2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32'.split(' '),
];

const HOUR_MS = 60 * 60 * 1000;
/** Visitors remembered before those who stopped coming are forgotten. */
const VISITORS_KEPT = 10_000;

export class HourlyLimit {
  private uses = new Map<string, number[]>();

  constructor(readonly max: number) {}

  /**
   * Counts `weight` uses for this visitor if they fit in the last hour's `max`; false (and nothing counted) if they
   * don't. A request that weighs more than what's left is refused whole.
   */
  spend(visitor: string, weight = 1, now = Date.now()): boolean {
    const hourAgo = now - HOUR_MS;
    if (this.uses.size > VISITORS_KEPT) for (const [ip, times] of this.uses) if (times.at(-1)! <= hourAgo) this.uses.delete(ip);
    const recent = (this.uses.get(visitor) ?? []).filter((t) => t > hourAgo);
    if (recent.length + weight > this.max) {
      this.uses.set(visitor, recent);
      return false;
    }
    this.uses.set(visitor, recent);
    this.charge(visitor, weight, now);
    return true;
  }

  /** Counts uses that turned out to be needed, also past the limit: the next request is then refused. */
  charge(visitor: string, weight = 1, now = Date.now()) {
    const uses = this.uses.get(visitor) ?? [];
    for (let i = 0; i < weight; i++) uses.push(now);
    this.uses.set(visitor, uses);
  }
}
