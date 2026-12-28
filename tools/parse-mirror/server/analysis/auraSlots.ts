// Auras that share one slot in WoW Forever: they don't overwrite each other and can all be up at once, but only the
// strongest works (the sim puts them in one category). What counts is the slot's uptime: the time any of them was up.

export interface AuraSlot {
  /** The row's name on the raid, guild and tank pages. */
  name: string;
  /** The log's names of the auras in the slot. */
  members: string[];
}

/** Boss debuffs, by the sim's categories (sim/core/buffs/debuffs_auto_gen.go). */
export const DEBUFF_SLOTS: AuraSlot[] = [
  // MinorArmorReduction.
  { name: 'Faerie Fire or Curse of Recklessness', members: ['Faerie Fire', 'Faerie Fire (Feral)', 'Curse of Recklessness'] },
  // Demoralizing: the boss's attack power. A priest's Hex of Weakness, a bat's Demoralizing Screech and a paladin's
  // Vindication fill it too.
  { name: 'Demoralizing Shout or Roar', members: ['Demoralizing Shout', 'Demoralizing Roar', 'Hex of Weakness', 'Demoralizing Screech', 'Vindication'] },
];

/** Raid buffs (sim/core/buffs/buffs_auto_gen.go): either one gives the whole raid its crit. */
export const BUFF_SLOTS: AuraSlot[] = [{ name: 'Leader of the Pack or Moonkin Aura', members: ['Leader of the Pack', 'Moonkin Aura'] }];

/** The slot an aura or a slot name stands for, or none. */
export const slotFor = (slots: AuraSlot[], name: string) => slots.find((s) => s.name === name || s.members.includes(name));

/** The bands with overlapping ones joined, in order ([from, to] pairs in any one unit). */
export function joinBands(bands: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [from, to] of [...bands].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** How long the bands cover together, overlaps counted once. */
export const coveredLength = (bands: [number, number][]) => joinBands(bands).reduce((s, [from, to]) => s + to - from, 0);

/** The time a log table's auras were up together (ms), from their bands; without bands the longest one's. */
export function tableUptime(auras: { totalUptime: number; bands?: { startTime: number; endTime: number }[] }[]): number {
  return auras.length && auras.every((a) => a.bands)
    ? coveredLength(auras.flatMap((a) => a.bands!.map((b): [number, number] => [b.startTime, b.endTime])))
    : Math.max(0, ...auras.map((a) => a.totalUptime));
}
