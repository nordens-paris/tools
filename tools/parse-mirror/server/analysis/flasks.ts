import { FLASK_BUFF_IDS } from '../data/consumes.ts';
import { enchantInfo, itemInfo, spellName } from '../data/db.ts';
import { evidenceBuffs, NATURAL_FLASK_STAMINA, newFlaskByStamina, ownStatAuras } from './stamina.ts';
import { normalizeCombatantInfo } from '../wcl/forever.ts';
import type { WclReader } from '../wcl/reader.ts';
import type { WclCombatantInfo, WclEvent, WclFightsResponse } from '../wcl/types.ts';

/** A flask lasts 2 hours, and a player has one at a time, through deaths. */
const FLASK_MS = 2 * 60 * 60 * 1000;

/**
 * The flask a player had on a fight, from the whole log's events, for when the pull's combatant info lists none.
 * WoW Forever's combatant info doesn't list the new Flasks of Natural Accuracy, Aggression, Precision and Swiftness,
 * and a flask drunk before the log started is never logged. The log shows one only when it sends the player's own
 * auras again (an applybuff together with their stance). The latest such event before the fight's end and at most
 * 2 hours before its start counts. Removals are ignored, since a flask stays on through deaths.
 */
export function flaskFromLog(events: WclEvent[], target: number, start: number, end: number): { id: number; name: string; icon?: string } | undefined {
  const last = events
    .filter((e) => e.targetID === target && e.ability && FLASK_BUFF_IDS.includes(e.ability.guid) && (e.type === 'applybuff' || e.type === 'refreshbuff'))
    .filter((e) => e.timestamp <= end && e.timestamp >= start - FLASK_MS)
    .sort((a, b) => a.timestamp - b.timestamp)
    .at(-1);
  return last?.ability && { id: last.ability.guid, name: last.ability.name, icon: last.ability.abilityIcon?.replace(/\.jpg$/, '') };
}

/**
 * A player's flask on a pull. `how`: the pull's combatant info, a flask event elsewhere in the log, the Stamina
 * (see flasksAtPulls), or the Stamina and a guess by role of which new flask it was. `id` 0 is a new flask the log
 * can't name and the role doesn't guess.
 */
export interface Flask {
  id: number;
  name: string;
  icon?: string;
  how: 'pull' | 'log' | 'stamina' | 'guess';
}

/** WoW Forever's Flasks of Natural Accuracy, Aggression, Precision and Swiftness: +30 Stamina, and 2 % in its raids. */
const NATURAL_FLASKS = new Set([1293740, 1293741, 1293742, 1293743]);
const NATURAL_STAMINA = NATURAL_FLASK_STAMINA;
const NATURAL_FLASK_ICONS: Record<number, string> = { 1293740: 'inv_potionc_5', 1293741: 'inv_potionc_1', 1293742: 'inv_potionc_3', 1293743: 'inv_potionc_4' };

/**
 * The new flask a player of this spec most likely drank, for one the log shows only in the Stamina: Natural Accuracy
 * (hit) for casters, Swiftness (haste: more casts) for healers, Aggression (crit) for everyone else. A class icon
 * without its spec ("Priest") gives no guess.
 */
export function likelyNaturalFlask(playerIcon: string): Flask | undefined {
  const id = /^(Priest-(Holy|Discipline)|Paladin-Holy|Druid-Restoration|Shaman-Restoration)$/.test(playerIcon)
    ? 1293743
    : /^(Mage|Warlock|Priest-Shadow|Druid-Balance|Shaman-Elemental)/.test(playerIcon)
      ? 1293740
      : /^(Warrior|Rogue|Hunter)|^(Paladin-(Retribution|Protection)|Druid-(Feral|Guardian)|Shaman-Enhancement)$/.test(playerIcon)
        ? 1293741
        : undefined;
  return id ? { id, name: `${spellName(id, '')} (guessed)`, icon: NATURAL_FLASK_ICONS[id], how: 'guess' } : undefined;
}

export const UNNAMED_NATURAL_FLASK: Flask = {
  id: 0,
  name: "Flask of Natural Accuracy, Aggression, Precision or Swiftness (the log doesn't say which)",
  icon: 'inv_misc_questionmark',
  how: 'stamina',
};

export interface PullInfo {
  start: number;
  end: number;
  info?: Pick<WclCombatantInfo, 'gear' | 'auras' | 'stamina' | 'intellect' | 'spirit' | 'talentsString' | 'talentTree'>;
}

/** WoWSims Stat indices. */
const STAMINA = 2;
const INTELLECT = 3;
const SPIRIT = 13;

/**
 * Stamina, Intellect and Spirit at the pull, the part of each the gear gives (items and their enchants), and the
 * player's own auras that change them (ownStatAuras).
 */
function statsAt(info: NonNullable<PullInfo['info']>) {
  if (!info.stamina || info.intellect === undefined || info.spirit === undefined) return undefined;
  const gear = [STAMINA, INTELLECT, SPIRIT].map((stat) =>
    (info.gear ?? []).reduce((sum, g) => sum + (itemInfo(g.id)?.st?.[stat] ?? 0) + (g.permanentEnchant ? (enchantInfo(g.permanentEnchant)?.st?.[stat] ?? 0) : 0), 0),
  );
  return { total: [info.stamina, info.intellect, info.spirit], gear, auras: ownStatAuras(info.auras) };
}

/**
 * How much more Stamina pull `a` had than pull `b` beyond their gear, when everything else matched: the same
 * Intellect and Spirit beyond the gear, and the same own auras that change them (a food's Well Fed can be worth 30
 * Stamina). Blessing of Kings or Gift of the Wild on one pull and not the other moves Intellect and Spirit too, so a
 * difference there gives undefined. Kings scales the gear's part, hence the tolerance.
 */
function extraStamina(a: ReturnType<typeof statsAt>, b: ReturnType<typeof statsAt>) {
  if (!a || !b || a.auras !== b.auras) return undefined;
  const diff = (i: number) => a.total[i] - a.gear[i] - (b.total[i] - b.gear[i]);
  const tolerance = (i: number) => 1 + 0.1 * Math.abs(a.gear[i] - b.gear[i]);
  if (Math.abs(diff(1)) > tolerance(1) || Math.abs(diff(2)) > tolerance(2)) return undefined;
  return { stamina: diff(0), tolerance: tolerance(0) };
}

/**
 * A player's boss pulls in the log, each with their combatant info at the pull, for flasksAtPulls. One request.
 * `fightIds` follow the pulls.
 */
export async function pullsOf(client: Pick<WclReader, 'events'>, report: string, fights: WclFightsResponse, source: number, name: string) {
  const theirs = fights.fights.filter((f) => f.boss && fights.friendlies.some((a) => a.id === source && a.fights.some((x) => x.id === f.id)));
  const reportEnd = Math.max(0, ...fights.fights.map((f) => f.end_time));
  const infos = (await client.events('summary', report, 0, reportEnd, { filter: `type="combatantinfo" and source.name="${name.replace(/"/g, '\\"')}"` })).filter(
    (e) => e.type === 'combatantinfo' && e.sourceID === source,
  ) as unknown as WclCombatantInfo[];
  return {
    fightIds: theirs.map((f) => f.id),
    pulls: theirs.map((f): PullInfo => ({ start: f.start_time, end: f.end_time, info: infos.find((i) => i.timestamp >= f.start_time && i.timestamp <= f.start_time + 1000) })),
  };
}

/**
 * The flask on each of a player's pulls. WoW Forever's combatant info lists the old flasks but not the new ones, and a
 * flask drunk before the log started is never logged, so in this order:
 * 1. a flask in the pull's combatant info;
 * 2. a flask event in the whole log (flaskFromLog), shown when the log sends the player's auras again;
 * 3. the Stamina, Intellect and Spirit against what the player would have without a new flask (newFlaskByStamina,
 *    stamina.ts: class, race, gear, own auras and talents, other players' buffs tried both ways), where every way
 *    to explain them agrees. That is how a new flask kept all night shows. Where the player's pulls then disagree, a
 *    pull's answer stands only if its Stamina also steps by a flask against a pull with the other answer (see 4): a
 *    new gear set or a source the model doesn't know can fit a flask by chance;
 * 4. the Stamina, against the player's other pulls (net of the gear, see extraStamina), each with a known flask, a
 *    known lack of one or none known yet. 30 more (33 with Blessing of Kings) than a pull with no new flask (an old
 *    flask, which gives no Stamina, or none) is a new flask, and the pull below it has none. The same as a pull with
 *    a new flask is that flask; the same as one without, none. Repeated until nothing changes. That is how a player
 *    who drank a new flask between two pulls shows.
 * A new flask found by its Stamina is the one the log shows for the player elsewhere, else the likeliest for their
 * spec (likelyNaturalFlask, from `playerIcon`), else one it can't name: the rated stats at the pull leave out the
 * new flasks' 2 %, so they can't tell which.
 */
export function flasksAtPulls(pulls: PullInfo[], events: WclEvent[], target: number, playerIcon = ''): (Flask | undefined)[] {
  const known = pulls.map((p): Flask | undefined => {
    const aura = p.info?.auras?.find((a) => FLASK_BUFF_IDS.includes(a.ability));
    if (aura) return { id: aura.ability, name: spellName(aura.ability, aura.name ?? ''), icon: aura.icon?.replace(/\.jpg$/, ''), how: 'pull' };
    const logged = flaskFromLog(events, target, p.start, p.end);
    return logged && { ...logged, name: spellName(logged.id, logged.name), how: 'log' };
  });
  const stats = pulls.map((p) => p.info && statsAt(p.info));
  const named = known.find((f) => f && NATURAL_FLASKS.has(f.id));
  const newFlask = (): Flask => (named ? { ...named, how: 'stamina' } : (likelyNaturalFlask(playerIcon) ?? UNNAMED_NATURAL_FLASK));
  // Per pull: its flask (an old one is a pull without a new one), 'none', or undefined (not known yet).
  const state: (Flask | 'none' | undefined)[] = [...known];
  const isNew = (s: Flask | 'none' | undefined) => !!s && s !== 'none' && (NATURAL_FLASKS.has(s.id) || s.id === 0);
  const flaskSteps = (x: number, tolerance: number) => [NATURAL_STAMINA, NATURAL_STAMINA * 1.1].some((d) => Math.abs(x - d) <= tolerance);
  const className = playerIcon.split('-')[0];
  const evidence = evidenceBuffs(events, target);
  const byStamina = pulls.map((p, i) => (known[i] || !p.info ? undefined : newFlaskByStamina(normalizeCombatantInfo(p.info as WclCombatantInfo), className, evidence)));
  const answer = (j: number) => byStamina[j] ?? (known[j] ? (isNew(known[j]) ? 'new' : 'none') : undefined);
  for (let i = 0; i < pulls.length; i++) {
    const own = byStamina[i];
    if (!own) continue;
    const others = pulls.map((_, j) => j).filter((j) => j !== i && answer(j) && answer(j) !== own);
    const steps = others.some((j) => {
      const extra = extraStamina(stats[i], stats[j]);
      return !!extra && flaskSteps(own === 'new' ? extra.stamina : -extra.stamina, extra.tolerance);
    });
    if (!others.length || steps) state[i] = own === 'new' ? newFlask() : 'none';
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < pulls.length; i++) {
      if (state[i] !== undefined || !stats[i]) continue;
      for (let j = 0; j < pulls.length && state[i] === undefined; j++) {
        const extra = j !== i ? extraStamina(stats[i], stats[j]) : undefined;
        if (!extra) continue;
        const { stamina, tolerance } = extra;
        const other = state[j];
        if (isNew(other)) {
          // A copy of a guess is still a guess.
          if (Math.abs(stamina) <= tolerance) state[i] = { ...(other as Flask), how: (other as Flask).how === 'guess' ? 'guess' : 'stamina' };
          else if (flaskSteps(-stamina, tolerance)) state[i] = 'none';
        } else if (flaskSteps(stamina, tolerance)) {
          state[i] = newFlask();
          if (other === undefined) state[j] = 'none';
        } else if (other !== undefined && Math.abs(stamina) <= tolerance) state[i] = 'none';
        else if (other === undefined && flaskSteps(-stamina, tolerance)) {
          state[i] = 'none';
          state[j] = newFlask();
        }
        if (state[i] !== undefined) changed = true;
      }
    }
  }
  // A pull known to have none shows its old flask, if any (the known list), or nothing.
  return state.map((s, i) => (s === 'none' ? known[i] : s));
}
