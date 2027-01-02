// Gathers everything we need about one player in one fight from Warcraft Logs.
import { type OwnDeath, deadSec, deadTimes, ownDeathOf } from '../../shared/death.ts';
import { BadRequest } from '../errors.ts';
import { addsOf, type AbilityOnAdds, type SimAdd } from './adds.ts';
import { bossTurns, debuffsPerBoss, mainBossArmor, mainBossDebuffs, phaseTurns, secondBosses } from './severalBosses.ts';
import { coveredLength } from './auraSlots.ts';
import { onBossBands, onBossTime } from './bossDebuffs.ts';
import { debuffCastsFilter, debuffCastsOf, type DebuffCast, type TankDebuff } from './debuffCasts.ts';
import { hitsOn, loggedHits, rageFromHits, type LoggedHit } from './hits.ts';
import type { AbilityCasts, AuraUptime, CooldownUse, GearItem, PetSummary, PlayerFight } from '../../shared/types.ts';
import { FLASK_BUFF_IDS, PET_SCROLL_IDS, detectConsumes, slayerPotion, tempEnchantName, type DetectedConsumes } from '../data/consumes.ts';
import { enchantInfo, enchantLabel, enchantable, fixedSpellName, itemInfo, spellName } from '../data/db.ts';
import { talentRank } from '../data/talents.ts';
import { GEAR_SLOT, bonusSkill, bossDodgePct, dualWields, gearHitRating, specialMissPct, spellMissPct } from './weaponSkill.ts';
import { BOSS_FEARS, BOSS_PHASES, bossInfo, npcArmor } from '../game.ts';
import { closestTalentPreset } from '../sim/request.ts';
import { abilityDamage } from './abilityDamage.ts';
import { damagePace, type DamagePace } from './pace.ts';
import { bossHpTimeline, type BossHpPoint } from './gaps.ts';
import { CHARMED } from '../../shared/abilityCompare.ts';
import { chanceRolls, procEventsFilter, procUses } from './procSpells.ts';
import { addsInPhases, damageWindows, executeShare, lostControl, type LostControl } from './phases.ts';
import { WINDFURY_HITS, WINDFURY_TOTEM, raidTotems, windfuryBands, windfuryUptime } from './totems.ts';
import { iconByTalents } from '../specs/trees.ts';
import { castLabel, type ProcSpell, type SpecConfig } from '../specs/types.ts';
import { DRAGONLING_BUFFET, SIM_DEBUFF_IDS, type WeaponTotemHits } from '../sim/environment.ts';
import { armoryRace } from '../armory/race.ts';
import type { WclClient } from '../wcl/client.ts';
import { debuffsOnFilter } from '../wcl/fetchCore.ts';
import { wclV2 } from '../wcl/v2.ts';
import { FREE_MANA_DEBUFFS, freeManaOf, isBossEnemy, isPullInfo, normalizeCombatantInfo } from '../wcl/forever.ts';
import { oldChiliDamage } from './chili.ts';
import { flasksAtPulls, pullsOf } from './flasks.ts';
import { drunkBefore, slayerFromLog } from './slayerPotion.ts';
import { assumedClassBuffs, longBuffEvents, longBuffUptimes, withAssumedBuffs, withLongBuffs } from './longBuffs.ts';
import { DEBUFF_EVENT_TYPES, auraTable } from './auraEvents.ts';
import { assumedEventBuffs } from './eventBuffs.ts';
import type { WclActor, WclAura, WclCombatantInfo, WclEvent, WclFight, WclFightsResponse, WclTableAuras, WclTableEntry } from '../wcl/types.ts';

// Warcraft Logs gear array index -> slot name. Shirt (3) and tabard (18) are skipped.
export const WCL_SLOTS: Record<number, string> = {
  0: 'Head',
  1: 'Neck',
  2: 'Shoulder',
  14: 'Back',
  4: 'Chest',
  8: 'Wrist',
  9: 'Hands',
  5: 'Waist',
  6: 'Legs',
  7: 'Feet',
  10: 'Finger 1',
  11: 'Finger 2',
  12: 'Trinket 1',
  13: 'Trinket 2',
  15: 'Main Hand',
  16: 'Off Hand',
  17: 'Ranged',
};
/** WoWSims equipment order, as WCL gear indexes. */
export const SIM_SLOT_ORDER = [0, 1, 2, 14, 4, 8, 9, 5, 6, 7, 10, 11, 12, 13, 15, 16, 17];

/** Weapon totems show as damage of the player's, not buffs: Windfury Totem's extra attack (totems.ts), Flametongue Totem's hit. */
const FLAMETONGUE_TOTEM_HIT = 16368;

export const RACIALS: Record<string, string> = {
  'Blood Fury': 'RaceOrc',
  Berserking: 'RaceTroll',
  Stoneform: 'RaceDwarf',
  'Will of the Forsaken': 'RaceUndead',
  'War Stomp': 'RaceTauren',
  'Escape Artist': 'RaceGnome',
  Shadowmeld: 'RaceNightElf',
  'Arcane Torrent': 'RaceBloodElf',
  "Elune's Light": 'RaceNightElf',
  'Eureka!': 'RaceGnome',
  'Read Leyline': 'RaceHighOrderSkyborne',
  Skysight: 'RaceWindshaperSkyborne',
};
/** Passive racials that show only as damage: Forever's Undead Touch of the Grave (1260198). */
const DAMAGE_RACIALS: Record<string, string> = { 'Touch of the Grave': 'RaceUndead' };

/** Server-side data kept for building sims; not sent to the browser. */
export interface PlayerFightRaw {
  fight: PlayerFight;
  combatant?: WclCombatantInfo;
  consumes: DetectedConsumes;
  /** The boss debuffs with their times on the clock (`fight.bossDebuffs` has them by the player's time on the boss), for a tank's opener (spec.tankOpener). */
  debuffTimes?: AuraUptime[];
  /** The raid's casts of the tank's own debuffs (spec.tankDebuffs). */
  debuffCasts?: DebuffCast[];
  raceProto: string;
  /** Share of the fight the boss spent below 20% health (from the first Execute, or from its health and the adds' where it healed up again), if known. */
  executeProportion?: number;
  /** Whether the player had a pet out during the fight. */
  hasPet: boolean;
  /** Icons of the player's permanent pets in the fight ("spell_shadow_summonfelhunter"), even ones that did no damage. */
  petIcons: string[];
  /**
   * Auras the player gave themselves or the party (Trueshot Aura, Judgement of the Crusader...), by
   * name: for spec.sim.selfProvided, so the sim doesn't get them from the raid and the class both.
   */
  ownAuras: string[];
  /** Per-ability hit/crit/miss counts and average damage, for the RNG analysis. */
  outcomes: AbilityOutcome[];
  encounterId: number;
  encounterName: string;
  /** Weapon totems' hits the player did, and their melee swings: the totems have no buff in the log. Windfury Totem has a row in `buffs` from its hits (totems.ts); without one this says whether it was up. */
  weaponTotems?: WeaponTotemHits;
  /** Every idle gap; `fight.gaps` keeps only the 25 longest. */
  allGaps: { start: number; duration: number }[];
  /** The boss's health from the player's own hits, one point per second. */
  bossHp: BossHpPoint[];
  /** The player's spec.resourceAtPull resource at the pull (rage), when the spec reads it. */
  resourceAtPull?: number;
  /** Mana a boss mechanic paid for (FREE_MANA_DEBUFFS): the sim gets it as MP5. */
  freeMana?: { name: string; uptimePct: number; mana: number; mp5: number; hastePct: number };
  /** Other raiders' Arcanite Dragonlings, when their Flame Buffet was on the boss (at most the sim's 5). Older stored analyses have none. */
  raidDragonlings?: number;
  /** The adds the player hit, as their sims fight them (adds.ts). Older stored analyses have none. */
  adds?: SimAdd[];
  /** Bosses the player hit at the same time as the first, as more targets for their sims (severalBosses.ts). */
  secondBosses?: SimAdd[];
  /** In a fight with several bosses: the armor of the one the player was on, before debuffs. */
  bossArmor?: number;
  /** Rage and Enrage from the hits a warrior took, as their sims replay them (hits.ts). Older stored analyses have none. */
  hits?: LoggedHit[];
  /** When a boss had the player feared, which their sims sit out too (phases.ts). Older stored analyses have none. */
  feared?: LostControl[];
  /** Each ability's damage on those adds, for Play by ability (outcomes are on the boss alone). */
  addAbilities?: Record<string, AbilityOnAdds>;
  /** How often procs counted one by one could have come, where the outcomes can't tell (procSpells.ts chanceRolls). Older stored analyses have none. */
  chanceRolls?: Record<string, { rolls: number; got?: number }>;
  /** When in the kill each ability's damage came, for the sims of a player who died (pace.ts). Older stored analyses have none. */
  pace?: DamagePace;
}

export interface AbilityOutcome {
  /** Pet and guardian abilities are "Pet: Bite", "Pet: Melee"... */
  name: string;
  /** Done by a pet or guardian: its luck counts, but not towards the player's own crit and hit. */
  pet?: boolean;
  total: number;
  /** Landed hits including crits and glancing blows. */
  landed: number;
  crits: number;
  /** Misses, dodges, parries and resists. */
  avoided: number;
  /** DoT ticks: a poison or bleed the log shows only as ticks (Deadly Poison). */
  ticks?: number;
  /** DoT ticks on the boss that landed, and how many of them crit (Forever's DoTs crit), with the average normal and crit tick. */
  tickRolls?: TickRolls;
  /** A DoT without direct hits: its casts on the boss, which its misses (logged as damage events) count against. */
  applications?: number;
  normalAvg: number;
  critAvg: number;
  /** The log's icon for it ("ability_meleedamage.jpg"). */
  icon?: string;
  /** Spells only, direct hits (not DoT ticks): damage lost to partial resists, and the damage those hits would have done unresisted. */
  resists?: { resisted: number; potential: number };
}

export interface TickRolls {
  landed: number;
  crits: number;
  normalAvg: number;
  critAvg: number;
}

interface WclHitDetail {
  type: string;
  count: number;
  total: number;
}

type WclDamageEntry = WclTableEntry & { hitdetails?: WclHitDetail[]; missdetails?: WclHitDetail[]; critHitCount?: number; tickCount?: number };

/** Hits and misses of these damage rows: swings, for melee and weapon totems. */
const swingsOf = (entries: WclDamageEntry[]) => entries.reduce((s, e) => s + (e.hitCount ?? 0) + (e.missCount ?? 0), 0);

function outcomeOf(name: string, e: WclDamageEntry): AbilityOutcome {
  const detail = (type: string) => e.hitdetails?.find((h) => h.type === type);
  const normal = detail('Hit');
  const crit = detail('Critical Hit');
  return {
    name,
    total: e.total,
    landed: e.hitCount ?? 0,
    crits: e.critHitCount ?? crit?.count ?? 0,
    // Full spell misses aren't in missdetails/missCount on fresh; they show as casts without a hit.
    avoided:
      (e.missdetails ?? []).reduce((s, m) => s + m.count, 0) ||
      e.missCount ||
      (e.hitCount && e.uses ? Math.max(0, e.uses - e.hitCount) : 0),
    normalAvg: normal?.count ? normal.total / normal.count : 0,
    critAvg: crit?.count ? crit.total / crit.count : 0,
    ...(e.tickCount ? { ticks: e.tickCount } : {}),
    ...(e.abilityIcon ? { icon: e.abilityIcon } : {}),
  };
}

/**
 * Damage a partial resist took off one hit. The log's "resisted" is 25/50/75% of the hit's base
 * damage (before talents, debuffs and crits), not of the damage lost. The resist applies to the
 * final damage, so a 25% resist means the hit lost a third of what landed.
 */
function resistLoss(e: WclEvent): number {
  if (typeof e.resisted !== 'number' || e.resisted <= 0 || typeof e.amount !== 'number') return 0;
  const base = typeof e.unmitigatedAmount === 'number' && e.unmitigatedAmount > 0 ? e.unmitigatedAmount : 0;
  const tier = base ? Math.min(0.75, Math.max(0.25, Math.round((e.resisted / base) * 4) / 4)) : 0;
  return tier ? (e.amount * tier) / (1 - tier) : e.resisted;
}

// Warcraft Logs hit types: hit, crit, block, crit block, glancing, crushing, and partly resisted hits and crits
// land; miss, dodge, parry, immune and full resist don't.
const LANDED_HIT = new Set([1, 2, 4, 5, 6, 15, 16, 17]);
const AVOIDED_HIT = new Set([0, 7, 8, 10, 14]);
const CRIT_HIT = new Set([2, 5, 17]);
const NORMAL_HIT = new Set([1, 16]);
const hitTypeOf = (e: WclEvent) => (typeof e.hitType === 'number' ? e.hitType : 1);

/**
 * One ability's outcome on the given targets (the boss) only, from the damage events of whoever
 * did it. The sim has one target, and adds (lower level, no resistances) miss, resist and crit
 * differently, so the luck analysis only counts hits on the boss. Full spell misses have no event;
 * those keep the table's count, scaled to the targets' share of the hits. Without events for the
 * ability (or without targets), the table's outcome is kept. The damage and ticks on the adds are counted on their own
 * (adds.ts), so none of them may stay in here, for abilities that only tick too.
 */
export function outcomeOn(o: AbilityOutcome, events: WclEvent[], targets: Set<number>): AbilityOutcome {
  if (!targets.size) return o;
  const landed = (xs: WclEvent[]) => xs.filter((e) => LANDED_HIT.has(hitTypeOf(e)));
  const avoided = (xs: WclEvent[]) => xs.filter((e) => AVOIDED_HIT.has(hitTypeOf(e))).length;
  const dmg = (e: WclEvent) => Number(e.amount ?? 0) + Number(e.absorbed ?? 0);
  const avg = (xs: WclEvent[]) => (xs.length ? xs.reduce((s, e) => s + dmg(e), 0) / xs.length : 0);
  const ticks = landed(events.filter((e) => e.type === 'damage' && e.tick && targets.has(e.targetID!)));
  const tickCrits = ticks.filter((e) => CRIT_HIT.has(hitTypeOf(e)));
  const damaging = events.filter((e) => e.type === 'damage');
  // DoT ticks on the targets count towards the ability's damage, as in the table.
  const total = damaging.filter((e) => targets.has(e.targetID!)).reduce((s, e) => s + dmg(e), 0);
  const withTicks = (x: AbilityOutcome): AbilityOutcome =>
    ticks.length
      ? { ...x, tickRolls: { landed: ticks.length, crits: tickCrits.length, normalAvg: avg(ticks.filter((e) => !CRIT_HIT.has(hitTypeOf(e)))), critAvg: avg(tickCrits) } }
      : x;
  if (!damaging.length) return o;
  const direct = damaging.filter((e) => !e.tick);
  const tickCount = o.ticks ? { ticks: ticks.length } : {};
  if (!direct.length) return withTicks({ ...o, total, ...tickCount });
  const on = direct.filter((e) => targets.has(e.targetID!));
  const landedAll = landed(direct).length;
  const hits = landed(on);
  const resisted = on.reduce((s, e) => s + resistLoss(e), 0);
  const potential = hits.reduce((s, e) => s + Number(e.amount ?? 0), 0) + resisted;
  return withTicks({
    ...o,
    total,
    ...tickCount,
    landed: hits.length,
    crits: hits.filter((e) => CRIT_HIT.has(hitTypeOf(e))).length,
    avoided: avoided(direct) ? avoided(on) : landedAll ? Math.round((o.avoided * hits.length) / landedAll) : o.avoided,
    normalAvg: avg(hits.filter((e) => NORMAL_HIT.has(hitTypeOf(e)))),
    critAvg: avg(hits.filter((e) => CRIT_HIT.has(hitTypeOf(e)))),
    ...(o.resists ? { resists: potential ? { resisted, potential } : undefined } : {}),
  });
}

/** WoWSims stat index of expertise rating; 10 rating takes 1% off the boss's dodge (base_stats_auto_gen.go). */
const EXPERTISE_RATING_STAT = 21;
const EXPERTISE_RATING_PER_PCT = 10;
const enchantStats = (id: number) => enchantInfo(id)?.st;

/**
 * Hit chance against the cap. The rating is the combatant info's (TBC) or the gear's (Forever: none in the log);
 * with spec.hit.weaponSkill the cap is the main hand's special-attack miss chance for its weapon skill, and dual
 * wielders' white cap is 19% above it. With the gear's rating (Forever) the cap follows the boss's level: a dungeon
 * boss (62) takes 6% for spells and specials, a raid boss (63) 17% and 8%; spec.hit.capPct is the raid boss's.
 */
export function hitChance(spec: SpecConfig, combatant: WclCombatantInfo | undefined, talents: string, race: string, levelDiff = 3): PlayerFight['hit'] {
  const gear = combatant?.gear ?? [];
  const rating = spec.hit.stat === 'gear' ? (gear.length ? gearHitRating(gear, enchantStats) : undefined) : combatant?.[spec.hit.stat];
  if (typeof rating !== 'number') return undefined;
  const fromRating = rating / spec.hit.perPct;
  const extras: string[] = [];
  let pct = fromRating;
  const mainHand = itemInfo(gear[GEAR_SLOT.mainHand]?.id ?? 0);
  for (const t of spec.hit.talents) {
    const points = talentRank(spec.className, talents, t.name);
    if (!points || (t.offHandOnly && !dualWields(gear))) continue;
    const add = t.pctByRank ? (t.pctByRank[points - 1] ?? 0) : points * (t.pctPerPoint ?? 0);
    // An off-hand talent doesn't help specials or the main hand, which the cap here is for.
    if (t.offHandOnly) {
      extras.push(`${t.name} +${add}% off hand only`);
      continue;
    }
    pct += add;
    extras.push(`${t.name} +${add}%`);
  }
  // Dwarves: Artisan's Precision, 1% hit (sim/core/racials.go).
  if (race === 'RaceDwarf' && !spec.caster) {
    pct += 1;
    extras.push('Dwarf +1%');
  }
  const bonus = spec.hit.weaponSkill && mainHand ? bonusSkill(gear, GEAR_SLOT.mainHand) : 0;
  const capAt = (diff: number) =>
    spec.hit.stat !== 'gear' ? spec.hit.capPct : spec.caster ? spellMissPct(diff) : specialMissPct(spec.hit.weaponSkill && mainHand ? bonus : 0, diff);
  const capPct = capAt(levelDiff);
  let whiteCapPct = spec.hit.whiteCapPct;
  if (spec.hit.weaponSkill && mainHand) {
    if (bonus) extras.push(`weapon skill +${bonus}`);
    if (dualWields(gear)) whiteCapPct = capPct + 19;
  }
  const raidCapPct = levelDiff < 3 ? capAt(3) : undefined;
  return { pct, capPct, fromRating, extras, ...(whiteCapPct ? { whiteCapPct } : {}), ...(raidCapPct !== undefined && raidCapPct !== capPct ? { raidCapPct } : {}) };
}

/**
 * Melee: how much of the boss's dodge is gone. Forever has expertise rating (10 per 1%) and weapon skill (0.1% per
 * point); the boss dodges 5% plus 0.1% per point of skill gap (6.5% at no bonus skill, sim/core/target.go). Points
 * and the cap are in tenths of a percent.
 */
function expertiseOf(spec: SpecConfig, combatant: WclCombatantInfo | undefined, talents: string, levelDiff = 3): PlayerFight['expertise'] {
  const gear = combatant?.gear ?? [];
  if (spec.caster || !spec.hit.weaponSkill || !gear.length) return undefined;
  let rating = 0;
  for (const g of gear) {
    if (!g?.id) continue;
    rating += itemInfo(g.id)?.st?.[EXPERTISE_RATING_STAT] ?? 0;
    if (g.permanentEnchant) rating += enchantStats(g.permanentEnchant)?.[EXPERTISE_RATING_STAT] ?? 0;
  }
  const fromRating = rating / EXPERTISE_RATING_PER_PCT;
  const skill = bonusSkill(gear, GEAR_SLOT.mainHand);
  const extras = skill ? [`weapon skill +${skill} (${(skill * 0.1).toFixed(1)}%)`] : [];
  let fromTalents = 0;
  for (const t of spec.expertise?.talents ?? []) {
    const points = talentRank(spec.className, talents, t.name);
    if (!points) continue;
    fromTalents += points * t.perPoint;
    extras.push(`${t.name} ${(points * t.perPoint).toFixed(1)}%`);
  }
  // The boss's dodge at no bonus skill; bonus skill counts on the points side.
  const dodgePct = bossDodgePct(levelDiff);
  return { points: Math.round((fromRating + skill * 0.1 + fromTalents) * 10), capPoints: Math.round(dodgePct * 10), fromRating, extras };
}

/**
 * DPS a Power Infusion added: 20% cast speed for 15 s means 1/6 of the direct damage done under it
 * came from the haste. It doesn't stack with Bloodlust, so time under both doesn't count. DoT
 * ticks aren't hasted. Only measured for casters (their damage events are fetched anyway).
 */
function powerInfusionGain(auras: WclAura[], events: WclEvent[], source: number, durationSec: number): PlayerFight['powerInfusion'] {
  const pi = auras.find((a) => a.name === 'Power Infusion');
  if (!pi?.bands?.length) return undefined;
  const lust = auras.find((a) => a.name === 'Bloodlust' || a.name === 'Heroism')?.bands ?? [];
  const inside = (t: number, bands: { startTime: number; endTime: number }[]) => bands.some((b) => t >= b.startTime && t <= b.endTime);
  let damage = 0;
  for (const e of events) {
    if (e.type !== 'damage' || e.sourceID !== source || e.tick || typeof e.amount !== 'number') continue;
    if (inside(e.timestamp, pi.bands) && !inside(e.timestamp, lust)) damage += e.amount;
  }
  return { uses: pi.totalUses || pi.bands.length, dps: durationSec ? damage / 6 / durationSec : 0 };
}

// Summon spells of permanent pets: a hunter's pet is "Call Pet" in the damage table, a warlock's
// demon its summon. Anything else with an owner is a guardian (Fire Elemental, trinket summons) or a totem.
const PET_SUMMONS = new Set([883, 688, 712, 691, 697, 30146, 31687]);
// WoW Forever's sim summons every item guardian from the game files (Battle Chicken, Arcanite Dragonling:
// sim/common/shared/item_guardians.go) and the class ones, merged as "Pet: <ability>", so every pet and guardian
// ability goes in as "Pet: <ability>".

/**
 * A hunter pet's family (WoWSims Forever's PetType name) from the abilities it used: most families have one ability of
 * their own (sim/hunter/pet_families_auto_gen.go). Bite and Claw alone (Cat, Raptor, Bear, Carrion Bird) come out as
 * Cat, Claw alone as Bird of Prey, Bite alone as Wolf.
 */
export function petFamily(abilities: string[]): string | undefined {
  const has = (n: string) => abilities.includes(n);
  const own: [string, string][] = [
    ['Lightning Breath', 'WindSerpent'],
    ['Scorpid Poison', 'Scorpid'],
    ['Lava Breath', 'CoreHound'],
    ['Savage Rend', 'Raptor'],
    ['Dismember', 'Crocilisk'],
    ['Pinch', 'Crab'],
    ['Thunderstomp', 'Gorilla'],
    ['Tendon Rip', 'Hyena'],
    ["Trickster's Dance", 'Fox'],
    ['Demoralizing Screech', 'CarrionBird'],
    ['Swipe', 'Bear'],
    ['Furious Howl', 'Wolf'],
  ];
  const found = own.find(([ability]) => has(ability));
  if (found) return found[1];
  if (has('Claw')) return has('Bite') ? 'Cat' : 'BirdOfPrey';
  if (has('Bite')) return 'Wolf';
  return undefined;
}

/**
 * Pets, guardians and totems in a player's damage table: composite entries whose subentries are
 * the pet's abilities. Pet and guardian abilities also go into the luck analysis as "Pet: <name>". A totem's hits
 * (Searing Totem's "Attack") go in under the totem's name instead: the sim reports them as the player's own spell,
 * the totem's summon (Searing Totem 10438).
 */
function petsOf(
  entries: (WclDamageEntry & { composite?: boolean; subentries?: (WclDamageEntry & { actorName?: string; actor?: number })[] })[],
  total: number,
  owner: string,
  unmodeled: string[] = [],
  // An ability's outcome on the boss only, by who did it (see outcomeOn).
  onBoss: (o: AbilityOutcome, actor: number | undefined, guid: number) => AbilityOutcome = (o) => o,
) {
  const pets: (PetSummary & { actor?: number })[] = [];
  const outcomes: AbilityOutcome[] = [];
  const totems = new Map<number, string>();
  for (const e of entries) {
    if (!e.composite || !e.subentries?.length) continue;
    // Fire and Earth Elementals come from a "totem" too, but they're guardians the sim summons.
    const summon = spellName(e.guid, e.name);
    const kind: PetSummary['kind'] = PET_SUMMONS.has(e.guid) ? 'pet' : /totem/i.test(summon) && !/elemental/i.test(summon) ? 'totem' : 'guardian';
    const abilities = e.subentries.map((s) => (s.guid === 1 || s.guid < 0 ? 'Melee' : spellName(s.guid, s.name)));
    pets.push({
      // A pet's own name (often localized; the entry itself is named after Call Pet), or the
      // summon for guardians and totems.
      name: kind === 'pet' ? (e.subentries[0].actorName ?? e.name) : spellName(e.guid, e.name),
      kind,
      ...(kind === 'pet' && owner === 'Hunter' ? { family: petFamily(abilities) } : {}),
      summon: spellName(e.guid, e.name),
      actor: e.subentries[0].actor,
      damage: e.total,
      sharePct: total ? (e.total / total) * 100 : 0,
      abilities,
    });
    if (kind === 'totem') {
      for (const s of e.subentries) if (s.actor !== undefined) totems.set(s.actor, summon);
      e.subentries.forEach((s) => outcomes.push(onBoss(outcomeOf(summon, s), s.actor, s.guid)));
      continue;
    }
    // Guardians the sim can't summon are left out of real DPS anyway.
    if (unmodeled.includes(spellName(e.guid, e.name))) continue;
    e.subentries.forEach((s, i) => outcomes.push(onBoss({ ...outcomeOf(`Pet: ${abilities[i]}`, s), pet: true }, s.actor, s.guid)));
  }
  return { pets: pets.sort((a, b) => b.damage - a.damage), outcomes, totems };
}

/** An Arcanite Dragonling's NPC ID, the same in every log language. */
const DRAGONLING_NPC = 12473;

const SCROLL_MS = 30 * 60_000;
// The combatant info can come just before the pull.
const PULL_LEAD_MS = 5000;

/**
 * How far before the pull a resource reading still counts. Warcraft Logs graphs a resource only when
 * it changes, and rage decays out of combat without being logged: a reading 20 s old is stale.
 */
export const RESOURCE_LOOKBACK_MS = 5000;

/** A player's resource (Warcraft Logs type, 101 rage) at a moment: the last reading shortly before it, else 0. */
export async function resourceAt(client: Pick<WclClient, 'table'>, report: string, at: number, source: number, type: number) {
  const t = await client.table<{ series?: { data?: [number, number][] }[] }>('resources', report, {
    start: Math.max(0, at - RESOURCE_LOOKBACK_MS),
    end: at,
    sourceid: source,
    abilityid: type,
  });
  const before = (t.series?.[0]?.data ?? []).filter(([ts]) => ts <= at);
  return before.at(-1)?.[1] ?? 0;
}

/** When the sims' debuffs came and went on each of several bosses. */
const debuffsOnEachFilter = (npcs: number[]) =>
  `type in ("applydebuff", "removedebuff") and ability.id in (${[...SIM_DEBUFF_IDS].sort((a, b) => a - b).join(', ')}) and ${debuffsOnFilter(npcs)}`;

/**
 * One request for what would take several: everyone's combatant info, the player's casts, the raid's shaman totems and
 * Windfury Totem's hits, and what the spec reads of the player's own debuffs, debuffs on them and damage taken. Filtered by name, as
 * source.id doesn't work in a filter. The player's damage isn't in here: this view lacks some hits.
 */
function fightEventsFilter(name: string, shamans: WclActor[], reads: { ownDebuffs: boolean; selfDebuffs: boolean; damageTaken: boolean; windfury: boolean; tankDebuffs: TankDebuff[]; fears: number[]; procs?: ProcSpell[] }) {
  const debuffs = `type in (${DEBUFF_EVENT_TYPES.map((t) => `"${t}"`).join(', ')})`;
  const quoted = (n: string) => `"${n.replace(/"/g, '\\"')}"`;
  return [
    'type="combatantinfo"',
    `(source.name=${quoted(name)} and type in ("cast", "begincast"))`,
    // The player's own deaths, and the adds' for the adds the sim fights (adds.ts). Everyone's, as target.disposition is
    // missing for some bosses and adds (Nythus in most logs): with it, neither their debuffs nor deaths came back.
    'type="death"',
    `(target.name=${quoted(name)} and type in ("applydebuff", "applydebuffstack", "removedebuff") and ability.id in (${[...Object.keys(FREE_MANA_DEBUFFS), ...reads.fears].join(', ')}))`,
    `(target.name=${quoted(name)} and type="resourcechange" and ability.id in (${[...WISDOM_IDS, MANA_TIDE, ...MANA_SPRING_IDS].join(', ')}))`,
    ...(shamans.length ? [`(source.name in (${shamans.map((a) => quoted(a.name)).join(', ')}) and type="cast")`] : []),
    ...(reads.ownDebuffs ? [`(source.name=${quoted(name)} and ${debuffs})`] : []),
    ...(reads.selfDebuffs ? [`(target.name=${quoted(name)} and ${debuffs})`] : []),
    ...(reads.damageTaken ? [`(target.name=${quoted(name)} and type="damage")`] : []),
    // Windfury Totem's hits by everyone: they show when it was up (totems.ts).
    ...(reads.windfury ? [`(type="damage" and ability.id in (${WINDFURY_HITS.join(', ')}))`] : []),
    ...debuffCastsFilter(reads.tankDebuffs),
    ...[procEventsFilter(`target.name=${quoted(name)}`, reads.procs)].filter((f) => f !== undefined),
  ].join(' or ');
}

// Blessing of Wisdom's ranks, Greater included, weakest first as the sim values them (rank 5, Greater rank 1, rank 6,
// Greater rank 2: see the greaterBlessingOfWisdom rule in sim/environment.ts), and Mana Tide Totem's mana.
const WISDOM_IDS = [19854, 25894, 25290, 25918];
const MANA_TIDE = 1325257;
const WISDOM_TICK_MS = 5000;
// Mana Tide ticks four times, 3 s apart: ticks further apart than this are another totem.
const MANA_TIDE_GAP_MS = 10_000;
const MANA_TIDE_MS = 12_000;
/** Mana Spring Totem's mana, by rank, and Mana Tide's own Mana Spring: a tick every 2 s to the shaman's group, at full mana too. */
export const MANA_SPRING_IDS = [5677, 10491, 10493, 10494, 24853];
export const MANA_SPRING_TICK_SEC = 2;

/** Ticks of a totem as the time it was up: each stands for the interval before it, with one lost in between allowed. */
export function tickBands(ticks: number[], everySec: number, durationSec: number): [number, number][] {
  const bands: [number, number][] = [];
  for (const t of [...ticks].sort((a, b) => a - b)) {
    const last = bands.at(-1);
    if (last && t - last[1] <= everySec * 2.2) last[1] = t;
    else bands.push([Math.max(0, t - everySec), t]);
  }
  return bands.map(([a, b]): [number, number] => [a, Math.min(durationSec, b)]).filter(([a, b]) => b > a);
}

/**
 * Raid mana that WoW Forever logs only as mana gains on the player, never as a buff: Blessing of Wisdom (a tick
 * every 5 s), Mana Tide Totem (four ticks per totem) and another shaman's Mana Spring Totem. Made into buffs, so the sim's
 * environment finds them.
 */
export function manaTicksAsBuffs(events: WclEvent[], source: number, start: number, end: number): AuraUptime[] {
  const ticks = events.filter((e) => e.type === 'resourcechange' && e.targetID === source && e.timestamp >= start && e.timestamp <= end && e.ability);
  const out: AuraUptime[] = [];
  const wisdom = ticks.filter((e) => WISDOM_IDS.includes(e.ability!.guid));
  if (wisdom.length) {
    // The highest rank seen (several paladins: the one the sim's rule values most).
    const best = wisdom.reduce((a, e) => (WISDOM_IDS.indexOf(e.ability!.guid) > WISDOM_IDS.indexOf(a.ability!.guid) ? e : a));
    out.push({
      id: best.ability!.guid,
      name: best.ability!.name,
      icon: best.ability!.abilityIcon,
      uptimePct: Math.min(100, ((new Set(wisdom.map((e) => Math.round(e.timestamp / WISDOM_TICK_MS))).size * WISDOM_TICK_MS) / (end - start)) * 100),
      uses: 0,
    });
  }
  const tide = ticks.filter((e) => e.ability!.guid === MANA_TIDE).map((e) => e.timestamp).sort((a, b) => a - b);
  if (tide.length) {
    const uses = tide.filter((t, i) => i === 0 || t - tide[i - 1] > MANA_TIDE_GAP_MS).length;
    const first = ticks.find((e) => e.ability!.guid === MANA_TIDE)!;
    out.push({ id: MANA_TIDE, name: 'Mana Tide', icon: first.ability!.abilityIcon, uptimePct: Math.min(100, ((uses * MANA_TIDE_MS) / (end - start)) * 100), uses });
  }
  const spring = ticks.filter((e) => MANA_SPRING_IDS.includes(e.ability!.guid) && e.sourceID !== source);
  if (spring.length) {
    const durationSec = (end - start) / 1000;
    const bands = tickBands(spring.map((e) => (e.timestamp - start) / 1000), MANA_SPRING_TICK_SEC, durationSec);
    out.push({ id: 10494, name: 'Mana Spring', icon: 'spell_nature_manaregentotem', uptimePct: Math.min(100, (100 * coveredLength(bands)) / durationSec), uses: 0, bands, fromShaman: true });
  }
  return out;
}

/**
 * Scrolls on a hunter's pet at the pull. Pets have no combatant info, so a scroll only shows through
 * its events: it was on if the last one before the pull put it there, or the first one after took
 * it off (a dead or dismissed pet). Most fights show neither, so a scroll seen anywhere in the log
 * counts for every fight (assumed: not seen on this one), and a compared player (assumeAll) is taken
 * to use both. One request per report.
 */
async function petScrollsOn(client: WclClient, report: string, fights: WclFightsResponse, source: number, start: number, assumeAll: boolean) {
  const pets = (fights.friendlyPets ?? []).filter((p) => p.petOwner === source).map((p) => p.id);
  const reportEnd = Math.max(...fights.fights.map((f) => f.end_time)) + SCROLL_MS;
  const all = await client.events('buffs', report, 0, reportEnd, { filter: `ability.id in (${PET_SCROLL_IDS.join(', ')})` });
  return PET_SCROLL_IDS.flatMap((id) => {
    const events = all.filter((e) => e.ability?.guid === id && pets.includes(e.targetID!));
    const before = events.filter((e) => e.timestamp <= start).at(-1);
    const after = events.find((e) => e.timestamp > start);
    const seen = (before && before.type !== 'removebuff' && start - before.timestamp <= SCROLL_MS) || (after?.type === 'removebuff' && after.timestamp - start <= SCROLL_MS);
    return assumeAll || events.length ? [{ id, assumed: !seen }] : [];
  });
}

/**
 * How much of the fight a pet spent attacking, 0..100: from its first hit to its last, less any
 * stretch of 8 s or more without a hit (dead, called back, or passive). The run in at the pull counts
 * as not attacking, as it does in WoWSims.
 */
function petUptimePct(damageEvents: WclEvent[], start: number, end: number, pet: number): number | undefined {
  const hits = damageEvents
    .filter((e) => e.type === 'damage' && e.sourceID === pet)
    .map((e) => e.timestamp);
  if (hits.length < 3) return undefined;
  let active = 0;
  for (let i = 1; i < hits.length; i++) {
    const gap = hits[i] - hits[i - 1];
    if (gap < 8000) active += gap;
  }
  // Up to the next hit after the last one, about a swing.
  active += Math.min(2000, end - hits[hits.length - 1]);
  return Math.min(100, (active / (end - start)) * 100);
}

/**
 * Folds each run of a ticked channel's casts (spec.tickedChannels: one cast event per tick, none for the channel) into
 * a begincast a tick before the first and a cast at the last, in place. A run ends at a gap of more than 1.2 s (a
 * tick is at most 1 s) or at the channel's tick count.
 */
export function foldTickedChannels(events: WclEvent[], maxTicks: Record<string, number>) {
  const out: WclEvent[] = [];
  let run: WclEvent[] = [];
  const flush = () => {
    if (!run.length) return;
    const first = run[0];
    const last = run[run.length - 1];
    const tick = run.length > 1 ? (last.timestamp - first.timestamp) / (run.length - 1) : 1000;
    out.push({ ...first, type: 'begincast', timestamp: first.timestamp - tick }, last);
    run = [];
  };
  for (const e of events) {
    const max = e.type === 'cast' && e.ability ? maxTicks[e.ability.name] : undefined;
    if (!max) {
      out.push(e);
      continue;
    }
    const prev = run.at(-1);
    if (prev && (prev.ability!.guid !== e.ability!.guid || e.timestamp - prev.timestamp > 1200 || run.length >= max)) flush();
    run.push(e);
  }
  flush();
  out.sort((a, b) => a.timestamp - b.timestamp);
  events.splice(0, events.length, ...out);
}

type ResistsOf = (e: WclTableEntry & { hitdetails?: WclHitDetail[] }) => AbilityOutcome['resists'];
type OnBoss = (o: AbilityOutcome, actor: number | undefined, guid: number) => AbilityOutcome;

/** The gear in a player's combatant info, and their average item level the way the armory works it out. */
export function gearOf(combatant: Pick<WclCombatantInfo, 'gear'> | undefined): { gear: GearItem[]; avgItemLevel: number } {
  const gear: GearItem[] = [];
  for (const [index, slot] of Object.entries(WCL_SLOTS)) {
    const g = combatant?.gear[Number(index)];
    if (!g || !g.id) continue;
    const info = itemInfo(g.id);
    gear.push({
      slot,
      id: g.id,
      name: info?.n ?? `Item ${g.id}`,
      icon: info?.i ?? g.icon?.replace(/\.jpg$/, '') ?? 'inv_misc_questionmark',
      quality: info?.q ?? g.quality ?? 0,
      itemLevel: g.itemLevel ?? 0,
      ...(enchantable(slot, g.id) ? { canEnchant: true } : {}),
      ...(info?.h === 4 ? { twoHand: true as const } : {}),
      enchantId: g.permanentEnchant || undefined,
      enchantName: g.permanentEnchant ? (enchantLabel(g.permanentEnchant, slot) ?? `Enchant ${g.permanentEnchant}`) : undefined,
      tempEnchantId: g.temporaryEnchant || undefined,
      tempEnchantName: g.temporaryEnchant ? (tempEnchantName(g.temporaryEnchant) ?? `Enchant ${g.temporaryEnchant}`) : undefined,
      // WoW Forever has no gems; a log that shows some lists them by id.
      gems: (g.gems ?? []).map((gem) => ({ id: gem.id, name: `Gem ${gem.id}`, icon: 'inv_misc_gem_01' })),
    });
  }
  // All equipped slots except shirt and tabard (no item level).
  const ilvlSlots = gear.filter((g) => g.itemLevel > 0);
  return { gear, avgItemLevel: ilvlSlots.length ? ilvlSlots.reduce((s, g) => s + g.itemLevel, 0) / ilvlSlots.length : 0 };
}

/**
 * Casts per ability (ranks grouped by name), counted from the cast events. Some abilities (Execute on fresh) are
 * missing from the cast events but show up as damage: those the spec cares about are counted from the damage table.
 * Not totems: their damage is the totem's own attacks (Windfury Totem's extra swings, Searing Totem's bolts).
 */
export function castCounts(
  castEvents: WclEvent[],
  damageEntries: WclDamageEntry[],
  spec: Pick<SpecConfig, 'trackedCasts' | 'gcdAbilities'>,
  source: number,
  minutes: number,
): { casts: AbilityCasts[]; castsByName: Map<string, AbilityCasts> } {
  const castsByName = new Map<string, AbilityCasts>();
  const byRank = new Map<number, number>();
  for (const e of castEvents) {
    if (e.type !== 'cast' || e.sourceID !== source || !e.ability) continue;
    byRank.set(e.ability.guid, (byRank.get(e.ability.guid) ?? 0) + 1);
    const existing = castsByName.get(e.ability.name);
    if (existing) existing.casts++;
    else castsByName.set(e.ability.name, { id: e.ability.guid, name: e.ability.name, icon: e.ability.abilityIcon, casts: 1, perMinute: 0 });
  }
  for (const e of castEvents) {
    const cast = e.type === 'cast' && e.sourceID === source && e.ability ? castsByName.get(e.ability.name) : undefined;
    if (cast && byRank.get(e.ability!.guid)! > byRank.get(cast.mainRank ?? cast.id)!) cast.mainRank = e.ability!.guid;
  }
  const watched = new Set([...spec.trackedCasts.map((t) => t.name), ...spec.gcdAbilities]);
  for (const e of damageEntries) {
    if (!watched.has(e.name) || castsByName.has(e.name) || / Totem$/.test(e.name)) continue;
    const count = e.uses ?? (e.hitCount ?? 0) + (e.missCount ?? 0);
    if (count) castsByName.set(e.name, { id: e.guid, name: e.name, icon: e.abilityIcon, casts: count, perMinute: 0 });
  }
  const casts = [...castsByName.values()].map((c) => ({ ...c, perMinute: minutes ? c.casts / minutes : 0 })).sort((a, b) => b.casts - a.casts);
  return { casts, castsByName };
}

/** What the damage table calls a target that is a player. */
const PLAYER_CLASSES = new Set(['Druid', 'Hunter', 'Mage', 'Paladin', 'Priest', 'Rogue', 'Shaman', 'Warlock', 'Warrior']);

/**
 * How much of the fight the player was acting, and the gaps when they weren't. Cast-time spells are busy from
 * begincast to cast; instants on the GCD take one GCD. Execute is missing from cast events on fresh, so its damage
 * events (`executeHits`) stand in for casts. Auto attacks with a cast time count for nothing. Times in seconds from the pull. The time the player was dead (`death`) is
 * neither busy nor idle, and the share is of the time they were alive.
 */
export function activeTime(
  castEvents: WclEvent[],
  executeHits: WclEvent[],
  spec: Pick<SpecConfig, 'gcdAbilities' | 'gcdSec' | 'channels' | 'gapThresholdSec' | 'autoAttacks'>,
  source: number,
  start: number,
  durationSec: number,
  death?: OwnDeath,
): { activePct: number; gaps: { start: number; duration: number }[]; idleSec: number } {
  const gcdSet = new Set(spec.gcdAbilities);
  const own = castEvents.filter((e) => e.sourceID === source && e.ability && !spec.autoAttacks?.includes(e.ability.name));
  const busy: [number, number][] = [];
  const pending = new Map<number, number>();
  // Channels (Mind Flay, Arcane Missiles) have one cast event at the start: busy until the channel's
  // full length or the player's next action, whichever comes first.
  const actionTimes = own.filter((e) => e.type === 'cast' || e.type === 'begincast').map((e) => (e.timestamp - start) / 1000);
  let castExecute = false;
  for (const e of own) {
    if (!e.ability) continue;
    const t = (e.timestamp - start) / 1000;
    if (e.type === 'cast' && e.ability.name === 'Execute') castExecute = true;
    const channelSec = e.type === 'cast' ? spec.channels?.[e.ability.name] : undefined;
    if (channelSec) {
      const next = actionTimes.find((x) => x > t + 0.05) ?? Infinity;
      busy.push([t, Math.max(t + spec.gcdSec * 0.66, Math.min(t + channelSec, next))]);
      continue;
    }
    if (e.type === 'begincast') {
      pending.set(e.ability.guid, t);
    } else if (e.type === 'cast') {
      const began = pending.get(e.ability.guid);
      pending.delete(e.ability.guid);
      if (began !== undefined && t - began < 15) busy.push([began, Math.max(t, began + spec.gcdSec * 0.66)]);
      else if (gcdSet.has(e.ability.name)) busy.push([t, t + spec.gcdSec]);
    }
  }
  if (!castExecute) {
    for (const e of executeHits) if (e.type === 'damage') busy.push([(e.timestamp - start) / 1000, (e.timestamp - start) / 1000 + spec.gcdSec]);
  }
  busy.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [a, b] of busy) {
    const last = merged.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], Math.min(b, durationSec));
    else merged.push([Math.max(0, a), Math.min(b, durationSec)]);
  }
  const dead = deadTimes(death, durationSec);
  const whileDead = ([a, b]: [number, number]) => dead.reduce((s, [from, to]) => s + Math.max(0, Math.min(b, to) - Math.max(a, from)), 0);
  const busySec = merged.reduce((s, [a, b]) => s + Math.max(0, b - a) - whileDead([a, b]), 0);
  const alive = durationSec - (death ? deadSec(death, durationSec) : 0);
  const gaps: { start: number; duration: number }[] = [];
  let prevEnd = 0;
  const taken = [...merged, ...dead].sort((a, b) => a[0] - b[0]);
  for (const [a, b] of [...taken, [durationSec, durationSec] as [number, number]]) {
    // A short gap at the very start is just the pull (pre-cast landing, running in), not idle time.
    const pullGap = prevEnd === 0 && a < 2.5;
    if (a - prevEnd >= spec.gapThresholdSec && !pullGap) gaps.push({ start: Math.round(prevEnd * 10) / 10, duration: Math.round((a - prevEnd) * 10) / 10 });
    prevEnd = Math.max(prevEnd, b);
  }
  gaps.sort((x, y) => y.duration - x.duration);
  return { activePct: alive > 0 ? Math.min(100, (busySec / alive) * 100) : 0, gaps, idleSec: Math.max(0, alive - busySec) };
}

/**
 * Each ability's hits and misses for the luck analysis, from the damage table: the player's own, then pets' and
 * guardians' (`petOutcomes`, from petsOf). `onBoss` narrows an outcome to the hits on the boss.
 */
export function outcomesOf(
  damageEntries: WclDamageEntry[],
  petOutcomes: AbilityOutcome[],
  spec: Pick<SpecConfig, 'outcomeAliases' | 'caster'>,
  source: number,
  onBoss: OnBoss,
  resistsOf: ResistsOf,
): AbilityOutcome[] {
  const own = (name: string, e: WclDamageEntry) => ({ ...outcomeOf(name, e), ...(spec.caster ? { resists: resistsOf(e) } : {}) });
  return [
    // A pet's own entry sums its abilities; those are in petOutcomes one by one.
    ...damageEntries
      .filter((e) => !(e as { composite?: boolean }).composite)
      .flatMap((e) => {
        const name = e.guid === 1 ? 'Melee' : (spec.outcomeAliases?.[e.name] ?? e.name);
        // An ability the player shares with pets or guardians (a Battle Chicken's Melee) is one entry split
        // by actor: the player's part is theirs, the rest are pet hits ("Pet: Melee", as the sim merges them).
        const parts = (e as { subentries?: (WclDamageEntry & { actor?: number })[] }).subentries;
        if (!parts?.length) return [onBoss(own(name, e), source, e.guid)];
        return parts.map((p) => onBoss(p.actor === source ? own(name, p) : { ...outcomeOf(`Pet: ${name}`, p), pet: true }, p.actor, p.guid ?? e.guid));
      }),
    ...petOutcomes,
    // DoT-only abilities (Curse of Doom, Curse of Agony) have no hits, only ticks: keep their damage.
  ].filter((o) => o.landed + o.avoided > 0 || o.total > 0);
}

/** The player's race from a racial they used (Berserking, Will of the Forsaken) or one that did damage. */
export function racialFromLog(casts: { name: string }[], damageEntries: { name: string }[]): string | undefined {
  const cast = casts.find((c) => RACIALS[c.name]);
  if (cast) return RACIALS[cast.name];
  const damage = damageEntries.find((e) => DAMAGE_RACIALS[e.name]);
  return damage && DAMAGE_RACIALS[damage.name];
}

/** The damage-done table with the sim's spell names, on a copy (the client's answers are never changed). */
function namedDamage<T extends { entries: WclDamageEntry[] }>(table: T): T {
  return { ...table, entries: table.entries.map((e) => ({ ...e, name: spellName(e.guid, e.name) })) };
}

/** The player's casts and cast starts in the fight, with the sim's spell names. */
function castEventsOf(logEvents: WclEvent[], source: number, start: number): WclEvent[] {
  return logEvents
    .filter((e) => e.sourceID === source && (e.type === 'cast' || e.type === 'begincast') && e.timestamp >= start && e.ability?.guid !== 1)
    .map((e) => (e.ability ? { ...e, ability: { ...e.ability, name: spellName(e.ability.guid, e.ability.name) } } : e));
}

export function findFight(fights: WclFightsResponse, fightId: number): WclFight {
  const fight = fights.fights.find((f) => f.id === fightId);
  if (!fight) throw new BadRequest(`Fight ${fightId} not found in report`);
  return fight;
}

export async function collectPlayerFight(
  client: WclClient,
  spec: SpecConfig,
  report: string,
  fightId: number,
  source: number,
  extra: { rank?: number; server?: string; region?: string; assumePetScrolls?: boolean } = {},
): Promise<PlayerFightRaw> {
  const raw = await collectFight(client, spec, report, fightId, source, extra);
  if (!spec.fightExtras) return raw;
  const more = await spec.fightExtras({ client, report, fights: await client.fights(report), fightId, actorName: raw.fight.name, fight: raw.fight });
  return { ...raw, fight: { ...raw.fight, ...more } };
}

async function collectFight(
  client: WclClient,
  spec: SpecConfig,
  report: string,
  fightId: number,
  source: number,
  extra: { rank?: number; server?: string; region?: string; assumePetScrolls?: boolean },
): Promise<PlayerFightRaw> {
  const fights = await client.fights(report);
  const fight = findFight(fights, fightId);
  const actor = fights.friendlies.find((a) => a.id === source);
  if (!actor) throw new BadRequest(`Player ${source} not found in report ${report}`);

  const start = fight.start_time;
  const end = fight.end_time;
  const durationMs = end - start;
  const durationSec = durationMs / 1000;
  const minutes = durationSec / 60;

  // The raid's shamans, for the totems they cast.
  const shamans = fights.friendlies.filter((a) => a.id !== source && a.icon.startsWith('Shaman') && a.fights.some((f) => f.id === fightId));
  // The bosses, and whether adds were there too: a debuff on an add isn't on the boss.
  const inFight = (fights.enemies ?? []).filter((a) => a.fights?.some((f) => f.id === fightId));
  const bossNpcs = inFight.filter((a) => isBossEnemy(a, fight.boss)).flatMap((a) => (a.guid ? [a.guid] : []));
  const withAdds = bossNpcs.length > 0 && inFight.some((a) => !isBossEnemy(a, fight.boss));
  const reads = { ownDebuffs: !!(spec.debuffUptimes || spec.sim.selfProvided), selfDebuffs: !!spec.selfDebuffs, damageTaken: !!spec.rageFromDamageTaken, windfury: !spec.caster && shamans.length > 0, tankDebuffs: spec.tankDebuffs ?? [], fears: BOSS_FEARS[fight.boss] ?? [], procs: spec.procSpells };
  const logEventsPromise = client.events('summary', report, Math.max(0, start - PULL_LEAD_MS), end, { filter: fightEventsFilter(actor.name, shamans, reads) });
  const damagePromise = client.table('damage-done', report, { start, end, sourceid: source });
  // No racial in the log: the official armory, in the report's region (a ranked player's own region). Its page takes
  // seconds, so it starts as soon as the casts and damage are in (the racial is read from those), alongside the
  // slower requests below, not after them.
  const armoryPromise = Promise.all([logEventsPromise, damagePromise]).then(async ([events, damageTable]) => {
    const entries = namedDamage(damageTable).entries;
    if (racialFromLog(castCounts(castEventsOf(events, source, start), entries, spec, source, minutes).casts, entries)) return undefined;
    return armoryRace(actor.name, extra.region ?? (await wclV2().reportRegion(report)), spec.className);
  });
  // Awaited below; until then a failure (or one after another request already failed) mustn't count as unhandled.
  armoryPromise.catch(() => {});
  const [logEvents, damageFetched, buffsFetched, bossDebuffsFetched, damageEvents, resourceAtPull, longEvents, enemyBuffs, debuffsOnEach] = await Promise.all([
    logEventsPromise,
    damagePromise,
    client.buffs(report, start, end, source),
    withAdds ? client.debuffsOn(report, start, end, bossNpcs) : client.bossDebuffs(report, start, end),
    // The player's and their pets' hits: resists, Improved Shadow Bolt, execute range, pet uptime
    // and damage on the boss are all read from these.
    client.events('damage-done', report, start, end, { sourceid: source }),
    spec.resourceAtPull ? resourceAt(client, report, start, source, spec.resourceAtPull) : Promise.resolve(undefined),
    // Long class buffs over the whole log: see longBuffs.ts.
    longBuffEvents(client, report, fights, actor.name, fight.boss),
    // The boss's own buffs, on the bosses where they change the damage it takes.
    BOSS_PHASES[fight.boss] ? client.table<WclTableAuras>('buffs', report, { start, end, hostility: 1 }) : Promise.resolve(undefined),
    // With several bosses, which of them the raid's debuffs were on: the table has them together.
    new Set(bossNpcs).size > 1 ? client.events('debuffs', report, start, end, { hostility: 1, filter: debuffsOnEachFilter(bossNpcs) }) : Promise.resolve(undefined),
  ]);
  const feared = lostControl(fight.boss, logEvents, source, start, end);
  const freeMana = freeManaOf(logEvents as Parameters<typeof freeManaOf>[0], source, start, end);
  const infos = (logEvents.filter((e) => isPullInfo(e, start)) as unknown as (WclCombatantInfo & { sourceID: number })[]).map(
    normalizeCombatantInfo,
  );
  // Use the sim's spell names everywhere, so logs in any language compare by the same names. On copies: the client's
  // answers can be shared with other requests (requests in flight, the browser's memory cache), so they're never changed.
  const damage = namedDamage(damageFetched);
  const named = <T extends WclTableAuras | undefined>(t: T): T => (t ? { ...t, auras: t.auras.map((a) => ({ ...a, name: spellName(a.guid, a.name) })) } : t);
  const buffsTable = named(buffsFetched);
  const bossDebuffsTable = named(bossDebuffsFetched);
  const debuffEvents = logEvents.filter((e) => DEBUFF_EVENT_TYPES.includes(e.type));
  const ownDebuffsTable = reads.ownDebuffs ? named(auraTable(debuffEvents.filter((e) => e.sourceID === source && e.targetID !== source && !e.targetIsFriendly), start, end)) : undefined;
  const selfDebuffsTable = reads.selfDebuffs ? named(auraTable(debuffEvents.filter((e) => e.targetID === source), start, end)) : undefined;
  // The combined request also has melee swings, which the casts view leaves out.
  const castEvents = castEventsOf(logEvents, source, start);
  // When the player died, if they did, and when they acted again if a resurrection brought them back.
  const death = ownDeathOf(
    logEvents.filter((e) => e.type === 'death' && !e.feign && e.targetID === source).map((e) => e.timestamp),
    castEvents.map((e) => e.timestamp),
    start,
    end,
    { spiritOfRedemption: spec.className === 'Priest' },
  );
  // Casts per minute, cast efficiency and active time go by the time the player was alive.
  const alive = durationSec - (death ? deadSec(death, durationSec) : 0);
  const executeHits = spec.executeSpellId ? damageEvents.filter((e) => e.ability?.guid === spec.executeSpellId) : [];
  const combatant = infos.find((i) => i.sourceID === source);
  // Casters: partial resists and which hits had Improved Shadow Bolt are only in the events.
  const resistedBySpell = new Map<number, number>();
  for (const e of damageEvents) {
    if (e.sourceID !== source || !e.ability || e.tick || typeof e.amount !== 'number') continue;
    resistedBySpell.set(e.ability.guid, (resistedBySpell.get(e.ability.guid) ?? 0) + resistLoss(e));
  }
  // Direct damage per spell (the table's hit details exclude DoT ticks), plus what was resisted.
  const resistsOf = (e: WclTableEntry & { hitdetails?: WclHitDetail[] }) => {
    const direct = (e.hitdetails ?? []).reduce((s, h) => s + h.total, 0);
    const resisted = resistedBySpell.get(e.guid) ?? 0;
    return direct ? { resisted, potential: direct + resisted } : undefined;
  };
  // Temporary summons (Infernal, Doomguard) don't count: a warlock can sacrifice their pet and
  // still drop an Infernal.
  // Pet names are localized (a Korean log's Infernal is "지옥불정령"), so go by the summon icon.
  const TEMP_PET_ICON = /summon(infernal|doomguard)/i;
  const ownPets = (fights.friendlyPets ?? []).filter((p) => p.petOwner === source && !TEMP_PET_ICON.test(p.icon) && p.fights.some((f) => f.id === fightId));
  const hasPet = ownPets.length > 0;
  // Self-debuffs that act as buffs join the buffs (same fight window, so the same total time).
  for (const a of selfDebuffsTable?.auras ?? []) if (spec.selfDebuffs?.includes(a.name) && !buffsTable.auras.some((b) => b.name === a.name)) buffsTable.auras.push(a);
  // Only the real cast of abilities that log more (Stormstrike's two weapon hits, Seal of Command's procs).
  if (spec.castIds) {
    const real = castEvents.filter((e) => !e.ability || (spec.castIds![e.ability.name]?.includes(e.ability.guid) ?? true));
    castEvents.splice(0, castEvents.length, ...real);
  }
  if (spec.tickedChannels) foldTickedChannels(castEvents, spec.tickedChannels);

  const totalDamage = damage.entries.reduce((sum, e) => sum + e.total, 0);
  const bossActors = (fights.enemies ?? []).filter((a) => isBossEnemy(a, fight.boss));
  const bosses = new Set(bossActors.map((a) => a.id));
  // Bosses that take turns (Gharalis and Kathris): the one with the phases is the sim's boss, the other its target while that one is immune.
  const phased = bossActors.filter((a) => a.guid !== undefined && a.guid === BOSS_PHASES[fight.boss]?.npc);
  const inTurn = phased.length > 0;
  const mainBosses = inTurn ? new Set(phased.map((a) => a.id)) : bosses;
  // By NPC ID, so fights in different reports (other actor IDs) and languages (localized names) line up.
  const bossHp = bossHpTimeline(damageEvents, new Map(bossActors.map((a) => [a.id, a.guid ? `npc:${a.guid}` : a.name])), start);
  const bossWindows = damageWindows(fight.boss, enemyBuffs?.auras ?? [], damageEvents, mainBosses, start, end);
  // The first Execute on a boss marks when it dropped below 20% health, for good on most bosses.
  const firstExecute = executeHits.find((e) => e.type === 'damage' && bosses.has(e.targetID!))?.timestamp;
  const addHp = bossHpTimeline(damageEvents, new Map((fights.enemies ?? []).filter((a) => !mainBosses.has(a.id)).map((a) => [a.id, a.name])), start);
  const mainHp = inTurn ? bossHp.filter((p) => phased.some((a) => p.boss === `npc:${a.guid}`)) : bossHp;
  const executable = spec.executeSpellId ? (executeShare(mainHp, addHp, bossWindows, durationSec) ?? (firstExecute && (end - firstExecute) / durationMs)) : undefined;
  const executeProportion = executable ? Math.min(0.5, Math.max(0.05, executable)) : undefined;
  // Damage events by who did them and the ability, for each ability's outcome on the boss.
  const abilityKey = (actor: number | undefined, guid: number) => `${actor}:${guid === 1 || guid < 0 ? 1 : guid}`;
  const eventsBy = new Map<string, WclEvent[]>();
  for (const e of damageEvents) {
    if (e.type !== 'damage' || !e.ability) continue;
    const key = abilityKey(e.sourceID, e.ability.guid);
    (eventsBy.get(key) ?? eventsBy.set(key, []).get(key)!).push(e);
  }
  // Casts on the boss per spell: a DoT's applications, for its misses in the luck.
  const castsOnBoss = new Map<number, number>();
  for (const e of castEvents) if (e.type === 'cast' && e.ability && bosses.has(e.targetID!)) castsOnBoss.set(e.ability.guid, (castsOnBoss.get(e.ability.guid) ?? 0) + 1);
  const onBoss = (o: AbilityOutcome, actor: number | undefined, guid: number) => {
    if (actor === undefined) return o;
    const out = outcomeOn(o, eventsBy.get(abilityKey(actor, guid)) ?? [], bosses);
    const applications = actor === source && out.tickRolls && !out.landed ? castsOnBoss.get(guid) : undefined;
    return applications ? { ...out, applications } : out;
  };
  const pets = petsOf(damage.entries, totalDamage, spec.className, spec.sim.unmodeledDamage, onBoss);
  const mainPet = pets.pets.find((p) => p.kind === 'pet');
  if (spec.petUptime && mainPet?.actor !== undefined) mainPet.uptimePct = petUptimePct(damageEvents, start, end, mainPet.actor);
  const unmodeled = damage.entries.filter((e) => spec.sim.unmodeledDamage?.includes(spellName(e.guid, e.name))).reduce((sum, e) => sum + e.total, 0);
  const oldChili = oldChiliDamage(damageEvents, source);
  // The Sayaad charm raid members: what the player did to them is in the table (and the ranking), but not in the events.
  const onRaid = damage.entries.reduce((sum, e) => sum + (e.targets ?? []).filter((t) => PLAYER_CLASSES.has(t.type)).reduce((s, t) => s + t.total, 0), 0);
  const bossDamage = damageEvents.filter((e) => e.type === 'damage' && bosses.has(e.targetID!)).reduce((sum, e) => sum + Number(e.amount ?? 0) + Number(e.absorbed ?? 0), 0);
  const unmodeledNames = spec.sim.unmodeledDamage ?? [];
  const names = { source, aliases: spec.outcomeAliases, totems: pets.totems };
  const adds = addsOf({
    damageEvents,
    unmodeled: { names: unmodeledNames, actors: pets.pets.filter((p) => unmodeledNames.includes(p.summon ?? '')).map((p) => p.actor) },
    deaths: logEvents.filter((e) => e.type === 'death' && e.targetIsFriendly === false),
    bosses,
    enemies: fights.enemies ?? [],
    source,
    start,
    end,
    totalDamage,
    aliases: names.aliases,
    totems: names.totems,
  });
  const turns = inTurn
    ? phaseTurns({ damageEvents, main: mainBosses, others: new Set([...bosses].filter((id) => !mainBosses.has(id))), windows: bossWindows, start, end })
    : bossTurns({ damageEvents, bosses, start, end });
  const perBoss = debuffsOnEach && debuffsPerBoss(debuffsOnEach, start, end);
  const otherBosses = secondBosses({ damageEvents, bosses, start, end, turns, perBoss }).map((b): SimAdd => (inTurn ? { ...b, inTurn: true } : b));
  const npcOf = new Map(bossActors.map((a) => [a.id, a.guid]));
  const armorOnBosses = perBoss && mainBossArmor(turns, (actor) => npcArmor(fight.boss, npcOf.get(actor)));
  // Rage from the hits they took, and for a warrior's sims the Enrages those started.
  const hitsTaken = reads.damageTaken ? hitsOn(logEvents, source, start, end).map((e) => ({ ...e, ability: { ...e.ability!, name: spellName(e.ability!.guid, e.ability!.name) } })) : [];
  const taken = reads.damageTaken ? rageFromHits(hitsTaken) : undefined;
  const hits = spec.className === 'Warrior' ? loggedHits(hitsTaken, buffsTable.auras.find((a) => a.name === 'Enrage')?.bands ?? [], { source, start }) : [];

  const { gear, avgItemLevel } = gearOf(combatant);

  const toUptime = (a: WclAura, total: number): AuraUptime => ({
    id: a.guid,
    name: fixedSpellName(a.guid, a.name),
    icon: a.abilityIcon,
    uptimePct: total ? Math.min(100, (a.totalUptime / total) * 100) : 0,
    uses: a.totalUses,
    starts: a.bands?.map((b) => Math.max(0, (b.startTime - start) / 1000)),
  });
  // Windfury Totem: nobody has a buff for it, so when it was up is read from its hits, the raid's and their own.
  const at = (e: WclEvent) => (e.timestamp - start) / 1000;
  const raidWindfury = logEvents.filter((e) => e.type === 'damage' && WINDFURY_HITS.includes(e.ability?.guid ?? 0) && e.timestamp >= start);
  const own = damageEvents.filter((e) => e.type === 'damage' && e.sourceID === source && !e.tick);
  const ownWindfury = own.filter((e) => WINDFURY_HITS.includes(e.ability?.guid ?? 0));
  const attacks = own.filter((e) => e.ability?.type === 1 && !WINDFURY_HITS.includes(e.ability.guid) && Number(e.amount ?? 0) > 0);
  const takesWindfury = reads.windfury && !actor.icon.startsWith('Shaman');
  const windfury = takesWindfury ? windfuryUptime(windfuryBands(raidWindfury.map(at), ownWindfury.map(at), attacks.map(at), durationSec), ownWindfury.length, durationSec) : undefined;
  const raidHadWindfury = raidWindfury.filter((e) => e.sourceID !== source || takesWindfury).map(at);
  const longBuffs = longBuffUptimes(longEvents, source, start, end).map((a) => ({ ...a, name: spellName(a.id, a.name) }));
  // Class buffs from a mage, priest, druid or paladin in the kill count as up all fight: the log loses them.
  // With their spec on this kill: the fight list has only "Druid" for one who changed spec during the raid, which says nothing about Leader of the Pack.
  const raidIcons = fights.friendlies.filter((a) => a.fights.some((f) => f.id === fightId)).map((a) => iconByTalents(a.icon, infos.find((i) => i.sourceID === a.id)));
  const assumed = assumedClassBuffs(raidIcons, actor.icon, !spec.caster).map((a) => ({ ...a, name: spellName(a.id, a.name) }));
  // Battle Shout, Leader of the Pack, Moonkin Aura and a hunter's Trueshot Aura log only their changes: without any of
  // their events the player had them all fight, when someone in the kill brings them (eventBuffs.ts).
  const eventBuffs = assumedEventBuffs(raidIcons, actor.icon, buffsTable.auras.map((a) => a.guid)).map((a) => ({ ...a, name: spellName(a.id, a.name) }));
  const tableBuffs = [...withAssumedBuffs(withLongBuffs(buffsTable.auras.map((a) => toUptime(a, buffsTable.totalTime)), longBuffs), assumed), ...eventBuffs];
  // Ticks of a blessing or totem the buff table already has (older logs, other servers) aren't added twice.
  const fromTicks = manaTicksAsBuffs(logEvents, source, start, end).filter((t) => !tableBuffs.some((b) => b.name === t.name || (t.id === MANA_TIDE ? b.name.startsWith('Mana Tide') : WISDOM_IDS.includes(b.id))));
  // WoW Forever's combatant info doesn't list the new flasks: flasks.ts finds them elsewhere in the log, for the whole
  // fight, from the player's other pulls (one more request, only without a flask in sight). One it can't name (id 0)
  // is only listed with the consumes; the sim can't have it.
  const logFlask = [...tableBuffs.map((b) => b.id), ...(combatant?.auras ?? []).map((a) => a.ability)].some((id) => FLASK_BUFF_IDS.includes(id))
    ? undefined
    : await pullsOf(client, report, fights, source, actor.name, fight.boss).then((own) => flasksAtPulls(own.pulls, longEvents, source, `${spec.className}-${spec.specName}`)[own.fightIds.indexOf(fight.id)]);
  const flaskBuff: AuraUptime[] = logFlask?.id ? [{ id: logFlask.id, name: logFlask.name, icon: logFlask.icon, uptimePct: 100, uses: 0, bands: [[0, (end - start) / 1000]] }] : [];
  // The potion against the boss's type, drunk before the pull.
  const slayer = slayerPotion(bossInfo(fight.boss).mobType);
  const slayerBuff = slayer && !tableBuffs.some((b) => b.id === slayer.buff) ? slayerFromLog(longEvents, slayer.buff, source, start, end) : undefined;
  const buffs = [...tableBuffs, ...(slayerBuff ? [slayerBuff] : []), ...flaskBuff, ...fromTicks, ...(windfury ? [windfury] : []), ...raidTotems(fights, fight, source, logEvents, windfury?.bands ?? windfuryBands(raidHadWindfury, raidHadWindfury, [], durationSec), { physical: !spec.caster })]
    .sort((a, b) => b.uptimePct - a.uptimePct);
  // Boss debuffs keep when they were up, for the sim's debuff windows: of the time the player was on the boss.
  const bossIds = new Set(bossActors.map((a) => a.id));
  const bossTime = onBossBands(damageEvents.filter((e) => e.type === 'damage' && e.targetID !== undefined && mainBosses.has(e.targetID)).map((e) => (e.timestamp - start) / 1000), durationSec);
  // With several bosses only what was on the one the player was on.
  const onMain = perBoss && turns.length ? mainBossDebuffs(turns, perBoss, start, end) : undefined;
  const debuffTimes = bossDebuffsTable.auras.map((aura): AuraUptime => {
    const mine = onMain?.get(aura.guid)?.map(([startTime, endTime]) => ({ startTime, endTime }));
    const a = mine ? { ...aura, bands: mine } : aura;
    const uptime = toUptime(a, bossDebuffsTable.totalTime);
    return a.bands ? { ...uptime, bands: a.bands.map((b): [number, number] => [Math.max(0, (b.startTime - start) / 1000), Math.max(0, (b.endTime - start) / 1000)]) } : uptime;
  });
  const bossDebuffs = debuffTimes
    .map((uptime): AuraUptime => {
      if (!uptime.bands) return uptime;
      const bands = onBossTime(uptime.bands, bossTime, durationSec);
      return { ...uptime, uptimePct: durationSec ? Math.min(100, (100 * coveredLength(bands)) / durationSec) : 0, bands };
    })
    .sort((a, b) => b.uptimePct - a.uptimePct);

  // The player's own comes with their trinket in the sim.
  const dragonlings = bossDebuffs.some((d) => d.id === DRAGONLING_BUFFET && d.uptimePct > 0)
    ? (fights.friendlyPets ?? []).filter((p) => p.guid === DRAGONLING_NPC && p.petOwner !== source && p.fights.some((f) => f.id === fightId)).length
    : 0;

  const { casts, castsByName } = castCounts(castEvents, damage.entries, spec, source, alive / 60);

  const procRolls = chanceRolls({ procs: spec.chanceProcs, damageEvents, source, landed: (e) => LANDED_HIT.has(hitTypeOf(e)) });
  const procs = procUses({ procs: spec.procSpells, auras: buffsTable.auras, events: logEvents, damageEvents, casts, source, start, end });

  const castList = castEvents
    .filter((e) => e.type === 'cast' && e.sourceID === source && e.ability)
    .map((e) => ({ t: (e.timestamp - start) / 1000, id: e.ability!.guid, name: e.ability!.name, icon: e.ability!.abilityIcon }));

  const { activePct, gaps, idleSec } = activeTime(castEvents, executeHits, spec, source, start, durationSec, death);

  const cooldowns: CooldownUse[] = spec.cooldowns
    .map((name) => {
      const uses = castList.filter((c) => c.name === name);
      return { name: castLabel(spec, name), icon: uses[0]?.icon, times: uses.map((u) => Math.round(u.t * 10) / 10) };
    })
    .filter((c) => c.times.length > 0);

  const mh = combatant?.gear[15];
  const oh = combatant?.gear[16];
  const consumes = detectConsumes({
    buffs: buffs.map((b) => ({ id: b.id, name: b.name, icon: b.icon })),
    casts: casts.map((c) => ({ id: c.id, name: c.name, icon: c.icon })),
    petScrolls: spec.className === 'Hunter' && hasPet ? await petScrollsOn(client, report, fights, source, start, !!extra.assumePetScrolls) : [],
    mhTempEnchant: mh?.temporaryEnchant,
    ohTempEnchant: oh?.temporaryEnchant,
    damage: damage.entries.map((e) => e.name),
  });
  const early = slayer && drunkBefore(buffs.find((b) => b.id === slayer.buff), longEvents, source, start, durationSec);
  if (early) for (const c of consumes.list) if (c.simId === slayer.id) c.prepull = early;
  if (logFlask && !logFlask.id) consumes.list.push({ category: 'Flask', name: logFlask.name, icon: logFlask.icon, simulated: false });
  // A guessed flask keeps "(guessed)" in its name (see likelyNaturalFlask).
  if (logFlask?.how === 'guess') for (const c of consumes.list) if (c.category === 'Flask' && c.simId) c.name = logFlask.name;

  const racial = racialFromLog(casts, damage.entries);
  const isHorde = combatant?.faction === 0;
  const armory = racial ? undefined : await armoryPromise;
  const raceProto = racial ?? armory ?? (isHorde ? spec.sim.defaultRace.horde : spec.sim.defaultRace.alliance);

  const logTalents = combatant?.talents ?? [];
  const talentSplit: [number, number, number] = [logTalents[0]?.id ?? 0, logTalents[1]?.id ?? 0, logTalents[2]?.id ?? 0];
  // Forever logs carry the full talent tree (talentTree, read into talentsString in wcl/forever.ts); a preset
  // with the same split only when it's missing.
  const fullTalents = combatant?.talentsString;
  const talents = fullTalents ?? closestTalentPreset(spec, talentSplit);

  // The boss's level (a dungeon boss pull's is 62): the hit cap and the boss's dodge follow it.
  const levelDiff = bossInfo(fight.boss).level - 60;
  const hit = hitChance(spec, combatant, talents, raceProto, levelDiff);
  const expertise = expertiseOf(spec, combatant, talents, levelDiff);
  // Casts vs the most the cooldown allows, with talents that shorten it (Improved Whirlwind...).
  const abilityEfficiency = spec.efficiency.map(({ name, cooldownSec, delaySec = 0, talents: cdTalents = [] }) => {
    const cooldown = Math.max(1, cooldownSec - cdTalents.reduce((s, t) => s + talentRank(spec.className, talents, t.name) * t.secPerPoint, 0));
    const possible = Math.max(1, Math.floor((alive - delaySec) / cooldown) + 1);
    const used = castsByName.get(name)?.casts ?? 0;
    return { name, pct: Math.min(100, (used / possible) * 100) };
  });
  // Power Infusion is cast speed, so it only matters (and is only measured) for casters.
  const powerInfusion = spec.caster ? powerInfusionGain(buffsTable.auras, damageEvents, source, durationSec) : undefined;

  // Your own debuffs on the boss (curses, DoTs).
  const ownDebuffs = (ownDebuffsTable?.auras ?? [])
    .filter((a) => spec.debuffUptimes?.includes(a.name))
    .map((a) => toUptime(a, ownDebuffsTable!.totalTime));

  // Party auras the player cast (in everyone's combatant info, with the caster) and debuffs they
  // put on the boss.
  const ownAuras = [
    ...(combatant?.auras ?? []).filter((x) => x.source === source).map((x) => spellName(x.ability, x.name ?? '')),
    // Buffs they cast on themselves during the fight (a druid's own Innervate).
    ...castEvents
      .filter((e) => e.type === 'cast' && e.sourceID === source && e.targetID === source && e.ability && buffs.some((b) => b.name === e.ability!.name))
      .map((e) => e.ability!.name),
    ...(ownDebuffsTable?.auras ?? []).filter((a) => a.totalUptime > 0).map((a) => a.name),
  ];

  return {
    combatant,
    consumes,
    raceProto,
    executeProportion,
    ...(resourceAtPull !== undefined ? { resourceAtPull } : {}),
    hasPet,
    petIcons: ownPets.map((p) => p.icon.replace(/^.*\//, '').replace(/\.jpg$/, '')),
    ownAuras: [...new Set(ownAuras.filter(Boolean))],
    // Without what the sim can't do.
    outcomes: outcomesOf(damage.entries.filter((e) => !unmodeledNames.includes(spellName(e.guid, e.name))), pets.outcomes, spec, source, onBoss, resistsOf),
    encounterId: fight.boss,
    encounterName: fight.name,
    weaponTotems: {
      windfury: swingsOf(damage.entries.filter((e) => e.name === WINDFURY_TOTEM)),
      flametongue: swingsOf(damage.entries.filter((e) => e.guid === FLAMETONGUE_TOTEM_HIT)),
      swings: swingsOf(damage.entries.filter((e) => e.guid === 1)),
    },
    allGaps: gaps,
    bossHp,
    ...(Object.keys(procRolls).length ? { chanceRolls: procRolls } : {}),
    pace: damagePace(damageEvents, { ...names, start, end }),
    ...(adds.adds.length ? { adds: addsInPhases(adds.adds, bossWindows, durationSec), ...(adds.byAbility ? { addAbilities: adds.byAbility } : {}) } : {}),
    ...(otherBosses.length ? { secondBosses: otherBosses } : {}),
    ...(armorOnBosses ? { bossArmor: armorOnBosses } : {}),
    ...(hits.length ? { hits } : {}),
    ...(feared.length ? { feared } : {}),
    ...(freeMana ? { freeMana } : {}),
    ...(dragonlings ? { raidDragonlings: Math.min(5, dragonlings) } : {}),
    fight: {
      name: actor.name,
      server: extra.server ?? actor.server,
      report,
      fight: fightId,
      source,
      rank: extra.rank,
      className: spec.className,
      specName: spec.specName,
      race: raceProto.replace(/^Race/, '').replace(/([a-z])([A-Z])/g, '$1 $2') + (racial || armory ? '' : ' (guess)'),
      durationSec,
      kill: fight.kill ?? false,
      ...(death ? { diedAtSec: death.atSec, ...(death.backAtSec !== undefined ? { backAtSec: death.backAtSec } : {}), ...(death.again ? { diedAgain: death.again } : {}) } : {}),
      totalDamage,
      dps: durationSec ? totalDamage / durationSec : 0,
      // All damage, adds included, as Warcraft Logs ranks it, less what the sim can't model (the Chili of before its hotfix).
      // Charmed raid members stay in: the player spent the time on them, and the sim spends it on the boss.
      simComparableDps: durationSec && totalDamage ? (totalDamage - unmodeled - oldChili) / durationSec : 0,
      ...(oldChili && durationSec ? { oldChiliDps: oldChili / durationSec } : {}),
      ...(durationSec && bossDamage ? { bossDps: bossDamage / durationSec } : {}),
      ...(adds.damage ? { adds: adds.damage } : {}),
      abilityDamage: [...abilityDamage(damageEvents, { ...names, bosses, channels: new Set([...Object.keys(spec.channels ?? {}), ...Object.keys(spec.tickedChannels ?? {})]) }), ...(onRaid ? [{ name: CHARMED, damage: onRaid, addDamage: 0, hits: 0, targets: 1, onRaid: true as const }] : [])],
      ...(procs.length ? { procs } : {}),
      avgItemLevel,
      talentSplit,
      talents,
      talentSource: fullTalents ? 'log' : 'preset',
      gear,
      buffs,
      casts,
      consumes: consumes.list,
      cooldowns,
      activePct,
      gaps: gaps.slice(0, 25),
      idleSec,
      ...(hit ? { hit } : {}),
      ...(expertise ? { expertise } : {}),
      ...(pets.pets.length ? { pets: pets.pets.map(({ actor: _actor, ...p }) => p) } : {}),
      ...(powerInfusion ? { powerInfusion } : {}),
      ...(taken && alive > 0 ? { rageFromDamageTaken: { perMinute: taken.total / (alive / 60), mainSource: taken.main } } : {}),
      abilityEfficiency,
      bossDebuffs,
      ...(bossWindows.length ? { bossWindows } : {}),
      ...(otherBosses.length && !inTurn ? { severalBossesSec: Math.round(coveredLength(otherBosses.map((b) => [b.spawnSec, b.diesSec ?? durationSec]))) } : {}),
      ownDebuffs,
    },
    ...(spec.tankOpener ? { debuffTimes } : {}),
    ...(spec.tankDebuffs ? { debuffCasts: debuffCastsOf(logEvents, spec.tankDebuffs, source, bossIds, start) } : {}),
  };
}
