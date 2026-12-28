// The potion against the boss's creature type (Potion of Elemental Purging: 105 spell damage against Elementals, 5 minutes).
// Raiders drink it before the pull. Warcraft Logs' buff table then mostly has it, but not always: of four top warlocks on
// Old Gloomlurker, one had it 100 s before the pull in the log and not in the table, and two hit the boss (and not his
// adds) as hard as with it, with nothing in the log at all. Those two stay without.
import type { AuraUptime } from '../../shared/types.ts';
import { POTION_COOLDOWN_SEC, SLAYER_SEC } from '../data/consumes.ts';
import type { WclEvent } from '../wcl/types.ts';

const round = (sec: number) => Math.round(sec * 10) / 10;

/** The potion's buff on a fight from the log before the pull, for when the buff table doesn't have it. */
export function slayerFromLog(events: WclEvent[], buff: number, target: number, start: number, end: number): AuraUptime | undefined {
  const last = events
    .filter((e) => e.targetID === target && e.ability?.guid === buff && e.timestamp < start)
    .sort((a, b) => a.timestamp - b.timestamp)
    .at(-1);
  if (!last?.ability || (last.type !== 'applybuff' && last.type !== 'refreshbuff')) return undefined;
  const off = events.find((e) => e.targetID === target && e.ability?.guid === buff && e.type === 'removebuff' && e.timestamp >= start)?.timestamp ?? Infinity;
  const upSec = (Math.min(last.timestamp + SLAYER_SEC * 1000, off, end) - start) / 1000;
  if (upSec <= 0) return undefined;
  return {
    id: buff,
    name: last.ability.name,
    icon: last.ability.abilityIcon?.replace(/\.jpg$/, ''),
    uptimePct: Math.min(100, (upSec / ((end - start) / 1000)) * 100),
    uses: 1,
    starts: [0],
    bands: [[0, round(upSec)]],
  };
}

/**
 * How long before the pull it was drunk, for a buff that was up at the pull: from the log, or from when it ran out. One that
 * lasted the whole kill can have been drunk any time that allows: as early as that, up to the potions' cooldown, which is
 * what leaves the next potion free soonest.
 */
export function drunkBefore(aura: AuraUptime | undefined, events: WclEvent[], target: number, start: number, durationSec: number): { sec: number; again?: true } | undefined {
  const starts = aura?.bands?.map(([from]) => from) ?? aura?.starts ?? [];
  if (!aura || !starts.length || starts[0] > 1) return undefined;
  const later = starts.slice(1);
  // Without the bands (the buff table keeps the starts): what the later ones leave of the time it was up.
  const upTo = aura.bands?.[0][1] ?? (aura.uptimePct / 100) * durationSec - later.reduce((sum, from, i) => sum + Math.min(SLAYER_SEC, (later[i + 1] ?? durationSec) - from), 0);
  const again = later.length ? { again: true as const } : {};
  const logged = events.filter((e) => e.targetID === target && e.ability?.guid === aura.id && e.type !== 'removebuff' && e.timestamp < start && e.timestamp > start - SLAYER_SEC * 1000).map((e) => (start - e.timestamp) / 1000);
  const sec = logged.length ? Math.min(...logged) : upTo < durationSec - 1 ? SLAYER_SEC - upTo : Math.min(SLAYER_SEC - durationSec, POTION_COOLDOWN_SEC);
  return { sec: Math.min(SLAYER_SEC - 1, Math.max(1, round(sec))), ...again };
}
