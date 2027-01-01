// Per-ability real vs simmed DPS of one player's own setup, for "Play by ability"
// (shared/dpsGap.ts playByAbility). Names are matched as the luck analysis does (luck.ts): the
// log's boss-only outcomes merged by name, the sim's actions under the log's names, "Pet: " for
// pets and guardians. Damage that doesn't match by name ends up in the table's "Other" row.
// When the sim fought the adds, both sides count them: the sim's actions sum every target, and the log's
// damage and hits on the adds (raw.addAbilities) join its boss outcomes.
import type { AbilityPlay, LuckSummary } from '../../shared/types.ts';
import type { PlayerFightRaw } from '../analysis/collect.ts';
import { mergeByName, simRatesByName } from './luck.ts';
import type { SimPlayerMetrics } from './runner.ts';

export function abilityRows(raw: PlayerFightRaw, sim: SimPlayerMetrics, iterations: number, luck: Pick<LuckSummary, 'abilities' | 'spellProcs'>): AbilityPlay[] {
  const sec = raw.fight.durationSec;
  if (!sec || !iterations) return [];
  const rates = simRatesByName(sim, true);
  const outcomes = new Map(mergeByName(raw.outcomes).map((o) => [o.name, o]));
  const casts = new Map(raw.fight.casts.map((c) => [c.name, c.casts]));
  // Icons from casts, else from the damage table (Melee, poisons and procs have no casts).
  const icons = new Map([...raw.outcomes.filter((o) => o.icon).map((o) => [o.name, o.icon] as const), ...raw.fight.casts.map((c) => [c.name, c.icon] as const)]);
  const luckOf = new Map(luck.abilities.map((a) => [a.name, a.luckDps]));
  const onAdds = raw.addAbilities ?? {};
  const procOf = new Map((raw.fight.procs ?? []).filter((p) => p.only).map((p) => [p.spell, p.proc]));
  const names = new Set([...outcomes.keys(), ...Object.keys(onAdds), ...[...rates].filter(([, r]) => r.damage > 0).map(([name]) => name)]);

  const rows: AbilityPlay[] = [];
  for (const name of names) {
    const o = outcomes.get(name);
    const adds = onAdds[name];
    const r = rates.get(name);
    const realDps = ((o?.total ?? 0) + (adds?.damage ?? 0)) / sec;
    const simDps = (r?.damage ?? 0) / iterations / sec;
    if (realDps <= 0 && simDps <= 0) continue;
    // Casts where either side has them (DoTs: the casts, not the ticks; Stormstrike and Seal of
    // Command count their real cast, spec.castIds); a spell only one side cast counts 0 on the other.
    // Melee, procs and pet attacks have no casts: compare hits and misses (swings) instead.
    const logCasts = casts.get(name);
    // A proc the log shows only as damage but the sim casts, like Deep Wound's bleed or Deadly Poison
    // (applications without damage of their own, the damage in ticks): every damage event on both sides, the
    // log's hits and ticks against the sim's ticks and its hits when they did direct damage.
    const procInLog = (!!o || !!adds) && !logCasts && !!r?.casts;
    const byHits = procInLog || (!r?.casts && !logCasts);
    const simDirect = !!r && r.unresistedDmg + r.resistedDmg > 0;
    rows.push({
      name,
      realDps,
      simDps,
      casts: byHits
        ? (o ? o.landed + o.avoided + (procInLog ? (o.ticks ?? 0) : 0) : 0) + (adds ? adds.hits + (procInLog ? adds.ticks : 0) : 0)
        : (logCasts ?? 0),
      simCasts: (byHits ? (r ? (procInLog ? r.ticks + (simDirect ? r.landed + r.avoided : 0) : r.landed + r.avoided) : 0) : (r?.casts ?? 0)) / iterations,
      ...(byHits ? { byHits: true } : {}),
      luckDps: luckOf.get(name) ?? 0,
      ...(procOf.has(name) ? { proc: procOf.get(name) } : {}),
      ...(icons.get(name) ? { icon: icons.get(name) } : {}),
    });
  }
  // More or fewer procs are more or fewer casts of their spell, and the opposite of the one cast in its place. Together they're worth what the
  // luck with the procs is (`dps`; without it that's in the crits' knock-on).
  for (const p of luck.spellProcs ?? []) {
    // Procs with damage of their own: hits more or fewer of it, or damage where its row counts the button's casts or is the spell's it came with.
    const on = (p.hits ?? p.within) && rows.find((r) => r.name === (p.hits ?? p.within));
    if (on) {
      if (on.byHits && on.simCasts > 0 && p.casts) on.procCasts = (on.procCasts ?? 0) + p.casts;
      else on.luckDps += p.dps ?? 0;
      continue;
    }
    // No one spell gives way for it: the rest of its worth is shared out with the knock-on.
    const boosted = !p.instead && p.casts && rows.find((r) => r.name === p.spell && !r.byHits && r.simCasts > 0 && r.simDps > 0);
    if (boosted) boosted.procCasts = (boosted.procCasts ?? 0) + p.casts!;
    const [spell, filler] = [p.spell, p.instead].map((name) => rows.find((r) => r.name === name && !r.byHits && r.simCasts > 0 && r.simDps > 0));
    if (!p.casts || !spell || !filler) continue;
    spell.procCasts = p.casts;
    filler.procCasts = (((p.dps ?? 0) - (p.casts * spell.simDps) / spell.simCasts) * filler.simCasts) / filler.simDps;
  }
  return rows.sort((a, b) => b.realDps + b.simDps - (a.realDps + a.simDps));
}
