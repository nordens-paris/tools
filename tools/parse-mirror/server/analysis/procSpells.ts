// Spells a rotation only casts on a proc: a Fire Mage's Pyroblast on Heating Up, an Affliction Warlock's Shadow Bolt on
// Shadow Trance. How often they're cast is no choice, so "cast it more often" is no advice: what counts is whether the
// procs were used, and the rest is what feeds them, and luck (server/sim/procs.ts).
import type { ProcUse } from '../../shared/types.ts';
import { spellName } from '../data/db.ts';
import type { ChanceProc, ProcSpell } from '../specs/types.ts';
import type { WclAura, WclEvent } from '../wcl/types.ts';

/** A cast or two without the proc (an opener) still makes it a spell for procs; a filler is cast far more often than it procs. */
const HARD_CASTS = 2;
const HARD_CAST_SHARE = 0.25;

const PROC_EVENTS = ['applybuff', 'refreshbuff'];
/** The filter for the procs that are counted one by one, or undefined without any. `target`: the player, as the log's filters want it. */
export function procEventsFilter(target: string, procs: ProcSpell[] = []): string | undefined {
  const ids = procs.filter((p) => p.ticks).map((p) => p.aura);
  return ids.length ? `(${target} and type in (${PROC_EVENTS.map((t) => `"${t}"`).join(', ')}) and ability.id in (${ids.join(', ')}))` : undefined;
}

/** What each of the player's procs gave them in a kill. `auras`: their buffs; `damageEvents`: theirs and their pets'. */
export function procUses(opts: { procs?: ProcSpell[]; auras: WclAura[]; events: WclEvent[]; damageEvents: WclEvent[]; casts: { name: string; casts: number }[]; source: number; start: number; end: number }): ProcUse[] {
  const { procs = [], auras, events, damageEvents, casts, source, start, end } = opts;
  return procs.flatMap((p): ProcUse[] => {
    // Times it came up: Warcraft Logs' own count has every stack and every proc while it was up too.
    const aura = auras.find((a) => a.guid === p.aura);
    const uses = aura?.bands?.length ?? aura?.totalUses ?? 0;
    const cast = casts.find((c) => c.name === p.spell)?.casts ?? 0;
    const rolls = p.ticks
      ? damageEvents.filter((e) => e.type === 'damage' && e.tick && e.sourceID === source && !e.targetIsFriendly && e.ability && p.fedBy.includes(spellName(e.ability.guid, e.ability.name)) && Number(e.amount ?? 0) + Number(e.absorbed ?? 0) > 0).length
      : 0;
    // Never procced and nothing that could have: they don't have the talent.
    if (!uses && !rolls) return [];
    return [
      {
        spell: p.spell,
        proc: p.name,
        fedBy: p.fedBy,
        uses,
        casts: cast,
        ...(cast <= uses + Math.max(HARD_CASTS, HARD_CAST_SHARE * cast) ? { only: true as const } : {}),
        ...(p.ticks ? { rolls, got: events.filter((e) => PROC_EVENTS.includes(e.type) && e.targetID === source && e.ability?.guid === p.aura && e.timestamp >= start && e.timestamp <= end).length } : {}),
      },
    ];
  });
}

/** White hits roll one by one; any other attack once, however many it hits. */
const SWING = 'Melee';

/**
 * How often each proc the outcomes can't tell (spec.chanceProcs) could have come, over every enemy, as a buff's count is too: attacks that hit for
 * a buff, and for an overload the casts that landed or missed and how many gave one.
 */
export function chanceRolls(opts: { procs?: ChanceProc[]; damageEvents: WclEvent[]; source: number; landed: (e: WclEvent) => boolean }): Record<string, { rolls: number; got?: number }> {
  const own = opts.damageEvents.filter((e) => e.type === 'damage' && e.sourceID === opts.source && !e.tick && !e.targetIsFriendly && e.ability);
  const times = (id: number) => new Set(own.filter((e) => e.ability!.guid === id).map((e) => e.timestamp)).size;
  const out: Record<string, { rolls: number; got?: number }> = {};
  for (const p of opts.procs ?? []) {
    if (p.overload) out[p.name] = { rolls: times(p.overload.cast), got: times(p.overload.log) };
    else if (p.aura && p.from.hits) {
      const names = p.from.hits;
      const seen = new Set<string>();
      own.forEach((e, i) => {
        const name = spellName(e.ability!.guid, e.ability!.name);
        if (names.includes(name) && opts.landed(e)) seen.add(name === SWING ? String(i) : `${name}/${e.timestamp}`);
      });
      out[p.name] = { rolls: seen.size };
    }
  }
  return out;
}
