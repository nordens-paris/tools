// How your consumables in one category compare with the group's.

export type ConsumeStatus = 'missing' | 'partly' | 'different' | 'same' | 'extra' | 'none';

/** Used by this share of the group, an item (or any item of the category) is the usual choice. */
const COMMON = 0.6;

/**
 * `mine`: your items in the category. `choices`: how many of the `n` compared used each item. `users`: how many used any.
 * `missing`: what most of them had on top of an item you share with them, like a second elixir.
 */
export function consumeStatus(mine: string[], choices: Map<string, number>, users: number, n: number): { status: ConsumeStatus; missing: [string, number][] } {
  const usual = (count: number) => n > 0 && count >= Math.ceil(n * COMMON);
  const sorted = [...choices].sort((a, b) => b[1] - a[1]);
  // Your pick counts as "same" if a fair share of the group use that exact item.
  const shared = mine.some((m) => (choices.get(m) ?? 0) >= Math.max(2, n * 0.4) || m === sorted[0]?.[0]);
  if (!mine.length) return { status: usual(users) ? 'missing' : 'none', missing: [] };
  if (shared) {
    const missing = sorted.filter(([name, count]) => usual(count) && !mine.includes(name));
    return { status: missing.length ? 'partly' : 'same', missing };
  }
  if (usual(users)) return { status: 'different', missing: [] };
  // With nobody to compare with, nothing is rare.
  return { status: n ? 'extra' : 'none', missing: [] };
}
