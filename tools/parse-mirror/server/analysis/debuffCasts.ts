// Who put a tank's debuffs on the boss, and which Sunder Armor landed. A warrior tank keeps up Thunder Clap,
// Demoralizing Shout and most of the Sunder Armor, so in their sim these can't all come from the raid (sim/tank.ts).
import type { WclEvent } from '../wcl/types.ts';

/** A debuff the tank's rotation puts up itself; `stacks`: cast at one target, where each cast that lands counts (Sunder Armor). */
export interface TankDebuff {
  id: number;
  name: string;
  stacks?: boolean;
}

export const SUNDER_ARMOR: TankDebuff = { id: 11597, name: 'Sunder Armor', stacks: true };

/** One cast of a TankDebuff in the raid. */
export interface DebuffCast {
  name: string;
  atSec: number;
  /** Cast by the tank themself. */
  own: boolean;
  /** Its target is the boss (casts without a target, like Thunder Clap's, aren't). */
  onBoss: boolean;
}

const LANDS_AS = ['applydebuff', 'applydebuffstack', 'refreshdebuff'];
/** The debuff's event comes within milliseconds of the cast that landed. */
const LANDS_WITHIN_MS = 250;

/** The Warcraft Logs filter for everyone's casts of a stacking debuff and what became of them (landedCasts). */
export const stackFilter = (id: number) => `(ability.id=${id} and type in (${['cast', ...LANDS_AS, 'removedebuff'].map((t) => `"${t}"`).join(', ')}))`;

/**
 * The casts of a stacking debuff that landed: those with the debuff applied, stacked or refreshed on their target right
 * after. The summary view leaves out missed attacks, so a miss only shows as a cast without one. The debuff's events
 * name whoever put up the first stack, not the caster.
 */
export function landedCasts(events: WclEvent[], id: number): WclEvent[] {
  const mine = events.filter((e) => e.ability?.guid === id);
  const landed = mine.filter((e) => LANDS_AS.includes(e.type));
  return mine.filter((e) => e.type === 'cast' && landed.some((d) => d.targetID === e.targetID && d.timestamp >= e.timestamp && d.timestamp - e.timestamp <= LANDS_WITHIN_MS));
}

/** The Warcraft Logs filter for debuffCastsOf. */
export function debuffCastsFilter(debuffs: TankDebuff[]): string[] {
  const plain = debuffs.filter((d) => !d.stacks).map((d) => d.id);
  return [...(plain.length ? [`(ability.id in (${plain.join(', ')}) and type="cast")`] : []), ...debuffs.filter((d) => d.stacks).map((d) => stackFilter(d.id))];
}

/** The raid's casts of the tank's debuffs since the pull; of a stacking one, those that landed. */
export function debuffCastsOf(events: WclEvent[], debuffs: TankDebuff[], source: number, bossIds: Set<number>, start: number): DebuffCast[] {
  return debuffs
    .flatMap((d) => (d.stacks ? landedCasts(events, d.id) : events.filter((e) => e.type === 'cast' && e.ability?.guid === d.id)).map((e) => ({ e, name: d.name })))
    .filter(({ e }) => e.timestamp >= start)
    .sort((a, b) => a.e.timestamp - b.e.timestamp)
    .map(({ e, name }) => ({ name, atSec: (e.timestamp - start) / 1000, own: e.sourceID === source, onBoss: e.targetID !== undefined && bossIds.has(e.targetID) }));
}

/** The debuffs the tank cast at least as often as everyone else together. */
export function mostlyOwn(casts: DebuffCast[]): Set<string> {
  const names = [...new Set(casts.map((c) => c.name))];
  return new Set(names.filter((name) => 2 * casts.filter((c) => c.name === name && c.own).length >= casts.filter((c) => c.name === name).length));
}
