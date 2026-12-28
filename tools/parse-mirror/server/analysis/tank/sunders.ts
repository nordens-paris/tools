// How fast the boss had five Sunder Armor in a warrior tank's opener, and who cast them. Five early is worth more to the
// raid than the tank's own threat, as long as the boss stays on the tank.
import type { TankSunders } from '../../../shared/types.ts';
import type { WclReader } from '../../wcl/reader.ts';
import type { WclEvent } from '../../wcl/types.ts';
import { landedCasts, stackFilter, SUNDER_ARMOR } from '../debuffCasts.ts';
import { FIELDS } from '../healer/data.ts';

export const SUNDER_FILTER = stackFilter(SUNDER_ARMOR.id);
/** The event fields, with a debuff's number of stacks. */
export const SUNDER_FIELDS = [...FIELDS, 'stack'];
const FIVE = 5;
/** Without five, the Sunders of this long after the first attack count. */
const LOOK_SEC = 20;

/** Everyone's Sunder Armor in a fight: one small request, for the analyzed player. A peer's come with their other events (data.ts). */
export const fetchSunders = (client: WclReader, report: string, fight: { start_time: number; end_time: number }) =>
  client.events('summary', report, fight.start_time, fight.end_time, { filter: SUNDER_FILTER }, SUNDER_FIELDS);

interface SunderRaid {
  tank: number;
  dpsWarriors: number;
  /** Names of players and enemies. */
  nameOf: (id: number) => string;
}

/** The Sunder Armor on one enemy from the tank's first attack on it (`start`, a log time). */
function sundersOn(events: WclEvent[], enemy: number, start: number, opts: SunderRaid): TankSunders {
  const { tank } = opts;
  const on = events.filter((e) => e.ability?.guid === SUNDER_ARMOR.id && e.targetID === enemy).sort((a, b) => a.timestamp - b.timestamp);
  // The stacks that made it to five: a Sunder Armor that ran out on the way starts again.
  const five = on.find((e) => e.type === 'applydebuffstack' && e.stack === FIVE);
  const until = five?.timestamp ?? start + LOOK_SEC * 1000;
  const from = five ? (on.filter((e) => e.type === 'applydebuff' && e.timestamp <= five.timestamp).at(-1)?.timestamp ?? 0) : 0;
  const landed = landedCasts(on, SUNDER_ARMOR.id);
  // A cast is logged up to a moment before its debuff.
  const building = (e: WclEvent) => e.timestamp >= from - 250 && e.timestamp <= until;
  const counted = landed.filter(building).slice(0, FIVE);
  const others = new Map<number, number>();
  for (const e of counted) if (e.sourceID !== tank && e.sourceID !== undefined) others.set(e.sourceID, (others.get(e.sourceID) ?? 0) + 1);
  return {
    on: opts.nameOf(enemy),
    ...(five ? { fiveSec: Math.max(0, (five.timestamp - start) / 1000) } : {}),
    own: counted.filter((e) => e.sourceID === tank).length,
    others: [...others].map(([id, casts]) => ({ name: opts.nameOf(id), casts })),
    missed: on.filter((e) => e.type === 'cast' && e.sourceID === tank && building(e) && !landed.includes(e)).length,
    dpsWarriors: opts.dpsWarriors,
  };
}

/**
 * The Sunder Armor on the enemy the tank opened on: of those they attacked in the opener (`opened`, their attacks), the
 * first to have five, or the one they attacked most. Not always the one they tank longest: a boss can come later.
 */
export function openerSunders(events: WclEvent[], opened: WclEvent[], opts: SunderRaid): TankSunders | undefined {
  const byEnemy = new Map<number, WclEvent[]>();
  for (const e of opened) if (e.targetID !== undefined) byEnemy.set(e.targetID, [...(byEnemy.get(e.targetID) ?? []), e]);
  const found = [...byEnemy].map(([enemy, attacks]) => {
    const start = Math.min(...attacks.map((e) => e.timestamp));
    const sunders = sundersOn(events, enemy, start, opts);
    return { sunders, attacks: attacks.length, five: start + (sunders.fiveSec ?? Infinity) * 1000 };
  });
  return found.sort((a, b) => (a.five === b.five ? b.attacks - a.attacks : a.five - b.five))[0]?.sunders;
}
