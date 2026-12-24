// When auras were up, read from their events the way Warcraft Logs' buff and debuff tables read them, so a table
// doesn't need a request of its own.
import type { WclAura, WclEvent, WclTableAuras } from '../wcl/types.ts';

export const DEBUFF_EVENT_TYPES = ['applydebuff', 'applydebuffstack', 'refreshdebuff', 'removedebuff', 'removedebuffstack'];

/**
 * When one aura was up in a fight, from its events: per target (and copy of it) and source, up from the pull when its
 * first event takes it off or refreshes it. The bands of different targets and sources can overlap (coveredLength).
 */
export function auraBands(events: WclEvent[], start: number, end: number): [number, number][] {
  const bands: [number, number][] = [];
  /** Per target and source: since when it's up, or undefined while it's off. */
  const up = new Map<string, number | undefined>();
  for (const e of events) {
    if (e.timestamp < start || e.timestamp > end) continue;
    const key = `${e.targetID}/${e.targetInstance ?? 0}/${e.sourceID}`;
    const from = up.has(key) ? up.get(key) : e.type === 'applybuff' || e.type === 'applydebuff' ? undefined : start;
    if (e.type !== 'removebuff' && e.type !== 'removedebuff') up.set(key, from ?? e.timestamp);
    else {
      if (from !== undefined) bands.push([from, e.timestamp]);
      up.set(key, undefined);
    }
  }
  for (const from of up.values()) if (from !== undefined) bands.push([from, end]);
  return bands;
}

/** Overlapping bands as one, in order. */
export function merged(bands: [number, number][]) {
  const out: [number, number][] = [];
  for (const [from, to] of [...bands].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** The events' auras as Warcraft Logs' table of them. Its uptimes and bands are the same; `totalUses` counts the applications. */
export function auraTable(events: WclEvent[], start: number, end: number): WclTableAuras {
  const byAura = new Map<number, WclEvent[]>();
  for (const e of events) {
    if (!e.ability || e.timestamp < start || e.timestamp > end) continue;
    const own = byAura.get(e.ability.guid);
    if (own) own.push(e);
    else byAura.set(e.ability.guid, [e]);
  }
  const auras = [...byAura].map(([guid, own]): WclAura => {
    const bands = merged(auraBands(own, start, end));
    return {
      guid,
      name: own[0].ability!.name,
      abilityIcon: own[0].ability!.abilityIcon,
      totalUptime: bands.reduce((s, [from, to]) => s + to - from, 0),
      totalUses: own.filter((e) => e.type === 'applybuff' || e.type === 'applydebuff').length,
      bands: bands.map(([startTime, endTime]) => ({ startTime, endTime })),
    };
  });
  return { totalTime: end - start, auras };
}
