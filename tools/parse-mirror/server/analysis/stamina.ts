// A new flask seen in the Stamina alone, with no other pull to compare with: the Stamina, Intellect and Spirit the
// player would have at the pull without one, from the sim's own numbers (data/wowsims/stat-sources.json), against the
// combatant info's. Used by flasksAtPulls (flasks.ts) for pulls the log and the player's other pulls leave open.
import { consumables, enchantInfo, itemInfo, loadJson } from '../data/db.ts';
import { simItemId } from '../data/gear.ts';
import { talentRank } from '../data/talents.ts';
import type { WclCombatantInfo, WclEvent } from '../wcl/types.ts';

type Triple = [number, number, number];
interface StatSources {
  classBase: Record<string, Triple>;
  races: Record<string, { offset: Triple; mult: Triple }>;
  auras: Record<string, { f?: Triple; p?: Triple }>;
  talents: Record<string, Record<string, Triple[]>>;
  bearStamina?: number[];
  suffixes: Record<string, Triple[]>;
}
const SRC = loadJson<StatSources>('stat-sources.json');

/** The Stamina a new (Natural) flask gives. */
export const NATURAL_FLASK_STAMINA = SRC.auras[1293741]?.f?.[0] ?? 30;

// Other players' buffs: the combatant info lists only the player's own auras, so each of these is tried on and off.
// Values from the sim's spell data. An own one in the combatant info (a priest's Fortitude on themself) counts as on.
const KINGS = [20217, 25898];
const OTHERS: { ids: number[]; stat: 0 | 1 | 2 }[] = [
  { ids: [9885, 21850], stat: 0 }, // Mark/Gift of the Wild: all stats alike
  { ids: [10938, 21564], stat: 0 }, // Power Word/Prayer of Fortitude
  { ids: [10157, 23028], stat: 1 }, // Arcane Intellect/Brilliance
  { ids: [27841, 27681], stat: 2 }, // Divine Spirit/Prayer of Spirit
];
const flatOf = (ids: number[], stat: number) => SRC.auras[ids.at(-1)!]?.f?.[stat] ?? 0;
/**
 * Buffs tried only on players the log shows them on at some point (`evidence`): rarer, and each one alone could pass
 * for a flask. World buffs as in sim/environment.ts WORLD_BUFFS (the sim's spell data doesn't have them); Blood Pact
 * from the sim's data, raised 10 % per point of the warlock's Improved Imp.
 */
export const EVIDENCE_BUFFS = {
  bloodPact: [6307, 7804, 7805, 11766, 11767],
  songflower: [15366],
  zandalar: [24425, 355365],
  moxie: [22818],
};
export type EvidenceBuff = keyof typeof EVIDENCE_BUFFS;
export const EVIDENCE_BUFF_IDS = Object.values(EVIDENCE_BUFFS).flat();
const BLOOD_PACT = flatOf(EVIDENCE_BUFFS.bloodPact, 0);

/** The evidence buffs the log shows on a player anywhere in it. */
export function evidenceBuffs(events: WclEvent[], target: number): Set<EvidenceBuff> {
  const out = new Set<EvidenceBuff>();
  for (const e of events)
    if (e.targetID === target && e.ability)
      for (const [k, ids] of Object.entries(EVIDENCE_BUFFS)) if (ids.includes(e.ability.guid)) out.add(k as EvidenceBuff);
  return out;
}

// A Well Fed aura carries the value its food handed over, so the aura says which stat but not how much.
const WELL_FED = new Map<number, number[]>();
for (const c of consumables) if (c.wf) WELL_FED.set(c.wf[0], [...new Set([...(WELL_FED.get(c.wf[0]) ?? []), c.wf[1]])]);

/**
 * The player's own auras that add to or multiply Stamina, Intellect or Spirit (Well Fed, elixirs, scrolls), as a
 * key: two pulls with different ones can't be compared by their stats.
 */
export const ownStatAuras = (auras: WclCombatantInfo['auras'] = []) =>
  [...new Set(auras.map((a) => a.ability).filter((id) => SRC.auras[id]))].sort((a, b) => a - b).join();

const BEAR_FORMS = [5487, 9634];
// The shirt and tabard (combatant info slots 3 and 18) carry no stats.
const NO_STAT_SLOTS = new Set([3, 18]);
/** How close the model must land, after the game's rounding. */
const TOLERANCE = 1.5;

/** Every sum of Stamina, Intellect and Spirit the player's random-suffix items could add. */
function suffixSums(gear: NonNullable<WclCombatantInfo['gear']>): Triple[] {
  let sums = new Map<string, Triple>([['0,0,0', [0, 0, 0]]]);
  for (const g of gear) {
    const options = SRC.suffixes[simItemId(g.id)];
    if (!options) continue;
    const next = new Map<string, Triple>();
    for (const a of sums.values())
      for (const o of options) {
        const v: Triple = [a[0] + o[0], a[1] + o[1], a[2] + o[2]];
        next.set(v.join(), v);
      }
    sums = next;
  }
  return [...sums.values()];
}

const choices = <T>(on: boolean, off: T, values: T[]) => (on ? [off, ...values] : [off]);

/**
 * 'new' or 'none' when every way the model can explain the pull's Stamina, Intellect and Spirit agrees on a new flask
 * or on none; undefined when the ways disagree, none explains them, the player is in bear form (Heart of the Wild's
 * Stamina), or an item isn't in the sim's database.
 *
 * Known: the class's base stats, the gear and its enchants, the player's own auras and talents. Tried both ways: the
 * race (its offsets and multipliers), each random suffix the gear could have, Blessing of Kings, Mark of the Wild,
 * Fortitude, Arcane Intellect, Divine Spirit, a Well Fed's value, the evidence buffs the log shows on the player, and
 * the flask. Intellect and Spirit pin down what Stamina shares with them (race, Kings, Mark of the Wild, suffixes).
 */
export function newFlaskByStamina(
  info: Pick<WclCombatantInfo, 'gear' | 'auras' | 'stamina' | 'intellect' | 'spirit' | 'talentsString'>,
  className: string,
  evidence: Set<EvidenceBuff> = new Set(),
): 'new' | 'none' | undefined {
  const base = SRC.classBase[className];
  if (!base || !info.stamina || info.intellect === undefined || info.spirit === undefined) return undefined;
  const gear = info.gear ?? [];
  if (gear.some((g, slot) => g.id && !NO_STAT_SLOTS.has(slot) && !itemInfo(g.id))) return undefined;
  const auras = info.auras ?? [];
  const has = (ids: number[]) => auras.some((a) => ids.includes(a.ability));
  if (has(BEAR_FORMS)) return undefined;
  const fromGear: Triple = [0, 0, 0];
  for (const g of gear) {
    const item = itemInfo(g.id)?.st;
    const enchant = g.permanentEnchant ? enchantInfo(g.permanentEnchant)?.st : undefined;
    [2, 3, 13].forEach((stat, i) => (fromGear[i] += (item?.[stat] ?? 0) + (enchant?.[stat] ?? 0)));
  }
  // The player's own auras and talents.
  const flat: Triple = [0, 0, 0];
  const mult: Triple = [1, 1, 1];
  let wellFed: { stat: Triple; values: number[] } | undefined;
  const others = [...KINGS, ...OTHERS.flatMap((o) => o.ids)];
  for (const a of auras) {
    const e = SRC.auras[a.ability];
    if (!e || others.includes(a.ability)) continue;
    if (WELL_FED.has(a.ability) && e.f) {
      wellFed = { stat: e.f, values: WELL_FED.get(a.ability)! };
      continue;
    }
    for (let i = 0; i < 3; i++) {
      flat[i] += e.f?.[i] ?? 0;
      mult[i] *= 1 + (e.p?.[i] ?? 0) / 100;
    }
  }
  for (const [name, ranks] of Object.entries(SRC.talents[className] ?? {})) {
    const rank = info.talentsString ? talentRank(className, info.talentsString, name) : 0;
    if (rank) for (let i = 0; i < 3; i++) mult[i] *= 1 + ranks[rank - 1][i] / 100;
  }
  // Heart of the Wild's bear Stamina: a druid in bear form from before the pull shows no form in the combatant info.
  const hotw = className === 'Druid' && info.talentsString ? talentRank(className, info.talentsString, 'Heart of the Wild') : 0;
  const bear = hotw && SRC.bearStamina ? [1, 1 + SRC.bearStamina[hotw - 1] / 100] : [1];

  const kings = has(KINGS) ? [1 + (SRC.auras[KINGS[1]]?.p?.[0] ?? 10) / 100] : [1, 1 + (SRC.auras[KINGS[1]]?.p?.[0] ?? 10) / 100];
  const [motws, forts, ais, dss] = OTHERS.map((o) => (has(o.ids) ? [flatOf(o.ids, o.stat)] : [0, flatOf(o.ids, o.stat)]));
  const fed = (stat: number) => (wellFed?.stat[stat] ? wellFed.values.map((v) => v * wellFed!.stat[stat]) : [0]);
  const songs = choices(evidence.has('songflower'), 0, [15]);
  const zandalars = choices(evidence.has('zandalar'), 1, [1.15]);
  const moxies = choices(evidence.has('moxie'), 1, [1.15]);
  const pacts = choices(evidence.has('bloodPact'), 0, [1, 1.1, 1.2, 1.3].map((x) => BLOOD_PACT * x));
  const actual = [info.stamina, info.intellect, info.spirit];

  // The suffixes' Stamina by the Intellect and Spirit they come with, so each of those is checked once.
  const suffixes = new Map<string, { intellect: number; spirit: number; staminas: Set<number> }>();
  for (const [stamina, intellect, spirit] of suffixSums(gear)) {
    const key = `${intellect},${spirit}`;
    const entry = suffixes.get(key) ?? { intellect, spirit, staminas: new Set<number>() };
    entry.staminas.add(stamina);
    suffixes.set(key, entry);
  }
  const verdicts = new Set<'new' | 'none'>();
  for (const { intellect, spirit, staminas } of suffixes.values())
    for (const race of Object.values(SRC.races))
      for (const k of kings)
        for (const z of zandalars)
          for (const song of songs)
            for (const motw of motws) {
              const suffix = [0, intellect, spirit];
              const model = (i: number, extra: number, m = 1) =>
                (base[i] + race.offset[i] + fromGear[i] + suffix[i] + flat[i] + song + motw + extra) * k * z * mult[i] * race.mult[i] * m;
              const fits = (i: number, extras: number[]) => extras.some((x) => fed(i).some((w) => Math.abs(model(i, x + w) - actual[i]) <= TOLERANCE));
              if (!fits(1, ais) || !fits(2, dss)) continue;
              for (const stamina of staminas)
                for (const fort of forts)
                  for (const pact of pacts)
                    for (const moxie of moxies)
                      for (const b of bear)
                        for (const w of fed(0))
                          for (const flask of [0, NATURAL_FLASK_STAMINA])
                            if (Math.abs(model(0, stamina + fort + pact + w + flask, moxie * b) - actual[0]) <= TOLERANCE) {
                              // In bear form the form's Stamina comes in, which the model knows only partly.
                              if (b !== 1) return undefined;
                              verdicts.add(flask ? 'new' : 'none');
                              if (verdicts.size > 1) return undefined;
                            }
            }
  return verdicts.size === 1 ? [...verdicts][0] : undefined;
}
