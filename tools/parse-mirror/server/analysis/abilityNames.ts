// One name per ability for everything read from damage events, the same as in the damage table and the casts: the
// spell's plain name whatever its rank or the log's language, and a totem's hits under the totem's name.
import { spellName } from '../data/spellNames.ts';
import type { WclEvent } from '../wcl/types.ts';

export interface DamageNames {
  source: number;
  /** The spec's names for log abilities (spec.outcomeAliases). */
  aliases?: Record<string, string>;
  /** The player's totems, by their actor ID in the log: the sim counts their hits as the player's own spell. */
  totems?: Map<number, string>;
}

/** The ability's plain name: "Arcane Explosion" for the log's "Arcane Explosion (Rank 6)". */
export const plainName = (e: WclEvent) => (!e.ability ? undefined : e.ability.guid === 1 || e.ability.guid < 0 ? 'Melee' : spellName(e.ability.guid, e.ability.name).replace(/ \(Rank \d+\)$/, ''));

/** What a damage event counts as: "Melee", "Fire Nova", "Magma Totem" (a totem's hit), "Pet: Bite". */
export function damageName(e: WclEvent, { source, aliases = {}, totems }: DamageNames): string | undefined {
  const base = plainName(e);
  if (!base) return undefined;
  if (e.sourceID === source) return aliases[base] ?? base;
  return totems?.get(e.sourceID!) ?? `Pet: ${base}`;
}
