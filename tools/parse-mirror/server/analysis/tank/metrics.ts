// Tank metrics for one tank in one fight: survivability and gear, the swings they took, active
// mitigation, cooldowns, threat (WoWSims' threat values, see specs/tanks.ts) and how well they held
// the enemy they tanked. HP, deaths and tanks come from the healer FightModel.
import type { TankBossMelee, TankFightSummary, TankGear, TankMetrics, TankOpener, TankOpenerAction, TankRole } from '../../../shared/types.ts';
import { BadRequest } from '../../errors.ts';
import { isShield } from '../../data/gear.ts';
import { gearStats } from '../../data/gear.ts';
import { talentRank } from '../../data/talents.ts';
import { CAT_FORM_MULT, type ThreatRule, type TankSpec, tankSpecFor } from '../../specs/tanks.ts';
import type { WclAura } from '../../wcl/types.ts';
import noThreatIds from '../../../data/wowsims/no-threat.json' with { type: 'json' };
import { ownDeath } from '../healer/metrics.ts';
import { FightModel, type LogEvent } from '../healer/model.ts';
import { DEBUFF_SLOTS, tableUptime } from '../auraSlots.ts';
import { SUNDER_ARMOR } from '../debuffCasts.ts';
import { OWN_DEBUFFS, bossMeleeShare, bossMeleeSwingShare, type TankFightData } from './data.ts';
import { openerSunders } from './sunders.ts';

/** Warcraft Logs hit types. */
const HIT = { miss: 0, hit: 1, crit: 2, block: 4, glancing: 6, dodge: 7, parry: 8, immune: 10, resist: 14, crush: 15 } as const;
const LANDED = new Set<number>([HIT.hit, HIT.crit, HIT.block, HIT.glancing, HIT.crush]);
/** The tank's own attacks that didn't land. */
const AVOIDED = new Set<number>([HIT.miss, HIT.dodge, HIT.parry, HIT.resist]);
const OUTCOME: Record<number, TankOpenerAction['outcome']> = { 0: 'miss', 1: 'hit', 2: 'crit', 4: 'block', 6: 'glance', 7: 'dodge', 8: 'parry', 14: 'resist', 15: 'hit' };
/** The opener window, in seconds. */
const OPENER_SEC = 10;
/** The boss turning on someone else counts as losing it in the opener for this long after the first attack. */
const HOLD_SEC = 20;
/** With Expose Armor up this much of the kill, nobody needs Sunder Armor (they don't stack). */
const EXPOSED_SHARE = 0.4;
const GCD_SEC = 1.5;
/** Resource types on resourcechange events, and the threat a point of each gives (core/rage.go, core/mana.go). */
const MANA = 0;
const RAGE = 1;
const THREAT_PER_RAGE = 5;
const THREAT_PER_MANA = 0.5;
/** Threat a point of health a heal restores (core/health.go ThreatPerHealingDone). */
const THREAT_PER_HEAL = 0.5;
const VAMPIRIC_TOUCH_MANA = 34919;
/** Heals and mana gains that make no threat in the sim (the spell's NO_THREAT attribute: Shield Specialization's mana). */
const NO_THREAT = new Set<number>(noThreatIds as number[]);
/** The off-hand in combatant info's gear list. */
const OFF_HAND_SLOT = 16;

/** One thing that made threat; `cast` has no target (counts on whoever they tanked), `resource` is a rage or mana gain or a heal. */
interface ThreatEvent {
  e: LogEvent;
  threat: number;
  cast?: boolean;
  resource?: boolean;
}

/** Armor's damage reduction against a level 63 boss: armor / (armor + 400 + 85 × 63), capped at 75% (sim/core/spell_resistances.go). */
export const armorReduction = (armor: number) => Math.min(0.75, armor / (armor + 400 + 85 * 63));
/** Defense rating per point of defense skill in WoW Forever (DefenseRatingPerDefenseLevel). */
const DEFENSE_RATING = 1;
/** Defense skill of a level 60 character before gear and talents. */
const BASE_DEFENSE = 300;
/** A level 63 boss crits a level 60 tank 5.6% of the time before defense. */
const BOSS_CRIT = 5.6;

/** Healing potions all cast "Healing Potion": which one, by the cast's spell ID (data/wowsims/consumables.json). */
const HEALING_POTIONS: Record<number, string> = {
  439: 'Minor Healing Potion',
  440: 'Lesser Healing Potion',
  441: 'Healing Potion',
  2024: 'Greater Healing Potion',
  4042: 'Superior Healing Potion',
  17534: 'Major Healing Potion',
};

/** Potions and healthstones, by their cast name in the log, with the name to show. */
const CONSUMABLE_COOLDOWNS: Record<string, string> = {
  Healthstone: 'Healthstone',
  'Minor Healthstone': 'Minor Healthstone',
  'Lesser Healthstone': 'Lesser Healthstone',
  'Greater Healthstone': 'Greater Healthstone',
  'Major Healthstone': 'Major Healthstone',
  'Master Healthstone': 'Master Healthstone',
  'Healing Potion': 'Healing Potion',
  'Restored Healing Potion': 'Restored Healing Potion',
  'Super Healing Potion': 'Super Healing Potion',
  'Major Healing Potion': 'Major Healing Potion',
  'Superior Discolored Healing Potion': 'Superior Discolored Healing Potion',
  'Major Discolored Healing Potion': 'Major Discolored Healing Potion',
  'Greater Stoneshield': 'Greater Stoneshield Potion',
  'Lesser Stoneshield': 'Lesser Stoneshield Potion',
  Ironshield: 'Ironshield Potion',
  'Ironshield Potion': 'Ironshield Potion',
  'Heroic Potion': 'Heroic Potion',
  'Nightmare Seed': 'Nightmare Seed',
};

/** Armor potions, by their buff in the log, and the armor they give: effective health is shown without it. */
const ARMOR_POTIONS: Record<string, number> = { 'Greater Stoneshield': 2000, 'Lesser Stoneshield': 1000 };
/** A healer's crit on the tank: 25% more armor for 15 s. Effective health is without it, as it comes down to luck. */
const ARMOR_PROCS = ['Ancestral Fortitude', 'Inspiration'];

/** A rule's flat threat for the rank that was cast (the highest rank listed for one that isn't). */
export function flatThreat(rule: ThreatRule | undefined, guid?: number): number {
  const flat = rule?.flat;
  if (flat === undefined || typeof flat === 'number') return flat ?? 0;
  return (guid !== undefined ? flat[guid] : undefined) ?? Math.max(...Object.values(flat));
}

type Combatant = TankFightData['raid']['combatants'][number];

/** A rule's damage multiplier with its talent's share (Iron Creed on Holy Strike: +10% a rank, full rank without talents). */
export function ruleMult(rule: ThreatRule | undefined, className: string, info: Combatant | undefined): number {
  const t = rule?.talentMult;
  const base = rule?.mult ?? 1;
  if (!t) return base;
  const rank = info?.talentsString ? talentRank(className, info.talentsString, t.name) : t.maxRank;
  return base + t.perRank * Math.min(rank, t.maxRank);
}

/**
 * The talent's threat multiplier for this tank: `mult`, or `perRank` by their rank (full rank when the log has no
 * talents), and 1 without a shield when the talent needs one (gear that isn't in the log counts as a shield).
 */
export function talentThreatMult(spec: TankSpec, info: Combatant | undefined): number {
  const t = spec.talent;
  if (!t) return 1;
  if (t.shieldOnly && info?.gear?.length) {
    const offHand = info.gear[OFF_HAND_SLOT]?.id;
    if (!offHand || !isShield(offHand)) return 1;
  }
  if (t.perRank) {
    const rank = info?.talentsString ? talentRank(spec.className, info.talentsString, t.name) : t.perRank.length;
    return rank > 0 ? t.perRank[Math.min(rank, t.perRank.length) - 1] : 1;
  }
  return t.mult ?? 1;
}

/** Defense skill from talents: the spec's talent by rank (full rank without talents), else TBC's assumed +10. */
export function talentDefense(spec: TankSpec, info: Combatant | undefined): number {
  if (spec.className === 'Druid') return 0;
  const t = spec.defenseTalent;
  if (!t) return 10;
  const rank = info?.talentsString ? talentRank(spec.className, info.talentsString, t.name) : 5;
  return rank * t.perRank;
}

const inBands = (bands: { startTime: number; endTime: number }[] | undefined, t: number) => !!bands?.some((b) => t >= b.startTime && t <= b.endTime);
const uptimeOf = (aura: WclAura | undefined, total: number) => (aura && total ? aura.totalUptime / total : 0);

/**
 * Active mitigation: uptime, and how many of the swings taken (and the crushes and crits) landed while it was up. A
 * warrior who never used Shield Block has it at 0. Holy Shield is a talent, so without it there's nothing to show.
 */
export function mitigationOf(spec: Pick<TankSpec, 'mitigation' | 'coversCrits'>, auras: WclAura[], swings: Pick<LogEvent, 'timestamp' | 'hitType'>[], totalMs: number): TankMetrics['mitigation'] {
  return spec.mitigation.flatMap((name) => {
    const a = auras.find((x) => x.name === name);
    if (!a && !(spec.coversCrits && swings.length)) return [];
    const up = (e: { timestamp: number }) => !!a && inBands(a.bands, e.timestamp);
    const crushes = swings.filter((e) => e.hitType === HIT.crush);
    return {
      name,
      icon: a?.abilityIcon ?? 'ability_defend.jpg',
      uptime: uptimeOf(a, totalMs),
      swingsCovered: swings.length ? swings.filter(up).length / swings.length : 0,
      crushesCovered: crushes.filter(up).length,
      crushesUncovered: crushes.filter((e) => !up(e)).length,
      critsUncovered: swings.filter((e) => e.hitType === HIT.crit && !up(e)).length,
    };
  });
}

/** Resource amounts of rage are logged tenfold. */
const RAGE_SCALE = 10;
/** The rage a swing finds is what they had this long before it: the time to react. */
const REACT_MS = 300;

/**
 * The tank's rage as the log last stated it before a time: on their casts and hits (the resource fields are the
 * source's), and on hits they took and rage they gained (the target's).
 */
export function rageOf(id: number, events: LogEvent[]): (t: number) => number | undefined {
  const points: [number, number][] = [];
  for (const e of events) {
    const theirs = e.resourceActor === 1 ? e.sourceID === id : e.resourceActor === 2 && e.targetID === id;
    const amount = theirs ? e.classResources?.find((r) => r.type === RAGE)?.amount : undefined;
    if (amount !== undefined) points.push([e.timestamp, amount / RAGE_SCALE]);
  }
  points.sort((a, b) => a[0] - b[0]);
  return (t) => {
    let [lo, hi] = [0, points.length];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid][0] <= t) lo = mid + 1;
      else hi = mid;
    }
    return points[lo - 1]?.[1];
  };
}

/**
 * Whether the first mitigation buff could have been pressed at a time: it was down, its cooldown was over and, when it
 * costs rage, there was enough (rage the log hasn't stated yet doesn't count as enough).
 */
export function mitigationReady(use: NonNullable<TankSpec['mitigationUse']>, bands: { startTime: number; endTime: number }[], casts: number[], rage: (t: number) => number | undefined) {
  return (t: number) =>
    !inBands(bands, t) && !casts.some((c) => c <= t && t - c < use.cooldownSec * 1000) && (use.rage === undefined || (rage(t - REACT_MS) ?? 0) >= use.rage);
}

/** A Sunder Armor this soon after another on five stacks (they last 30 s) could have waited. */
const FRESH_SUNDER_MS = 15_000;

/** The tank's Sunder Armor casts on an enemy with five fresh stacks, from everyone's Sunder events in time order. */
export function spareSunders(events: LogEvent[], id: number): number[] {
  const state = new Map<number, { stacks: number; lastCast: number }>();
  const out: number[] = [];
  for (const e of [...events].sort((a, b) => a.timestamp - b.timestamp)) {
    if (e.ability?.guid !== SUNDER_ARMOR.id || e.targetID === undefined) continue;
    const on = state.get(e.targetID) ?? { stacks: 0, lastCast: -Infinity };
    if (e.type === 'cast') {
      if (e.sourceID === id && on.stacks === 5 && e.timestamp - on.lastCast < FRESH_SUNDER_MS) out.push(e.timestamp);
      on.lastCast = e.timestamp;
    } else if (e.type === 'applydebuff') on.stacks = 1;
    else if (e.type === 'applydebuffstack') on.stacks = e.stack ?? on.stacks;
    else if (e.type === 'removedebuff') on.stacks = 0;
    state.set(e.targetID, on);
  }
  return out;
}

/** The tank spec of a player in this fight, if they tanked. */
export function tankSpecIn(data: TankFightData): TankSpec | undefined {
  const total = data.buffs.totalTime;
  const icon = data.raid.meleeTaken.find((e) => e.id === data.tank.id)?.icon ?? data.tank.icon;
  return tankSpecFor(icon, (name) => uptimeOf(data.buffs.auras.find((a) => a.name === name), total));
}

/** Defense, crit reduction and stat lean from the gear in combatant info. */
function gearOf(data: TankFightData, spec: TankSpec): TankGear | undefined {
  const info = data.raid.combatants.find((c) => c.sourceID === data.tank.id);
  if (!info?.gear?.length) return undefined;
  const st = gearStats(info.gear);
  const defense = BASE_DEFENSE + (st.def ?? 0) / DEFENSE_RATING + talentDefense(spec, info);
  const critReduction = (defense - BASE_DEFENSE) * 0.04;
  // Agility is armor and dodge for a bear as much as threat: half each.
  const agiMitigation = spec.className === 'Druid' ? (st.agi ?? 0) / 2 : 0;
  const mitigation = (st.sta ?? 0) + (st.def ?? 0) + (st.dodge ?? 0) + (st.parry ?? 0) + (st.block ?? 0) + (st.blockValue ?? 0) / 2 + (st.bonusArmor ?? 0) / 10 + agiMitigation;
  const threat = (st.str ?? 0) + (st.agi ?? 0) - agiMitigation + (st.hit ?? 0) + (st.exp ?? 0) + (st.crit ?? 0) + (st.ap ?? 0) / 2 + (st.feralAp ?? 0) / 2 + (st.spell ?? 0) + (st.holy ?? 0);
  return {
    defense: Math.round(defense),
    critReduction,
    critImmune: critReduction >= BOSS_CRIT - 0.01,
    mitigationLean: mitigation + threat ? mitigation / (mitigation + threat) : 0,
    stats: st,
  };
}

/** A tank who took this share of the boss's melee is its main tank. */
const MAIN_TANK_SHARE = 0.4;

export function tankMetrics(data: TankFightData, model = new FightModel(data.raid), spec = tankSpecIn(data)): TankMetrics {
  if (!spec) throw new BadRequest(`${data.tank.name} isn't tanking on this kill.`);
  const id = data.tank.id;
  const { T0, T1, durationSec: dur } = model;
  const totalMs = data.buffs.totalTime || T1 - T0;
  const aura = (name: string) => data.buffs.auras.find((a) => a.name === name);

  // The enemy they tanked: whoever swung at them most.
  const swingsByEnemy = new Map<number, number>();
  const enemyIds = new Set(data.enemies.map((e) => e.id));
  for (const e of model.damage) {
    if (e.targetID === id && e.ability?.name === 'Melee' && e.sourceID !== undefined && enemyIds.has(e.sourceID)) {
      swingsByEnemy.set(e.sourceID, (swingsByEnemy.get(e.sourceID) ?? 0) + 1);
    }
  }
  const bySwingCount = [...swingsByEnemy].sort((a, b) => b[1] - a[1]);
  // A tank who took a good share of the boss's melee tanked the boss, even when adds hit them more often (Landslide's
  // shardlings, Gyth beside Rend).
  const encounter = data.raid.fight.boss;
  const bossTableShare = data.lite ? data.lite.swingShare : bossMeleeShare(data.raid.meleeTaken, id, encounter);
  const bossId = bySwingCount.find(([e]) => data.enemies.find((x) => x.id === e)?.boss)?.[0];
  const tankedId = bossId !== undefined && bossTableShare >= MAIN_TANK_SHARE ? bossId : bySwingCount[0]?.[0];
  const tankedEnemy = data.enemies.find((e) => e.id === tankedId);
  const enemySwings = model.damage.filter((e) => e.sourceID === tankedId && e.ability?.name === 'Melee' && e.targetID !== undefined && model.players.has(e.targetID));
  const mine = enemySwings.filter((e) => e.targetID === id);
  // The boss's melee table, as for peers (their fights have only their own swings); adds aren't in it.
  const bySwings = enemySwings.length ? mine.length / enemySwings.length : 0;
  const swingShare = data.lite ? data.lite.swingShare : (tankedEnemy?.boss && bossMeleeShare(data.raid.meleeTaken, id, encounter)) || bySwings;
  // Nobody swung at them: an off-tank who never picked anything up, not an add tank.
  const role: TankRole = !tankedEnemy ? 'off' : !tankedEnemy.boss ? 'adds' : swingShare >= MAIN_TANK_SHARE ? 'main' : 'off';

  // Swing outcomes.
  const count = (t: number) => mine.filter((e) => e.hitType === t).length;
  const landed = mine.filter((e) => LANDED.has(e.hitType ?? -1));
  const n = mine.length || 1;
  const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const swings = {
    total: mine.length,
    hit: count(HIT.hit),
    crit: count(HIT.crit),
    crush: count(HIT.crush),
    block: count(HIT.block),
    dodge: count(HIT.dodge),
    parry: count(HIT.parry),
    miss: count(HIT.miss),
    avoided: (count(HIT.miss) + count(HIT.dodge) + count(HIT.parry)) / n,
    damagePerHit: avg(landed.map((e) => (e.amount ?? 0) + (e.absorbed ?? 0))),
    unmitigatedPerHit: avg(landed.filter((e) => (e.unmitigatedAmount ?? 0) > 0).map((e) => e.unmitigatedAmount!)),
  };

  // Survivability.
  const info = data.raid.combatants.find((c) => c.sourceID === id) as unknown as { armor?: number; stamina?: number } | undefined;
  // Armor as it was when hits landed (median): combatant info has it only at the pull. Hits with
  // far more armor than at the pull are under a big temporary buff, like TBC's Fel Rage (+20k
  // armor and a lot of health, not shown as a buff in the log); a tank who only took hits then
  // would read as 140k effective health, so those hits count for neither armor nor health.
  // Potions and Stoneform stay well under 1.5x. A druid's bear form doesn't (they can pull in caster form), so they go
  // by the hits they took in bear form instead.
  const tankBands = spec.tankAura.name.flatMap((nm) => aura(nm)?.bands ?? []);
  const hitsTaken = model.damage.filter((e) => e.targetID === id && e.resourceActor === 2 && (e.armor ?? 0) > 0);
  const byForm = spec.className === 'Druid' && hitsTaken.some((e) => inBands(tankBands, e.timestamp));
  const boosted = (e: LogEvent) => (byForm ? !inBands(tankBands, e.timestamp) : !!info?.armor && (e.armor ?? 0) > info.armor * 1.5);
  // Without an armor potion's armor: whether it covered the middle hit isn't their gear, so its uptime is shown apart.
  const potions = data.buffs.auras.filter((a) => ARMOR_POTIONS[a.name] && a.totalUptime > 0);
  const potionArmor = (t: number) => potions.reduce((s, a) => s + (inBands(a.bands, t) ? ARMOR_POTIONS[a.name] : 0), 0);
  // Hits without a healer's armor proc; all of them if it was up for every one.
  const procs = data.buffs.auras.filter((a) => ARMOR_PROCS.includes(a.name));
  const usable = hitsTaken.filter((e) => !boosted(e));
  const plain = usable.filter((e) => !procs.some((a) => inBands(a.bands, e.timestamp)));
  const armors = (plain.length ? plain : usable)
    .map((e) => e.armor! - potionArmor(e.timestamp))
    .sort((a, b) => a - b);
  // Combatant info's armor is from the pull, with a potion drunk before it.
  const armor = armors.length ? armors[armors.length >> 1] : Math.max(0, (info?.armor ?? 0) - potionArmor(T0));
  const hp = model.maxHp(id, boosted);
  const dr = armorReduction(armor);
  const potion = [...potions].sort((a, b) => b.totalUptime - a.totalUptime)[0];


  // The spec's debuffs on the enemy, by the spec's list: from anyone (another warrior's Thunder Clap counts), but
  // only the tank's own for those each player stacks separately (OWN_DEBUFFS). A shared slot (DEBUFF_SLOTS: Faerie
  // Fire or Curse of Recklessness, Demoralizing Shout or Roar) counts the time any of its debuffs was up.
  const bossDebuffs = spec.bossDebuffs
    .map((name) => {
      const table = OWN_DEBUFFS.includes(name) ? data.ownDebuffs : data.bossDebuffs;
      const slot = DEBUFF_SLOTS.find((s) => s.name === name);
      if (slot) {
        const found = data.bossDebuffs.auras.filter((x) => slot.members.includes(x.name));
        const total = data.bossDebuffs.totalTime || totalMs;
        return found.length ? { name, icon: found[0].abilityIcon, uptime: Math.min(1, tableUptime(found) / total) } : undefined;
      }
      const a = table?.auras.find((x) => x.name === name);
      return a && { name: a.name, icon: a.abilityIcon, uptime: uptimeOf(a, table!.totalTime || totalMs) };
    })
    .filter((a): a is NonNullable<typeof a> => !!a);

  // Casts: cooldowns, threat drops, taunts.
  const casts = model.casts.filter((e) => e.sourceID === id && e.type === 'cast' && e.ability);
  const at = (e: LogEvent) => Math.round((e.timestamp - T0) / 1000);
  const mitigation = mitigationOf(spec, data.buffs.auras, mine, totalMs);
  if (mitigation[0] && spec.mitigationUse && mine.length) {
    const { name } = mitigation[0];
    const rage = rageOf(id, [...casts, ...(data.done as LogEvent[]), ...model.resources, ...model.damage]);
    const ready = mitigationReady(spec.mitigationUse, aura(name)?.bands ?? [], casts.filter((e) => e.ability!.name === name).map((e) => e.timestamp), rage);
    mitigation[0].ready = mine.filter((e) => ready(e.timestamp)).length / mine.length;
    if (data.sunderEvents && dur) mitigation[0].spareSunders = spareSunders(data.sunderEvents as LogEvent[], id).filter(ready).length / (dur / 60);
  }
  // A potion drunk before the pull has no cast in the kill, only its buff from the first moment on (the log can have it start a
  // few milliseconds in).
  const prePull = data.buffs.auras
    .filter((a) => CONSUMABLE_COOLDOWNS[a.name] && a.bands?.some((b) => b.startTime - T0 < 1000) && !casts.some((e) => e.ability!.name === a.name && e.timestamp - T0 < 1000))
    .map((a) => ({ name: CONSUMABLE_COOLDOWNS[a.name], icon: a.abilityIcon, atSec: 0, prePull: true as const }));
  const usedInKill = casts
    .filter((e) => spec.cooldowns.includes(e.ability!.name) || CONSUMABLE_COOLDOWNS[e.ability!.name])
    .map((e) => ({ name: HEALING_POTIONS[e.ability!.guid] ?? CONSUMABLE_COOLDOWNS[e.ability!.name] ?? e.ability!.name, icon: e.ability!.abilityIcon, atSec: at(e), hpPct: model.hpAt(id, e.timestamp - 1) / 100 }));
  const cooldowns = [...prePull, ...usedInKill];
  const threatDrops = casts
    .filter((e) => spec.threatDrops.includes(e.ability!.name) && (e.targetID === undefined || e.targetID === id || e.targetID === -1))
    .map((e) => ({ name: e.ability!.name, atSec: at(e) }));
  const taunts = casts.filter((e) => spec.taunts.includes(e.ability!.name)).map((e) => ({ name: e.ability!.name, atSec: at(e), target: data.enemies.find((x) => x.id === e.targetID)?.name }));

  // Threat: WoWSims' formula, with the tanking aura's bands for when the multiplier applied.
  const catBands = aura('Cat Form')?.bands;
  const tankInfo = data.raid.combatants.find((c) => c.sourceID === id);
  const talentMult = talentThreatMult(spec, tankInfo);
  const unitMult = (t: number) => (inBands(tankBands, t) ? spec.tankAura.mult * talentMult : catBands && inBands(catBands, t) ? CAT_FORM_MULT : 1);
  // Attack power for threat that scales with it (Sunder Armor): the median on hits they took, where the event's
  // resource fields are the target's (resourceActor 2), as for armor; their own hits carry the enemy's.
  const aps = model.damage
    .filter((e) => e.targetID === id && e.resourceActor === 2 && (e.attackPower ?? 0) > 0)
    .map((e) => e.attackPower!)
    .sort((a, b) => a - b);
  const attackPower = aps.length ? aps[aps.length >> 1] : 0;
  const flatOf = (rule: ThreatRule | undefined, guid?: number) => flatThreat(rule, guid) + (rule?.apCoef ?? 0) * attackPower;
  // Hits of a split spell (Cleave) per cast: the hits of that spell at the same moment.
  const splitHits = new Map<string, number>();
  const splitKey = (e: LogEvent) => `${e.ability!.guid}@${e.timestamp}`;
  for (const e of data.done as LogEvent[]) {
    if (e.type === 'damage' && e.ability && spec.spells[e.ability.name]?.split && LANDED.has(e.hitType ?? 1)) splitHits.set(splitKey(e), (splitHits.get(splitKey(e)) ?? 0) + 1);
  }
  const byAbility = new Map<string, { threat: number; icon?: string }>();
  const windows = [5, 10, 20];
  const early = [0, 0, 0];
  const addThreat = (name: string, icon: string | undefined, t: number, threat: number) => {
    const row = byAbility.get(name) ?? { threat: 0, icon };
    row.threat += threat;
    byAbility.set(name, row);
    windows.forEach((w, i) => {
      if (t - T0 <= w * 1000) early[i] += threat;
    });
  };
  // Abilities with damage that landed, and when each ability missed: a Sunder Armor that lands logs no damage, one that
  // misses or is dodged logs a damage event of 0.
  const damaging = new Set<string>();
  const avoidedAt = new Map<string, number[]>();
  // Every threat event, for the opener and the threat on the enemy they tanked.
  const threatEvents: ThreatEvent[] = [];
  for (const e of data.done as LogEvent[]) {
    if (e.type !== 'damage' || !e.ability || (e.targetID !== undefined && model.players.has(e.targetID))) continue;
    if (!LANDED.has(e.hitType ?? -1) && e.hitType !== undefined) {
      avoidedAt.set(e.ability.name, [...(avoidedAt.get(e.ability.name) ?? []), e.timestamp]);
      threatEvents.push({ e, threat: 0 });
      continue;
    }
    damaging.add(e.ability.name);
    const rule = spec.spells[e.ability.name];
    // Righteous Fury only while it's up (the paladin's tank aura).
    const holyMult = spec.holyMult && e.ability.type === 2 && inBands(tankBands, e.timestamp) ? spec.holyMult.mult : 1;
    const flat = e.tick ? 0 : flatOf(rule, e.ability.guid) / (rule?.split ? (splitHits.get(splitKey(e)) ?? 1) : 1);
    const mult = e.tick && rule?.tickMult !== undefined ? rule.tickMult : ruleMult(rule, spec.className, tankInfo);
    const threat = (((e.amount ?? 0) + (e.absorbed ?? 0)) * mult * holyMult + flat) * unitMult(e.timestamp);
    addThreat(e.ability.name, e.ability.abilityIcon, e.timestamp, threat);
    threatEvents.push({ e, threat });
  }
  // Spells with flat threat and no damage (Sunder Armor, shouts, Faerie Fire): from their casts, except those that
  // missed (a miss event at the cast).
  for (const e of casts) {
    const rule = spec.spells[e.ability!.name];
    if (!rule?.flat || damaging.has(e.ability!.name)) continue;
    if (rule.onlyInTankAura && !inBands(tankBands, e.timestamp)) continue;
    if (avoidedAt.get(e.ability!.name)?.some((t) => Math.abs(t - e.timestamp) <= 250)) continue;
    const threat = flatOf(rule, e.ability!.guid) * unitMult(e.timestamp);
    addThreat(e.ability!.name, e.ability!.abilityIcon, e.timestamp, threat);
    threatEvents.push({ e, threat, cast: true });
  }
  // Rage and mana gained (Bloodrage, Primal Fury, Spiritual Attunement, potions): 5 threat per rage
  // and 0.5 per mana, as in WoWSims. WoWSims Forever scales rage threat by the stance (rageScaled) except for a few
  // sources; TBC's took no multiplier. Vampiric Touch's mana is the priest's threat, and mana from a spell marked
  // NO_THREAT (Shield Specialization) makes none.
  const unscaled = new Set(spec.unscaledRage ?? []);
  for (const e of model.resources) {
    if (e.type !== 'resourcechange' || e.targetID !== id || !e.ability || e.ability.guid === VAMPIRIC_TOUCH_MANA) continue;
    if (e.resourceChangeType === MANA && NO_THREAT.has(e.ability.guid)) continue;
    const per = e.resourceChangeType === RAGE ? THREAT_PER_RAGE : e.resourceChangeType === MANA ? THREAT_PER_MANA : 0;
    const gained = (e.resourceChange ?? 0) - (e.waste ?? 0);
    if (!per || gained <= 0) continue;
    const scaled = e.resourceChangeType === RAGE && spec.rageScaled && !unscaled.has(e.ability.guid) && !unscaled.has(e.ability.name);
    const threat = gained * per * (scaled ? unitMult(e.timestamp) : 1);
    addThreat(e.ability.name, e.ability.abilityIcon, e.timestamp, threat);
    threatEvents.push({ e, threat, cast: true, resource: true });
  }
  // Rage the log has no line for (a bear's Enrage ticks: 2 rage a second for 10 s), from the casts, threatening as any
  // rage gained.
  const unlogged = spec.unloggedRage;
  for (const e of unlogged ? casts.filter((c) => c.ability!.name === unlogged.spell) : []) {
    for (let i = 1; i <= unlogged!.ticks; i++) {
      const t = e.timestamp + i * unlogged!.periodMs;
      if (t > data.raid.fight.end_time) break;
      const threat = unlogged!.perTick * THREAT_PER_RAGE * (spec.rageScaled ? unitMult(t) : 1);
      addThreat(e.ability!.name, e.ability!.abilityIcon, t, threat);
      threatEvents.push({ e: { ...e, timestamp: t }, threat, cast: true, resource: true });
    }
  }
  // Their heals (WoW Forever, core/spell_result.go): 0.5 threat a point of health restored (overhealing makes none),
  // times the spell's heal multiplier (Holy Light and Flash of Light ×0.5), Righteous Fury's Holy bonus and their own
  // multiplier. Split between the enemies in combat like a rage or mana gain, so it counts the same way. Heals marked
  // NO_THREAT make none.
  for (const e of model.healing) {
    if (e.type !== 'heal' || e.sourceID !== id || !e.ability || NO_THREAT.has(e.ability.guid) || !(e.amount ?? 0)) continue;
    const holyMult = spec.holyMult && e.ability.type === 2 && inBands(tankBands, e.timestamp) ? spec.holyMult.mult : 1;
    const threat = e.amount! * THREAT_PER_HEAL * (spec.spells[e.ability.name]?.healMult ?? 1) * holyMult * unitMult(e.timestamp);
    addThreat(e.ability.name, e.ability.abilityIcon, e.timestamp, threat);
    threatEvents.push({ e, threat, cast: true, resource: true });
  }
  const totalThreat = [...byAbility.values()].reduce((s, r) => s + r.threat, 0);
  const onTanked = threatEvents.filter((x) => x.cast || x.e.targetID === tankedId).reduce((s, x) => s + x.threat, 0);
  // What an ability with no landed hits to go by is worth: its flat threat in the tanking stance or form.
  const usualFlat = (name: string) => flatOf(spec.spells[name]) * (tankBands.length ? spec.tankAura.mult * talentMult : 1);
  const opener = openerOf(threatEvents, casts, spec, T0, mine, usualFlat);
  if (data.sunderEvents && uptimeOf(data.bossDebuffs.auras.find((a) => a.name === 'Expose Armor'), data.bossDebuffs.totalTime || T1 - T0) < EXPOSED_SHARE) {
    const until = T0 + ((opener.startSec ?? 0) + OPENER_SEC) * 1000;
    const opened = threatEvents.filter((x) => !x.resource && x.e.targetID !== undefined && enemyIds.has(x.e.targetID) && x.e.timestamp >= T0 && x.e.timestamp <= until).map((x) => x.e);
    opener.sunders = openerSunders(data.sunderEvents, opened, {
      tank: id,
      dpsWarriors: data.raid.players.filter((p) => /^Warrior-(Fury|Arms)/.test(p.icon) && p.id !== id).length,
      nameOf: (n) => [...data.raid.players, ...data.enemies].find((a) => a.id === n)?.name ?? 'Someone',
    });
  }

  // Holding the enemy: first swing, and swings at players who aren't tanks.
  const firstSwing = enemySwings[0];
  const tankIds = new Set(model.tanks);
  const onNonTanks = enemySwings.filter((e) => !tankIds.has(e.targetID!) && e.targetID !== id).length;
  if (!data.lite && mine.length) {
    const holdUntil = T0 + ((opener.startSec ?? 0) + HOLD_SEC) * 1000;
    // Before its first swing at them it can be on whoever pulled; when that comes late, those swings count too.
    const from = mine[0].timestamp <= holdUntil ? mine[0].timestamp : T0;
    const lost = enemySwings.filter((e) => !tankIds.has(e.targetID!) && e.targetID !== id && e.timestamp > from && e.timestamp <= holdUntil);
    opener.lost = lost.map((e) => ({ atSec: (e.timestamp - T0) / 1000, name: model.name(e.targetID!) }));
  }

  // Damage taken, near-deaths and death.
  // Absorbed damage counts, as on Warcraft Logs and in the melee below.
  const taken = model.damage.filter((e) => e.targetID === id).reduce((s, e) => s + (e.amount ?? 0) + (e.absorbed ?? 0), 0);
  const meleeTaken = mine.reduce((s, e) => s + (e.amount ?? 0) + (e.absorbed ?? 0), 0);
  // While tanking: the melee taken over the share of the enemy's swings that came your way. By swings, not damage: the
  // damage share would give every tank in a kill the enemy's whole melee damage per second.
  const swingCountShare = (tankedEnemy?.boss && bossMeleeSwingShare(data.raid.meleeTaken, id, encounter)) || bySwings;
  // Per second it swung at you, for the tank sim, whose boss swings all fight: your swings times its swing timer. Bosses
  // that stop to cast, move or change phase (Kathris swung about a third of the kill) would read far under the sim.
  const bossMelee = bossMeleeOf(mine);
  const swingingSec = bossMelee ? mine.length * bossMelee.swingGapSec : 0;
  const { died } = ownDeath(model, id);
  const dead = model.deadSec(id);
  // What they cast over the kill, of their class's own abilities (not trinkets and potions).
  const aliveSec = Math.max(1, dur - dead);
  const known = new Set([...spec.gcd, ...spec.offGcd, ...Object.keys(spec.spells), ...spec.mitigation, ...spec.cooldowns, ...spec.taunts]);
  const castCounts = new Map<string, { n: number; icon?: string }>();
  for (const e of casts) {
    if (!known.has(e.ability!.name)) continue;
    const c = castCounts.get(e.ability!.name) ?? { n: 0, icon: e.ability!.abilityIcon };
    c.n++;
    castCounts.set(e.ability!.name, c);
  }
  const onGcd = casts.filter((e) => spec.gcd.includes(e.ability!.name)).length;
  const swungIn = (bands: { startTime: number; endTime: number }[] | undefined) => mine.filter((e) => inBands(bands, e.timestamp)).length / mine.length;
  const nearDeaths = model.drops(20).filter((d) => d.id === id && model.livedOn(id, d.t, 5000)).length;

  return {
    source: id,
    name: data.tank.name,
    icon: spec.icons[0],
    specLabel: spec.label,
    className: spec.className,
    role,
    tanked: tankedEnemy?.name ?? '–',
    ...(tankedEnemy?.guid ? { tankedNpc: tankedEnemy.guid } : {}),
    swingShare,
    survivability: {
      armor,
      armorReduction: dr,
      maxHp: hp.value,
      maxHpFrom: hp.from,
      effectiveHealth: hp.value / (1 - dr),
      stamina: info?.stamina ?? 0,
      ...(potion ? { armorPotion: { name: `${potion.name} Potion`, uptime: Math.min(1, uptimeOf(potion, totalMs)), effectiveHealth: hp.value / (1 - armorReduction(armor + ARMOR_POTIONS[potion.name])) } } : {}),
    },
    gear: gearOf(data, spec),
    swings,
    mitigation,
    bossDebuffs,
    tankAuraUptime: Math.min(1, spec.tankAura.name.reduce((s, nm) => s + uptimeOf(aura(nm), totalMs), 0)),
    catFormUptime: spec.className === 'Druid' ? uptimeOf(aura('Cat Form'), totalMs) : undefined,
    ...(mine.length ? { tankAuraOnSwings: swungIn(tankBands), ...(spec.className === 'Druid' ? { catFormOnSwings: swungIn(aura('Cat Form')?.bands) } : {}) } : {}),
    ...(spec.tankAura.name.some((nm) => aura(nm)?.assumed) ? { tankAuraAssumed: true as const } : {}),
    casts: [...castCounts].map(([name, c]) => ({ name, icon: c.icon, perMin: c.n / (aliveSec / 60) })).sort((a, b) => b.perMin - a.perMin),
    gcdShare: Math.min(1, (onGcd * GCD_SEC) / aliveSec),
    cooldowns,
    threatDrops,
    taunts,
    threat: {
      tps: dur ? totalThreat / dur : 0,
      onTanked: dur ? onTanked / dur : 0,
      opener: windows.map((w, i) => early[i] / Math.min(w, dur)) as [number, number, number],
      byAbility: [...byAbility]
        .map(([name, r]) => ({ name, icon: r.icon, share: totalThreat ? r.threat / totalThreat : 0 }))
        .sort((a, b) => b.share - a.share)
        .slice(0, 10),
    },
    holding: data.lite
      ? undefined
      : {
          firstSwingSec: firstSwing ? (firstSwing.timestamp - T0) / 1000 : undefined,
          firstSwingOnYou: firstSwing?.targetID === id,
          swingsOnNonTanks: onNonTanks,
          nonTankShare: enemySwings.length ? onNonTanks / enemySwings.length : 0,
        },
    dtps: dur ? taken / dur : 0,
    meleeDtps: dur ? meleeTaken / dur : 0,
    meleeDtpsTanking: swingingSec > 0 ? meleeTaken / Math.min(dur, swingingSec) : dur ? meleeTaken / dur / (swingCountShare > 0.05 ? Math.min(1, swingCountShare) : 1) : 0,
    opener,
    bossMelee,
    nearDeaths,
    died: !!died,
    ...(dead > 0 ? { deadSec: dead } : {}),
  };
}

/**
 * The tank's opener (see TankOpener). Their usual rates come from the rest of the kill: avoids among
 * all their attacks, crits per ability among attacks that landed (the overall rate for abilities
 * with few hits), and what each ability usually does when it lands, normally and as a crit.
 */
function openerOf(events: ThreatEvent[], casts: LogEvent[], spec: TankSpec, T0: number, swingsOnThem: LogEvent[], usualFlat: (name: string) => number): TankOpener {
  const sec = (t: number) => (t - T0) / 1000;
  const own = new Set([...spec.gcd, ...spec.offGcd, ...Object.keys(spec.spells)]);
  const castNames = new Set(casts.map((e) => e.ability!.name));
  // Their own attacks: auto attacks, their abilities and seals/judgements, not Thorns or Sanctuary.
  const isAttack = (x: { e: LogEvent; cast?: boolean }) => {
    const name = x.e.ability!.name;
    return !x.cast && !x.e.tick && (name === 'Melee' || own.has(name) || castNames.has(name) || name.startsWith('Judgement of'));
  };
  const attacksAll = events.filter(isAttack).sort((x, y) => x.e.timestamp - y.e.timestamp);
  const first = attacksAll.find((x) => x.e.timestamp >= T0);
  const start = first?.e.timestamp ?? T0;
  const end = start + OPENER_SEC * 1000;
  const engaged = (t: number) => t >= start && t <= end;

  // Usual rates over the rest of the kill.
  const stats = new Map<string, { landed: number; crits: number; landedSum: number; hitSum: number; hits: number; critSum: number }>();
  let restAvoided = 0;
  let restAttacks = 0;
  for (const x of attacksAll) {
    if (engaged(x.e.timestamp)) continue;
    restAttacks++;
    if (AVOIDED.has(x.e.hitType ?? -1)) {
      restAvoided++;
      continue;
    }
    const r = stats.get(x.e.ability!.name) ?? { landed: 0, crits: 0, landedSum: 0, hitSum: 0, hits: 0, critSum: 0 };
    r.landed++;
    r.landedSum += x.threat;
    if (x.e.hitType === HIT.crit) {
      r.crits++;
      r.critSum += x.threat;
    } else if (x.e.hitType === HIT.hit) {
      r.hits++;
      r.hitSum += x.threat;
    }
    stats.set(x.e.ability!.name, r);
  }
  const all = [...stats.values()];
  const overallCrit = all.reduce((s, r) => s + r.crits, 0) / (all.reduce((s, r) => s + r.landed, 0) || 1);
  const critRate = (name: string) => {
    const r = stats.get(name);
    return r && r.landed >= 10 ? r.crits / r.landed : overallCrit;
  };
  const critExtra = (name: string) => {
    const r = stats.get(name);
    return r?.crits && r.hits ? r.critSum / r.crits - r.hitSum / r.hits : 0;
  };
  const usual = (name: string) => {
    const r = stats.get(name);
    return r?.landed ? r.landedSum / r.landed : usualFlat(name);
  };
  const avoidRate = restAttacks ? restAvoided / restAttacks : 0;

  // Everything from the pull to the end of the window, in order.
  const shownUntil = Math.max(end, T0 + OPENER_SEC * 1000);
  const gcd = new Set(spec.gcd);
  const actions: TankOpenerAction[] = [];
  for (const x of events) {
    // Rage and mana gains count in the threat sums, but aren't actions (Bloodrage's cast is).
    if (x.e.timestamp < T0 || x.e.timestamp > shownUntil || x.e.tick || x.resource) continue;
    const name = x.e.ability!.name;
    const attack = isAttack(x);
    actions.push({
      t: sec(x.e.timestamp),
      name,
      icon: x.e.ability!.abilityIcon,
      outcome: x.cast ? 'cast' : (OUTCOME[x.e.hitType ?? 1] ?? 'hit'),
      threat: x.threat,
      ...(attack && AVOIDED.has(x.e.hitType ?? -1) ? { lost: usual(name) } : {}),
      ...(attack ? { attack: true } : {}),
      gcd: gcd.has(name),
    });
  }
  // Casts without a threat event of their own (Holy Shield, Shield Block, Bloodrage...).
  for (const e of casts) {
    if (e.timestamp < T0 || e.timestamp > shownUntil) continue;
    const t = sec(e.timestamp);
    const name = e.ability!.name;
    if (actions.some((a) => a.name === name && Math.abs(a.t - t) < 0.6)) continue;
    actions.push({ t, name, icon: e.ability!.abilityIcon, outcome: 'cast', threat: 0, gcd: gcd.has(name) });
  }
  actions.sort((a, b) => a.t - b.t);

  // Luck over the window from their first attack.
  const attacks = attacksAll.filter((x) => engaged(x.e.timestamp));
  const avoided = attacks.filter((x) => AVOIDED.has(x.e.hitType ?? -1));
  const landed = attacks.filter((x) => !AVOIDED.has(x.e.hitType ?? -1));
  const lostThreat = avoided.reduce((s, x) => s + usual(x.e.ability!.name), 0);
  const expectedAvoided = attacks.length * avoidRate;
  // An avoid is worth what the ones that happened were worth, or an average attack if none did.
  const perAvoid = avoided.length ? lostThreat / avoided.length : attacks.reduce((s, x) => s + usual(x.e.ability!.name), 0) / (attacks.length || 1);
  const avoidLuckThreat = (avoided.length - expectedAvoided) * perAvoid;
  const crits = landed.filter((x) => x.e.hitType === HIT.crit).length;
  const expectedCrits = landed.reduce((s, x) => s + critRate(x.e.ability!.name), 0);
  const critLuckThreat = landed.reduce((s, x) => s + (critRate(x.e.ability!.name) - (x.e.hitType === HIT.crit ? 1 : 0)) * critExtra(x.e.ability!.name), 0);

  // Abilities used, from their casts; damage stands in only for abilities with no cast events in
  // the log (on-swing seal and Thorns damage are not uses). Global cooldowns are the GCD ones.
  const uses = [
    ...casts.filter((e) => engaged(e.timestamp)).map((e) => ({ name: e.ability!.name, t: sec(e.timestamp) })),
    ...attacks.filter((x) => x.e.ability!.name !== 'Melee' && !castNames.has(x.e.ability!.name) && spec.spells[x.e.ability!.name]).map((x) => ({ name: x.e.ability!.name, t: sec(x.e.timestamp) })),
  ];
  const offGcd = new Set(spec.offGcd);
  const abilities: Record<string, number> = {};
  for (const u of uses) if (own.has(u.name)) abilities[u.name] = (abilities[u.name] ?? 0) + 1;
  const firstOwn = [...casts.filter((e) => e.timestamp >= T0 && (gcd.has(e.ability!.name) || offGcd.has(e.ability!.name))).map((e) => e.timestamp), ...attacksAll.filter((x) => x.e.ability!.name !== 'Melee').map((x) => x.e.timestamp)].filter((t) => t >= T0);
  const sum = (from: number, to: number) => events.filter((x) => x.e.timestamp >= from && x.e.timestamp <= to).reduce((s, x) => s + x.threat, 0);
  return {
    windowSec: OPENER_SEC,
    pullThreat: sum(T0, T0 + OPENER_SEC * 1000),
    ...(first ? { startSec: sec(start) } : {}),
    ...(swingsOnThem.length ? { bossSwingSec: Math.max(0, sec(swingsOnThem[0].timestamp)) } : {}),
    ...(firstOwn.length ? { firstActionSec: sec(Math.min(...firstOwn)) } : {}),
    threat: sum(start, end),
    attacks: attacks.length,
    avoided: avoided.length,
    expectedAvoided,
    lostThreat,
    crits,
    landed: landed.length,
    expectedCrits,
    avoidLuckThreat,
    critLuckThreat,
    luckThreat: avoidLuckThreat + critLuckThreat,
    gcds: uses.filter((u) => gcd.has(u.name)).length,
    possibleGcds: Math.floor(OPENER_SEC / GCD_SEC) + 1,
    abilities,
    actions,
  };
}

/**
 * How the enemy swung at them: the median time between swings while they tanked it (gaps over 4 s
 * are breaks), so parry-hasted swings don't count (the sim adds parry haste itself). A boss dual
 * wields when a quarter or more of the gaps are under 0.6 s (the off-hand right after the main
 * hand); then each weapon's time is the median gap to the swing after next, and the overall gap
 * half of that. Plus its average hit before armor and block. Given several tanks' swings (`more`, of other kills),
 * all of them together.
 */
export function bossMeleeOf(mine: LogEvent[], ...more: LogEvent[][]): TankBossMelee | undefined {
  const gaps: number[] = [];
  const pairs: number[] = [];
  for (const swings of [mine, ...more]) {
    const at = (i: number) => swings[i].timestamp / 1000;
    for (let i = 1; i < swings.length; i++) {
      if (at(i) - at(i - 1) < 4) gaps.push(at(i) - at(i - 1));
      if (i >= 2 && at(i) - at(i - 2) < 6) pairs.push(at(i) - at(i - 2));
    }
  }
  const all = [mine, ...more].flat();
  const hits = all.filter((e) => (e.hitType === HIT.hit || e.hitType === HIT.block) && (e.unmitigatedAmount ?? 0) > 0).map((e) => e.unmitigatedAmount!);
  if (gaps.length < 10 || hits.length < 5) return undefined;
  const mid = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
  const dualWield = gaps.filter((g) => g < 0.6).length >= gaps.length / 4;
  return {
    swingGapSec: dualWield ? mid(pairs) / 2 : mid(gaps),
    dualWield,
    hitBeforeArmor: hits.reduce((s, x) => s + x, 0) / hits.length,
    swings: all.length,
  };
}

export function tankFightSummary(model: FightModel, tanks: TankMetrics[]): TankFightSummary {
  return { fight: model.data.fight.id, encounter: { id: model.data.fight.boss, name: model.data.fight.name }, durationSec: model.durationSec, tanks };
}
