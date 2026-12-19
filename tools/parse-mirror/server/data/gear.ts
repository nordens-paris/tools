// Item ID aliases and tank stats on gear, without reading files at runtime: the tank analysis also
// runs in the browser (web/src/roleBrowser.ts), so the data comes in as an import.
import tankStats from '../../data/wowsims/tank-stats.json' with { type: 'json' };

/** Items whose ID in the logs differs from WoWSims' for the same item. None known in WoW Forever yet. */
const ITEM_ALIASES: Record<number, number> = {};
/** The WoWSims item ID for an item ID from a log. */
export const simItemId = (id: number) => ITEM_ALIASES[id] ?? id;

// Tank-relevant stats on items and enchants (str, agi, sta, def, dodge, parry, block...). WoW Forever has no gems.
type Stats = Record<string, number>;
const stats = tankStats as { items: Record<string, Stats>; gems?: Record<string, Stats>; enchants: Record<string, Stats>; shields?: number[] };
const shields = new Set(stats.shields ?? []);

/** Whether an item from a log is a shield. */
export const isShield = (id: number) => shields.has(simItemId(id));

/** Sum of the tank-relevant stats on a player's gear, gems and enchants (no set bonuses or procs). */
export function gearStats(gear: { id: number; permanentEnchant?: number; gems?: { id: number }[] }[]): Stats {
  const total: Stats = {};
  const add = (st?: Stats) => {
    for (const [k, v] of Object.entries(st ?? {})) total[k] = (total[k] ?? 0) + v;
  };
  for (const g of gear) {
    if (!g.id) continue;
    add(stats.items[simItemId(g.id)]);
    if (g.permanentEnchant) add(stats.enchants[g.permanentEnchant]);
    for (const gem of g.gems ?? []) add(stats.gems?.[gem.id]);
  }
  return total;
}
