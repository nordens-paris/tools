// The order of the whole-raid table: by a column, clicked on its heading.

/** `by`: the name, the column next to it, or a kill's fight id. `flip`: the other way round than a first click. */
export interface RaidSort {
  by: 'name' | 'total' | number;
  flip: boolean;
}

/** A click on a heading: that column first, then the other way round. */
export const clicked = (now: RaidSort | undefined, by: RaidSort['by']): RaidSort => ({ by, flip: now?.by === by && !now.flip });

/** Highest `value` first (names from A), players without one always last, and the same value by name. */
export function sortRaid<T>(rows: T[], { by, flip }: RaidSort, name: (row: T) => string, value: (row: T, by: 'total' | number) => number | undefined): T[] {
  const way = flip ? -1 : 1;
  const byName = (a: T, b: T) => name(a).localeCompare(name(b));
  if (by === 'name') return [...rows].sort((a, b) => way * byName(a, b));
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a, by), value(b, by)];
    if (x === undefined || y === undefined) return x === y ? byName(a, b) : x === undefined ? 1 : -1;
    return way * (y - x) || byName(a, b);
  });
}
