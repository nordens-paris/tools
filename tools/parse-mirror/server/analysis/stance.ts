// Warrior stances: which stance a spell needs (the game data's stance mask, which WoWSims enforces; extracted to
// data/wowsims/warrior-stances.json), and which stance a warrior began a pull in. Warcraft Logs shows stance swaps in
// a pull, but not the stance held from before it unless combatant info lists it; what the warrior cast before their
// first swap tells: Revenge or Shield Block only in Defensive Stance, Overpower only in Battle Stance, Whirlwind only
// in Berserker Stance.
import stanceData from '../../data/wowsims/warrior-stances.json' with { type: 'json' };
import type { WclEvent } from '../wcl/types.ts';

export type Stance = 'Battle' | 'Defensive' | 'Berserker';
export const STANCES: Stance[] = ['Battle', 'Defensive', 'Berserker'];
/** The stance's aura and cast name in logs. */
export const stanceName = (s: Stance) => `${s} Stance`;
/** The stance spells WoWSims casts. */
export const STANCE_SPELL: Record<Stance, number> = { Battle: 2457, Defensive: 71, Berserker: 2458 };
/** The sim's WarriorStance option for each stance. */
export const SIM_STANCE: Record<Stance, string> = { Battle: 'WarriorStanceBattle', Defensive: 'WarriorStanceDefensive', Berserker: 'WarriorStanceBerserker' };

type StanceData = { byId: Record<string, Stance[]>; byName: Record<string, Stance[]> };
// An import, not a file read: the tank analysis also runs in the browser (web/src/roleBrowser.ts).
const data = () => stanceData as StanceData;

/** The stances a spell can be cast in (by id, else by name), or undefined when any will do. */
export function stancesFor(id: number | undefined, name?: string): Stance[] | undefined {
  const d = data();
  return (id !== undefined ? d.byId[id] : undefined) ?? (name ? d.byName[name] : undefined);
}

const stanceOf = (name: string | undefined) => STANCES.find((s) => stanceName(s) === name);

/**
 * The stance a warrior began the pull in, from their casts and their stance events in the pull (applybuff and
 * removebuff of a stance, or a stance cast): the stance their first swap removed, or else the one stance every
 * stance-bound spell they cast before that swap allows (and that the swap didn't go to). Undefined when that isn't
 * one stance (nothing stance-bound cast, or only spells two stances allow).
 */
export function startingStance(casts: WclEvent[], stanceEvents: WclEvent[]): Stance | undefined {
  const swaps = [...stanceEvents, ...casts.filter((e) => e.type === 'cast')]
    .filter((e) => stanceOf(e.ability?.name) && ['applybuff', 'removebuff', 'cast'].includes(e.type))
    .sort((a, b) => a.timestamp - b.timestamp);
  const first = swaps[0];
  if (first?.type === 'removebuff') return stanceOf(first.ability?.name);
  let options = [...STANCES];
  if (first) options = options.filter((s) => s !== stanceOf(first.ability?.name));
  for (const e of casts) {
    if (e.type !== 'cast' || (first && e.timestamp >= first.timestamp) || stanceOf(e.ability?.name)) continue;
    const allowed = stancesFor(e.ability?.guid, e.ability?.name);
    if (allowed) options = options.filter((s) => allowed.includes(s));
  }
  return options.length === 1 ? options[0] : undefined;
}
