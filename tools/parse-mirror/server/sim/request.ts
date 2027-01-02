// Builds a WoWSims RaidSimRequest (protojson) for one player.
import { isDeepStrictEqual } from 'node:util';

import type { ConsumeUse, DamageWindow } from '../../shared/types.ts';
import { addLanes, type SimAdd } from '../analysis/adds.ts';
import { coveredLength } from '../analysis/auraSlots.ts';
import type { LoggedHit } from '../analysis/hits.ts';
import type { LostControl } from '../analysis/phases.ts';
import { SIM_SLOT_ORDER, type PlayerFightRaw } from '../analysis/collect.ts';
import type { DetectedConsumes } from '../data/consumes.ts';
import { consumableById, isRum, PotionClass } from '../data/consumes.ts';
import { enchantInfo, itemInfo, loadJson, simItemId } from '../data/db.ts';
import { talentMax, talentPoints } from '../data/talents.ts';
import { SIM_STANCE, STANCE_SPELL, STANCES, stancesFor, type Stance } from '../analysis/stance.ts';
import { addArmor, bossInfo, type BossInfo } from '../game.ts';
import { castOften, talentSplit, type AplFight, type AplRotation, type PlayerUse, type SpecConfig } from '../specs/types.ts';
import type { WclGear } from '../wcl/types.ts';
import { buildEnvironment, debuffsOnSecond, type SimEnvironment } from './environment.ts';
import type { ConsumesSpec, RaidSimRequest } from './proto/wowsims.ts';

// Index of each stat in the WoWSims stats array (proto Stat enum, WoW Forever).
const STAT_ATTACK_POWER = 14;
const STAT_ARMOR = 27;
const NUM_STATS = 40;

/** Level, armor and creature type of the boss (server/game.ts). */
export const bossOf = (encounter: { id: number; armor?: number }): BossInfo => ({ ...bossInfo(encounter.id), ...(encounter.armor ? { armor: encounter.armor } : {}) });

export interface SimPlayerSetup {
  name: string;
  race: string;
  gear: (WclGear | undefined)[];
  consumes: ConsumeUse[];
  flags: DetectedConsumes['flags'];
  conjuredId?: number;
  conjuredIds?: number[];
  talents: string;
  specOptions: unknown;
  aplFile: string;
  /** When timed cooldowns happened in the log, in seconds (undefined = not used). */
  timing: {
    /** prepull: not used in the pull, but its aura was up at the pull (cast before it). */
    cooldowns: { spellId: number; atSec?: number; keepCondition?: boolean; prepull?: boolean; stanceSwap?: boolean; castSec?: number; prepullSec?: number }[];
    /** spec.sim.cooldownDelay: when the player first used one of its cooldowns. */
    otherCooldownsSec?: number;
  };
  /** Rotation spells the player never cast, which the sim skips too (spec.sim.onlyIfCast). */
  skipSpells?: number[];
  /** Target dummies in the raid (spec.sim.targetDummies). */
  targetDummies?: number;
  /** A tank's opener: the rotation casts a spell when the player did (seconds), and no other times (sim/tank.ts). */
  castAt?: { spellId: number; atSec: number[] };
  /** What the player did, for spec.sim.aplVariables: cast names and pet summons, and their own auras. */
  used?: PlayerUse;
}

/**
 * A player's buffs and boss debuffs for the sim environment, without the ones they provided
 * themselves that the sim's class code gives them anyway (spec.sim.selfProvided).
 */
export function raidAurasOf(raw: PlayerFightRaw, spec: SpecConfig, player = raw) {
  const own = new Set([
    ...(spec.sim.selfProvided ?? []).filter((name) => player.ownAuras.includes(name)),
    ...Object.entries(spec.sim.selfProvidedIfCast ?? {})
      .filter(([, cast]) => player.fight.casts.some((c) => c.name === cast))
      .map(([buff]) => buff),
    ...(spec.sim.excludeBuffs ?? []),
  ]);
  return {
    buffs: own.size ? raw.fight.buffs.filter((b) => !own.has(b.name)) : raw.fight.buffs,
    bossDebuffs: own.size ? raw.fight.bossDebuffs.filter((d) => !own.has(d.name)) : raw.fight.bossDebuffs,
    // Weapon totems show only as hits; an Enhancement shaman's sim drops its own Windfury Totem.
    weaponTotems: raw.weaponTotems && { ...raw.weaponTotems, windfury: own.has('Windfury Totem') ? 0 : raw.weaponTotems.windfury },
  };
}

/** The sim environment (raid buffs, boss debuffs) a player had in their fight. */
export function environmentOf(raw: PlayerFightRaw, spec: SpecConfig) {
  const { buffs, bossDebuffs, weaponTotems } = raidAurasOf(raw, spec);
  return buildEnvironment(buffs, bossDebuffs, {
    durationSec: raw.fight.durationSec,
    weaponTotems,
    freeMana: raw.freeMana,
    dragonlings: raw.raidDragonlings,
    baseStats: raw.combatant ? { strength: Number(raw.combatant.strength ?? 0), agility: Number(raw.combatant.agility ?? 0) } : undefined,
  });
}

/**
 * A player's environment with someone else's raid (`yours`: their raid buffs, boss debuffs and totems): their own
 * consumables' buffs stay. What `yours` put up themselves (a warlock's Curse of the Elements) is there for them too, unless they
 * put it up themselves: then their own sim has it. What the two raids' setups are worth to the same player.
 */
export function environmentInRaidOf(raw: PlayerFightRaw, yours: PlayerFightRaw, spec: SpecConfig) {
  const { buffs, bossDebuffs, weaponTotems } = raidAurasOf(yours, spec, raw);
  return buildEnvironment(buffs, bossDebuffs, {
    consumableBuffs: raw.fight.buffs,
    durationSec: yours.fight.durationSec,
    weaponTotems,
    freeMana: yours.freeMana,
    dragonlings: yours.raidDragonlings,
    baseStats: raw.combatant ? { strength: Number(raw.combatant.strength ?? 0), agility: Number(raw.combatant.agility ?? 0) } : undefined,
  });
}

/** Every target but the boss in a player's kill: the adds they hit, and the second boss where there were several. */
export function simAdds(raw: Pick<PlayerFightRaw, 'adds' | 'secondBosses'>): SimAdd[] | undefined {
  const all = [...(raw.secondBosses ?? []), ...(raw.adds ?? [])];
  return all.length ? all : undefined;
}

/** Whether a player hit anything besides the boss of the moment. A boss that takes turns with the first (Kathris) goes with the kill's phases. */
export const hitsAdds = (raw: Pick<PlayerFightRaw, 'adds' | 'secondBosses'>) => !!simAdds(raw)?.some((a) => !a.inTurn);

/** `yours`' adds at the same points of `raw`'s kill: a kill 10% longer has them 10% later, and up 10% longer. Bosses that take turns stay `raw`'s own. */
export function addsAsIn(raw: PlayerFightRaw, yours: PlayerFightRaw): SimAdd[] | undefined {
  const stretch = raw.fight.durationSec / yours.fight.durationSec;
  const adds = (simAdds(yours) ?? []).filter((a) => !a.inTurn).map((a) => ({ ...a, spawnSec: a.spawnSec * stretch, ...(a.diesSec !== undefined ? { diesSec: a.diesSec * stretch } : {}) }));
  const all = [...(simAdds(raw) ?? []).filter((a) => a.inTurn), ...adds];
  return all.length ? all : undefined;
}

export const encounterOf = (raw: PlayerFightRaw) => ({
  id: raw.encounterId,
  name: raw.encounterName,
  executeProportion: raw.executeProportion,
  ...(raw.bossArmor ? { armor: raw.bossArmor } : {}),
  ...(simAdds(raw) ? { adds: simAdds(raw) } : {}),
  ...(raw.fight?.bossWindows?.length ? { windows: raw.fight.bossWindows } : {}),
  ...(raw.hits?.length ? { hits: raw.hits } : {}),
  ...(raw.feared?.length || raw.fight?.held?.length ? { feared: [...(raw.feared ?? []), ...(raw.fight?.held ?? []).map((h) => ({ ...h, all: true as const }))].sort((a, b) => a.from - b.from) } : {}),
});

/** The preset target id of wowsims-patches/timed-adds.patch: an add that spawns and dies at its inputs' times. */
const TIMED_ADD_ID = 99990;
/**
 * Adds that fight on a mount, by NPC ID, or by name where the ID isn't known: Spearing Strike hits them for double, and keeps doing so
 * (WoWSims' EV-0335). All three are on The Restoration of Ala'ro, Elder Minderel's fight.
 */
const MOUNTED_ADDS = new Set<number | string>([254160, 254161, 'Huntress Aelandra', 'Huntress Sylandris', 'Blackthorne Huntress']);
const isMounted = (a: SimAdd) => MOUNTED_ADDS.has(a.npc ?? 0) || MOUNTED_ADDS.has(a.name);

/** Ticks per second of the player's own DoTs on adds, over the time any add was up. */
function addTicks(raw: PlayerFightRaw): Record<string, number> {
  const up = coveredLength((raw.adds ?? []).map((a) => [a.spawnSec, a.diesSec ?? raw.fight.durationSec]));
  return Object.fromEntries(Object.entries(raw.addAbilities ?? {}).flatMap(([name, a]) => (a.ticks && up ? [[name, a.ticks / up]] : [])));
}

export function setupFromRaw(raw: PlayerFightRaw, spec: SpecConfig): SimPlayerSetup {
  return {
    name: raw.fight.name,
    race: raw.raceProto,
    gear: raw.combatant?.gear ?? [],
    consumes: raw.consumes.list,
    flags: raw.consumes.flags,
    conjuredId: raw.consumes.conjuredId,
    conjuredIds: raw.consumes.conjuredIds,
    talents: raw.fight.talents,
    specOptions: spec.sim.specOptions(raw, raw.fight.talents),
    aplFile: typeof spec.sim.aplFile === 'string' ? spec.sim.aplFile : spec.sim.aplFile(raw),
    skipSpells: (spec.sim.onlyIfCast ?? [])
      .filter((s) => (s.onSelf ? !raw.ownAuras.includes(s.name) : !raw.fight.casts.some((c) => c.name === s.name)))
      .map((s) => s.spellId),
    ...(spec.sim.targetDummies?.(raw) ? { targetDummies: spec.sim.targetDummies(raw) } : {}),
    used: {
      used: [...raw.fight.casts.map((c) => c.name), ...(raw.fight.pets ?? []).map((p) => p.summon ?? p.name)],
      perMinute: Object.fromEntries(raw.fight.casts.map((c) => [c.name, c.perMinute])),
      ranks: Object.fromEntries(raw.fight.casts.map((c) => [c.name, c.mainRank ?? c.id])),
      ownAuras: raw.ownAuras,
      buffs: raw.fight.buffs.filter((b) => b.uptimePct > 0).map((b) => b.name),
      ...(raw.adds?.length ? { addTicks: addTicks(raw) } : {}),
    },
    timing: {
      cooldowns: (spec.sim.timedCooldowns ?? []).map((c) => {
        const atSec = raw.fight.cooldowns.find((u) => u.name === c.name)?.times[0] ?? (c.pet && raw.fight.pets?.some((p) => p.summon === c.pet) ? 0 : undefined);
        // Its aura up from the pull with no use in it: cast before the pull.
        const prepull = atSec === undefined && !!c.prepullAura && !!raw.fight.buffs.find((b) => b.name === c.prepullAura)?.bands?.some(([from]) => from <= 1);
        return { spellId: c.spellId, atSec, keepCondition: c.keepCondition, ...(prepull ? { prepull } : {}), ...(c.stanceSwap ? { stanceSwap: true } : {}), ...(c.castSec ? { castSec: c.castSec } : {}), ...(c.prepullSec ? { prepullSec: c.prepullSec } : {}) };
      }),
      otherCooldownsSec: firstUse(raw, spec.sim.cooldownDelay?.cooldowns ?? []),
    },
  };
}

/** The abilities a spec's rotation only weaves in for a player who did (spec.sim.aplGroupsByCast). */
export const weavesOf = (spec: SpecConfig) => Object.values(spec.sim.aplGroupsByCast ?? {}).map((c) => (typeof c === 'string' ? { cast: c, once: false } : c));

/** A cooldown that's a talent the player doesn't have. */
export const cantCast = (raw: PlayerFightRaw, spec: SpecConfig, name: string) => talentMax(spec.className).has(name) && !talentPoints(spec.className, raw.fight.talents).get(name);

/**
 * A player's setup with your cooldown times and your weaves in place of theirs, for what theirs are worth on their own. A
 * cooldown you don't have the talent for stays as they used it: that belongs to the talents. Undefined when it's the same.
 */
export function withYourPlay(setup: SimPlayerSetup, you: PlayerFightRaw, spec: SpecConfig): SimPlayerSetup | undefined {
  const own = setupFromRaw(you, spec);
  const names = (spec.sim.timedCooldowns ?? []).map((c) => c.name);
  const timing = {
    cooldowns: setup.timing.cooldowns.map((c, i) => (cantCast(you, spec, names[i]) ? c : own.timing.cooldowns[i])),
    // Used none of them: the potions and trinkets are gear and consumes.
    otherCooldownsSec: own.timing.otherCooldownsSec ?? setup.timing.otherCooldownsSec,
  };
  const weaves = weavesOf(spec).map((w) => w.cast).filter((name) => !cantCast(you, spec, name));
  const rate = (s: SimPlayerSetup) => weaves.map((name) => (s.used!.used.includes(name) ? (s.used!.perMinute?.[name] ?? 0) : undefined));
  if (isDeepStrictEqual(timing, setup.timing) && isDeepStrictEqual(aplGroupsFor(spec, setup), aplGroupsFor(spec, own))) return undefined;
  const perMinute = { ...setup.used!.perMinute };
  rate(own).forEach((r, i) => (r === undefined ? delete perMinute[weaves[i]] : (perMinute[weaves[i]] = r)));
  return { ...setup, timing, used: { ...setup.used!, used: [...setup.used!.used.filter((name) => !weaves.includes(name)), ...weaves.filter((name) => own.used!.used.includes(name))], perMinute } };
}

/** The first time the player used any of the named cooldowns in the log, in seconds. */
function firstUse(raw: PlayerFightRaw, names: string[]): number | undefined {
  const times = raw.fight.cooldowns.filter((u) => names.includes(u.name)).flatMap((u) => u.times.slice(0, 1));
  return times.length ? Math.min(...times) : undefined;
}

/** Gear item IDs the sim leaves out because WoWSims doesn't have them. */
export const unknownItems = (gear: (WclGear | undefined)[]) => SIM_SLOT_ORDER.map((i) => gear[i]?.id).filter((id): id is number => !!id && !itemInfo(id));

// The log's main hand, off hand and ranged slots.
const MAIN_HAND = 15;
const OFF_HAND = 16;
const RANGED = 17;

/**
 * Gear the sim leaves out, and whether that's too much to compare the player's sim with anyone's:
 * a weapon (the ranged one only for a hunter), or two or more items. One missing ring or trinket
 * costs the sim a few percent; a missing weapon costs it half. The same goes for a log without the weapon (`noWeapon`):
 * someone disarmed or changing weapons at the pull.
 */
export function unsimmedGear(gear: (WclGear | undefined)[], ranged: boolean): { ids: number[]; partial: boolean; noWeapon?: true } {
  const ids = unknownItems(gear);
  const weapons = [MAIN_HAND, OFF_HAND, ...(ranged ? [RANGED] : [])].map((i) => gear[i]?.id);
  const noWeapon = gear.some((g) => g?.id) && !gear[ranged ? RANGED : MAIN_HAND]?.id;
  return { ids, partial: noWeapon || ids.length >= 2 || ids.some((id) => weapons.includes(id)), ...(noWeapon ? { noWeapon } : {}) };
}

/** Logs only have points per tree, so pick the preset with the closest split. */
export function closestTalentPreset(spec: SpecConfig, split: [number, number, number]): string {
  let best = spec.talentPresets[0];
  let bestDistance = Infinity;
  for (const preset of spec.talentPresets) {
    const s = talentSplit(preset.talents);
    const distance = s.reduce((acc, v, i) => acc + Math.abs(v - split[i]), 0);
    if (distance < bestDistance) {
      best = preset;
      bestDistance = distance;
    }
  }
  return best.talents;
}

/**
 * WoW Forever's ConsumesSpec: every field takes item IDs. A flask and any number of elixirs stack (the sim keeps the
 * first of each exclusive group); jujus, Zanza potions and explosives go in extraIds; potions fill the APL's potion
 * slots by their PotionClass (the Fury APL drinks Mighty Rage from either the resource or the offensive slot). One drunk
 * before the pull (prepullPotion) leaves its slot to the potion of the fight, unless the player drank it again.
 */
export function consumablesSpec(player: SimPlayerSetup): ConsumesSpec {
  const ids = (category: ConsumeUse['category']) => [...new Set(player.consumes.filter((c) => c.category === category && c.simId).map((c) => c.simId!))];
  const first = (category: ConsumeUse['category']) => ids(category)[0];
  const potions = ids('Potion');
  const early = prepullPotion(player);
  const inFight = [...potions.filter((id) => id !== early?.id), ...(early?.again ? [early.id] : [])];
  const potFor = (cls: number) => inFight.find((id) => consumableById(id)?.pc?.includes(cls));
  // Each hand has a stone or oil and, beside it, a weapon imbue (a poison or firestone): two fields.
  const imbue = (category: 'Weapon (MH)' | 'Weapon (OH)', poison: 'Poison (MH)' | 'Poison (OH)') => {
    const isImbue = (id: number) => consumableById(id)?.type === 13;
    return { stone: ids(category).find((id) => !isImbue(id)), weapon: [...ids(poison), ...ids(category)].find(isImbue) };
  };
  const mh = imbue('Weapon (MH)', 'Poison (MH)');
  const oh = imbue('Weapon (OH)', 'Poison (OH)');
  const conjured = [...new Set([...(player.conjuredId ? [player.conjuredId] : []), ...(player.conjuredIds ?? [])])];
  const explosives = ids('Engineering');
  return {
    flaskId: first('Flask'),
    foodId: first('Food'),
    elixirIds: ids('Elixir'),
    extraIds: [...ids('Juju & Zanza'), ...ids('Scroll'), ...ids('Chili'), ...ids('Other').filter(isRum), ...explosives.slice(1)],
    explosiveId: explosives[0],
    resourcePotId: potFor(PotionClass.Resource),
    offensivePotId: potFor(PotionClass.Offensive),
    defensivePotId: potFor(PotionClass.Defensive),
    potions,
    conjuredId: player.conjuredId,
    conjuredItems: conjured,
    mhImbueId: mh.stone,
    ohImbueId: oh.stone,
    mhWeaponImbueId: mh.weapon,
    ohWeaponImbueId: oh.weapon,
  };
}

/** The potion against the boss's type the player drank before the pull (ConsumeUse.prepull). */
function prepullPotion(player: Partial<Pick<SimPlayerSetup, 'consumes'>>) {
  const c = player.consumes?.find((c) => c.prepull && c.simId);
  return c && { id: c.simId!, ...c.prepull! };
}

const usesEngineering = (player: SimPlayerSetup) => !!player.flags.engineering;

interface AplPrepull {
  action: { castSpell?: { spellId: { spellId?: number; itemId?: number } } };
  doAtValue?: unknown;
}

interface AplItem {
  hide?: boolean;
  action: { condition?: unknown; groupReference?: { groupName: string }; castSpell?: { spellId: { spellId?: number; tag?: number } }; sequence?: unknown; strictSequence?: { actions: unknown[] } };
}

/**
 * A warrior cooldown the sim's stance can't cast (Retaliation in Defensive Stance, Recklessness in Battle Stance): the
 * action becomes a swap to a stance it can be cast in, the cast, and a swap back, as a player does it.
 */
function inStance(item: AplItem, spellId: number, home: Stance | undefined) {
  const need = stancesFor(spellId);
  if (!home || !need || need.includes(home) || !item.action.castSpell) return;
  const cast = { castSpell: item.action.castSpell };
  delete item.action.castSpell;
  item.action.sequence = {
    name: `Stance for ${spellId}`,
    actions: [{ castSpell: { spellId: { spellId: STANCE_SPELL[need[0]] } } }, cast, { castSpell: { spellId: { spellId: STANCE_SPELL[home] } } }],
  };
}

/** The warrior's stance in the sim (their spec options' default stance), if they have one. */
function simStance(specOptions: unknown): Stance | undefined {
  const name = (specOptions as { options?: { classOptions?: { defaultStance?: string } } } | undefined)?.options?.classOptions?.defaultStance;
  return STANCES.find((s) => SIM_STANCE[s] === name);
}

/** Whether an APL action (or anything nested in it: a sequence, a group's actions) casts this spell. */
function castsSpell(node: unknown, spellId: number): boolean {
  if (Array.isArray(node)) return node.some((n) => castsSpell(n, spellId));
  if (!node || typeof node !== 'object') return false;
  const cast = (node as { castSpell?: { spellId?: { spellId?: number } } }).castSpell;
  if (cast?.spellId?.spellId === spellId) return true;
  // Conditions only test the spell (spellIsReady...); they don't cast it.
  return Object.entries(node).some(([k, v]) => k !== 'condition' && castsSpell(v, spellId));
}
/** An APL condition without the part that spreads this cooldown's uses over the kill; undefined when nothing else is left. */
function withoutOwnTiming(condition: unknown, spellId: number): unknown {
  const c = condition as { multipleCdUsages?: { targetSpellId?: { spellId?: number } }; and?: { vals: unknown[] } } | undefined;
  if (c?.multipleCdUsages?.targetSpellId?.spellId === spellId) return undefined;
  if (!c?.and) return condition;
  const vals = c.and.vals.map((v) => withoutOwnTiming(v, spellId)).filter((v) => v !== undefined);
  return vals.length ? { and: { vals } } : undefined;
}

/**
 * A sequence with a timed cooldown in it (a rogue's Blood Fury with Blade Flurry, Arms' stance swap for Recklessness)
 * goes at the player's time as well. Never used: the rest of the sequence goes without it, unless that's only a stance.
 */
function timeSequence(item: AplItem, spellId: number, atSec: number | undefined) {
  if (atSec !== undefined) {
    const own = withoutOwnTiming(item.action.condition, spellId);
    item.action.condition = own ? { and: { vals: [atOrAfter(atSec), own] } } : atOrAfter(atSec);
    return;
  }
  const rest = item.action.strictSequence!.actions.filter((a) => !castsSpell(a, spellId));
  const stances = Object.values(STANCE_SPELL);
  if (rest.every((a) => stances.some((s) => castsSpell(a, s)))) item.hide = true;
  else item.action.strictSequence!.actions = rest;
}
const atOrAfter = (sec: number) => ({ cmp: { op: 'OpGe', lhs: { currentTime: {} }, rhs: { const: { val: `${sec.toFixed(1)}s` } } } });

/**
 * How a player's sim rotation fights adds, after the spec's edits: 'aoe' when something it can do counts the targets
 * (its AoE switch at three, a warlock's Hellfire), 'dots' when it only puts its DoTs on them (Shadow, SM/Ruin), 'none'
 * when nothing does, so it stays on the boss. Hidden actions don't count, nor do items (Shadow drinks its mana potion
 * earlier with more targets); groups and variables count when a shown action uses them.
 */
export function rotationAdds(spec: SpecConfig, player: SimPlayerSetup): 'aoe' | 'dots' | 'none' {
  const apl = loadRotation(spec, player) as unknown as AplRotation;
  // A DoT for more targets asks how many there are, which is no switch to AoE.
  const shown = apl.priorityList.filter((i) => !i.hide).map((i) => (i.action.strictMultidot ? { action: { ...i.action, condition: undefined } } : i));
  const withoutItems = (node: unknown) =>
    JSON.stringify(node, (_, v) => ((v as { castSpell?: { spellId?: { itemId?: number } } } | null)?.castSpell?.spellId?.itemId ? undefined : v));
  const parts = withoutItems(shown);
  const groups = (apl.groups ?? []).filter((g) => parts.includes(`"groupName":"${g.name}"`));
  const used = parts + withoutItems(groups);
  const variables = (apl.valueVariables ?? []).filter((v) => used.includes(`"name":"${v.name}"`));
  if ((used + JSON.stringify(variables)).includes('"numberTargets"')) return 'aoe';
  return /"(multidot|strictMultidot)"/.test(used) ? 'dots' : 'none';
}

/** A cooldown out at the pull that the sim casts some seconds before it (timedCooldowns.prepullSec). */
const beforePull = (c: SimPlayerSetup['timing']['cooldowns'][number]) => c.atSec === 0 && !!c.prepullSec;

/** The player's rotation: the APL file with the spec's switches and the player's timed cooldowns. Exported for tests. */
export function loadRotation(spec: SpecConfig, player: SimPlayerSetup, fight: AplFight = {}) {
  const { aplFile, timing, skipSpells = [], gear } = player;
  const apl = structuredClone(
    loadJson<{ priorityList: AplItem[]; prepullActions?: AplPrepull[]; valueVariables?: { name: string; value: unknown }[]; groups?: { name: string; actions: unknown[] }[] }>(aplFile),
  );
  for (const [name, value] of Object.entries(spec.sim.aplVariables?.(gear, player.used ?? { used: [], ownAuras: [] }) ?? {})) {
    const variable = apl.valueVariables?.find((v) => v.name === name);
    if (variable) variable.value = value;
  }
  for (const [name, spellId] of Object.entries(spec.sim.aplGroupCasts?.(player.used ?? { used: [], ownAuras: [] }) ?? {})) {
    const group = apl.groups?.find((g) => g.name === name);
    if (group) group.actions = spellId ? [{ action: { castSpell: { spellId } } }] : [];
  }
  const early = prepullPotion(player);
  if (early) apl.prepullActions = [{ action: { castSpell: { spellId: { itemId: early.id } } }, doAtValue: { const: { val: `-${early.sec}s` } } }, ...(apl.prepullActions ?? [])];
  // Potions and on-use trinkets go when the player started their cooldowns, not at the APL's fixed time.
  const delay = spec.sim.cooldownDelay && apl.valueVariables?.find((v) => v.name === spec.sim.cooldownDelay!.variable);
  if (delay && timing.otherCooldownsSec !== undefined) delay.value = { const: { val: `${timing.otherCooldownsSec.toFixed(1)}s` } };
  const { enable = [], disable = [] } = aplGroupsFor(spec, player);
  for (const item of apl.priorityList) {
    const group = item.action.groupReference?.groupName;
    if (group && enable.includes(group)) item.hide = false;
    if (group && disable.includes(group)) item.hide = true;
    const spellId = item.action.castSpell?.spellId.spellId;
    if (spellId !== undefined && skipSpells.includes(spellId)) item.hide = true;
  }
  spec.sim.aplEdit?.(apl.priorityList, player.used ?? { used: [], ownAuras: [] });
  spec.sim.aplRewrite?.(apl as AplRotation, player.used ?? { used: [], ownAuras: [] }, aplFile, fight);

  // Use cooldowns when the player did. Without an APL action for it, WoWSims would use it on pull.
  const timed: { spellId: { spellId: number; tag?: number }; atSec?: number; keepCondition?: boolean; prepull?: boolean; stanceSwap?: boolean }[] = timing.cooldowns.map((c) => ({
    spellId: { spellId: c.spellId },
    // Cast before the pull (below), so not in it; else from the start of the cast.
    atSec: beforePull(c) || c.atSec === undefined ? undefined : Math.max(0, c.atSec - (c.castSec ?? 0)),
    keepCondition: c.keepCondition,
    prepull: c.prepull,
    stanceSwap: c.stanceSwap,
  }));
  const ahead = timing.cooldowns.filter(beforePull).map((c): AplPrepull => ({ action: { castSpell: { spellId: { spellId: c.spellId } } }, doAtValue: { const: { val: `-${c.prepullSec}s` } } }));
  const home = simStance(player.specOptions);
  let droppedStanceCast = false;
  for (const t of timed) {
    const castsBefore = (p: AplPrepull) => p.action.castSpell?.spellId.spellId === t.spellId.spellId;
    // Cast before the pull in the log: the APL's own pre-pull cast stays (none in the pull), or one at the pull.
    if (t.prepull && apl.prepullActions?.some(castsBefore)) t.atSec = undefined;
    else {
      if (t.prepull) t.atSec = 0;
      // A cooldown the APL uses before the pull (a rogue's Adrenaline Rush) goes when the log's did instead.
      if (apl.prepullActions?.some(castsBefore) && stancesFor(t.spellId.spellId)) droppedStanceCast = true;
      if (apl.prepullActions) apl.prepullActions = apl.prepullActions.filter((p) => !castsBefore(p));
    }
    const condition = t.atSec === undefined ? { const: { val: 'false' } } : atOrAfter(t.atSec);
    // A tagged spell only matches the same tag.
    const actions = apl.priorityList.filter(
      (i) => !i.hide && i.action.castSpell?.spellId.spellId === t.spellId.spellId && (t.spellId.tag === undefined || i.action.castSpell.spellId.tag === t.spellId.tag),
    );
    for (const item of actions) {
      const own = item.action.condition;
      item.action.condition = t.keepCondition && own && t.atSec !== undefined ? { and: { vals: [condition, own] } } : condition;
      if (t.atSec !== undefined && t.stanceSwap) inStance(item, t.spellId.spellId, home);
    }
    if (t.spellId.tag === undefined)
      for (const item of apl.priorityList)
        if (!item.hide && item.action.strictSequence && castsSpell(item.action, t.spellId.spellId)) timeSequence(item, t.spellId.spellId, t.atSec);
    // Some APLs cast it only from a group (Enhancement's Fire Elemental, inside a totem-twist sequence):
    // the group's reference gets the timing on top of its own condition. Not when the APL also casts it
    // directly, as a group with other spells too (Protection's Execute group with Recklessness) would wait on it.
    const groupRefs =
      t.spellId.tag === undefined && !actions.length
        ? apl.priorityList.filter((i) => {
            const group = apl.groups?.find((g) => g.name === i.action.groupReference?.groupName);
            return !i.hide && !!group && castsSpell(group.actions, t.spellId.spellId);
          })
        : [];
    for (const item of groupRefs) {
      const own = item.action.condition;
      item.action.condition = own ? { and: { vals: [condition, own] } } : condition;
    }
    if (!actions.length && !groupRefs.length) {
      const item: AplItem = { action: { condition, castSpell: { spellId: t.spellId } } };
      if (t.atSec !== undefined && t.stanceSwap) inStance(item, t.spellId.spellId, home);
      apl.priorityList.unshift(item);
    }
  }
  if (ahead.length) apl.prepullActions = [...ahead, ...(apl.prepullActions ?? [])];
  // A sequence goes through its casts once, each when its time has come.
  if (player.castAt) {
    for (const item of apl.priorityList) if (castsSpell(item.action, player.castAt.spellId)) item.hide = true;
    const { spellId, atSec } = player.castAt;
    if (atSec.length) apl.priorityList.unshift({ action: { sequence: { name: 'Casts from the log', actions: atSec.map((sec) => ({ condition: atOrAfter(sec), castSpell: { spellId: { spellId } } })) } } });
  }
  // The stance swaps before the pull were for a cooldown that no longer goes there (Protection's Battle Stance for
  // Retaliation): with nothing else before the pull needing another stance, they'd only cost rage.
  if (droppedStanceCast && home && apl.prepullActions) {
    const swaps = new Set(Object.values(STANCE_SPELL));
    const needsSwap = apl.prepullActions.some((p) => {
      const need = stancesFor(p.action.castSpell?.spellId.spellId);
      return !!need && !need.includes(home);
    });
    if (!needsSwap) apl.prepullActions = apl.prepullActions.filter((p) => !swaps.has(p.action.castSpell?.spellId.spellId ?? 0));
  }
  return apl;
}

/**
 * APL groups to show and hide: spec.sim.aplGroupsByCast switches a group on when the player's rotation had its spell
 * and off when it didn't, then spec.sim.aplGroups applies.
 */
export function aplGroupsFor(spec: SpecConfig, player: Pick<SimPlayerSetup, 'used'>): { enable: string[]; disable: string[] } {
  const use = player.used ?? { used: [], ownAuras: [] };
  const enable = [...(spec.sim.aplGroups?.enable ?? [])];
  const disable = [...(spec.sim.aplGroups?.disable ?? [])];
  for (const [group, cast] of Object.entries(spec.sim.aplGroupsByCast ?? {})) (typeof cast === 'string' ? castOften(use, cast) : use.used.includes(cast.cast)) ? enable.push(group) : disable.push(group);
  return { enable, disable };
}

/**
 * The rotation for a boss who can't be hit for a part of the kill. Some check their DoTs on "target 1", the boss, whoever
 * they're casting at: on the add a warlock then renewed every DoT on every global. They check the target they're on instead.
 */
export function onCurrentTarget<T>(rotation: T): T {
  return JSON.parse(JSON.stringify(rotation), (_, v) => (v && typeof v === 'object' && v.type === 'Target' && !v.index ? { ...v, type: 'CurrentTarget' } : v));
}

/** The boss's melee: seconds between swings per weapon (before slows) and WoWSims' minimum base damage. */
export interface BossMelee {
  swingSpeed: number;
  dualWield: boolean;
  minBaseDamage: number;
}

export function buildRequest(opts: {
  spec: SpecConfig;
  player: SimPlayerSetup;
  env: SimEnvironment;
  durationSec: number;
  encounter: { id: number; name: string; armor?: number; executeProportion?: number; adds?: SimAdd[]; hits?: LoggedHit[]; windows?: DamageWindow[]; feared?: LostControl[] };
  iterations: number;
  /** Where in the random numbers the iterations start: the number of iterations other sims of the same run did before (debuffSplit.ts). */
  firstIteration?: number;
  /** Return every iteration's DPS too (SimDps.values), for the noise of differences between sims. */
  allValues?: boolean;
  /** Tank sims: the player tanks the boss, which swings like it did in the log (see sim/tank.ts). */
  tank?: BossMelee;
  /** Tank sims: healing on the player per second, as they were healed in the log (see sim/tank.ts). */
  tankHealing?: number;
}): RaidSimRequest {
  const { spec, player, env, encounter } = opts;
  const execute20 = encounter.executeProportion ?? 0.2;
  const boss = bossOf(encounter);
  const windows = encounter.windows ?? [];
  const feared = (encounter.feared ?? []).filter((f) => f.from < opts.durationSec);
  const lanes = opts.tank ? [] : addLanes(encounter.adds ?? [], (a) => (a.boss ? '' : `${isMounted(a) ? 'rides' : ''}${addArmor(a.npc)}`));
  // Target 0 is the boss; the third of the others only has an add while two more are up.
  const rotation = loadRotation(spec, player, lanes.length >= 3 ? { waveTarget: 3 } : {});

  const items = SIM_SLOT_ORDER.map((i) => {
    const g = player.gear[i];
    // Items WoWSims doesn't have yet would fail the whole sim; leave them out. The same for enchants.
    if (!g || !g.id || !itemInfo(g.id)) return {};
    return {
      id: simItemId(g.id),
      ...(g.permanentEnchant && enchantInfo(g.permanentEnchant) ? { enchant: g.permanentEnchant } : {}),
    };
  });

  const stats = new Array(NUM_STATS).fill(0);
  stats[STAT_ARMOR] = boss.armor;
  stats[STAT_ATTACK_POWER] = 320;
  const statsOf = (add: SimAdd) => stats.map((v, i) => (i === STAT_ARMOR ? (add.boss ? (add.armor ?? v) : addArmor(add.npc)) : v));
  // A second boss's debuffs, other than on the first (wowsims-patches/timed-adds.patch). Its armor has the Sunders in it.
  const targetDebuffs = lanes.flatMap((lane, i) => (lane[0].debuffs ? [{ targetIndex: i + 1, debuffs: debuffsOnSecond(lane[0].debuffs) }] : []));

  // Buffs WoWSims has no option for (world buffs), averaged over the fight.
  const bonusStats = new Array(NUM_STATS).fill(0);
  for (const [idx, value] of Object.entries(env.bonusStats)) bonusStats[Number(idx)] += value;

  return {
    raid: {
      parties: [
        {
          players: [
            {
              name: player.name,
              race: player.race as never,
              class: `Class${spec.className}` as `Class${string}` as never,
              equipment: { items },
              consumables: consumablesSpec(player),
              bonusStats: { stats: bonusStats },
              buffs: env.individualBuffs,
              talentsString: player.talents,
              // Sappers and dynamite need Engineering; logs don't show professions.
              profession1: usesEngineering(player) ? 'Engineering' : undefined,
              // A tank sim has the boss alone, so there's no add to turn to.
              rotation: (!opts.tank && windows.some((w) => !w.multiplier) ? onCurrentTarget(rotation) : rotation) as never,
              [spec.sim.specField]: player.specOptions,
              distanceFromTarget: spec.sim.distanceFromTarget,
              // The WoWSims site's default. Left out, WoWSims uses 10 ms: a rogue pooling energy or a
              // hunter waiting on Auto Shot re-runs the whole rotation every 10 ms, 5x slower.
              reactionTimeMs: 100,
              ...(opts.tank ? { inFrontOfTarget: true } : {}),
              // Rage and Enrage from the hits a warrior took. In a tank sim the boss itself hits them.
              ...(!opts.tank && encounter.hits?.length ? { loggedHits: encounter.hits } : {}),
              // When a boss had them feared or held: they can't cast or shoot (wowsims-patches/logged-fears.patch).
              ...(!opts.tank && feared.length ? { loggedFears: feared.map((f) => ({ fromSec: f.from, toSec: f.to, ...(f.all ? { holdsAll: true } : {}) })) } : {}),
              ...(opts.tankHealing ? { healingModel: { hps: opts.tankHealing, cadenceSeconds: 2 } } : {}),
            },
          ],
          buffs: env.partyBuffs,
        },
      ],
      buffs: env.raidBuffs,
      debuffs: env.debuffs,
      ...(targetDebuffs.length ? { targetDebuffs } : {}),
      ...(opts.tank ? { tanks: [{ type: 'Player', index: 0 }] } : {}),
      // Each joins the player's party after them (slot 1 on): a Balance druid's Innervate given away goes there.
      ...(player.targetDummies ? { targetDummies: player.targetDummies } : {}),
    },
    encounter: {
      duration: opts.durationSec,
      durationVariation: 0,
      // The sim steps through 35% -> 20% health; both must be set or it never reaches the execute phase. The 20%
      // step comes from the log when we have it; 35% is the WoWSims UI default (linear health), kept in order.
      executeProportion20: execute20,
      executeProportion35: Math.max(0.35, execute20),
      ...(boss.zoneId ? { zoneId: boss.zoneId } : {}),
      targets: [
        {
          name: encounter.name,
          level: boss.level,
          mobType: boss.mobType as never,
          ...(boss.creatureFamily ? { creatureFamily: boss.creatureFamily as never } : {}),
          stats,
          swingSpeed: opts.tank?.swingSpeed ?? 2,
          // Only tank sims have the boss swing at the player, and they fit it from the log (sim/tank.ts); the rest
          // keep WoWSims' raid boss of 1.0.34 to 1.0.51 (sim/encounters/register_all.go).
          minBaseDamage: opts.tank?.minBaseDamage ?? 6260,
          ...(opts.tank?.dualWield ? { dualWield: true } : {}),
          // Tank sims: the boss starts on the player (index 0 in raid.tanks); otherwise untanked.
          ...(opts.tank ? { tankIndex: 0 } : {}),
          parryHaste: true,
          canCrush: true,
          damageSpread: 0.5,
          // When it took more damage, or none, and how fast the raid was then (wowsims-patches/damage-windows.patch). Tank
          // sims of the opener leave them out (sim/tank.ts).
          ...(windows.length ? { damageWindows: windows.map((w) => ({ fromSec: w.from, toSec: Math.min(w.to, opts.durationSec), multiplier: w.multiplier, ...(w.speed ? { raidSpeed: w.speed } : {}) })).filter((w) => w.toSec > w.fromSec) } : {}),
        },
        // The adds the player hit, each in its own window, those after one another on the same target. Like the boss (but for its family, which adds often don't
        // share) but out of the fight until it spawns, and they don't attack. Tank sims keep the boss alone: they model the boss's melee.
        ...lanes.map((lane) => ({
          id: TIMED_ADD_ID,
          name: lane[0].name,
          level: boss.level,
          mobType: boss.mobType as never,
          stats: statsOf(lane[0]),
          disabledAtStart: true,
          ...(isMounted(lane[0]) ? { mounted: true } : {}),
          targetInputs: lane.flatMap((add) => [
            { inputType: 'Number' as never, label: 'Spawns at', numberValue: add.spawnSec },
            { inputType: 'Number' as never, label: 'Dies at', numberValue: add.diesSec ?? opts.durationSec + 1 },
          ]),
        })),
      ],
    },
    simOptions: { iterations: opts.iterations, randomSeed: String(1 + (opts.firstIteration ?? 0)), ...(opts.allValues ? { saveAllValues: true } : {}) },
  };
}
