// WoW Forever's warlocks: Affliction, Demonology and Destruction share one class and one sim spec (warlock, with the
// demon out, the demon sacrificed, the armor and the assigned curse as options). Forever turns Agony and Doom into
// Banes, cast beside the curse a warlock is assigned (Elements, Recklessness or Weakness), and adds Wrack (Affliction),
// Demonic Brand and Decimation (Searing Pain and Soul Fire Demonology), Incinerate and Bane of Havoc. WoWSims Forever's
// rotations live in saved builds (ui/specs/warlock/dps/builds, player.rotation): Affliction with Wrack, Demonology with
// Fire Brand (Searing Pain) or Shadow Brand (Shadow Bolt), and Destruction. SM/Ruin's was dropped in 1.0.119; its last
// version is data/rotations/warlock-sm-ruin.apl.json. The sim's UI picks one from its "simple" rotation; this picks it
// from the talents and what the player cast.
import type { PlayerFightRaw } from '../analysis/collect.ts';
import { detectConsumes } from '../data/consumes.ts';
import { loadJson, spellName } from '../data/db.ts';
import { INFERNO, INFERNO_ID, withPrepullInfernal } from '../analysis/infernal.ts';
import { playerLogEvents } from '../analysis/longBuffs.ts';
import { talentRank } from '../data/talents.ts';
import type { SimPlayerSetup } from '../sim/request.ts';
import type { WclEvent } from '../wcl/types.ts';
import type { PlayerFight } from '../../shared/types.ts';
import { CASTER_TRINKETS } from './trinkets.ts';
import { castOften, type AplListItem, type AplRotation, type PlayerUse, type SpecConfig } from './types.ts';

/** Offensive racials a warlock can have: Orc, Troll, Gnome (Eureka!) and Night Elf (Elune's Light). */
const RACIALS = ['Blood Fury', 'Berserking', 'Eureka!', "Elune's Light"];

/** Points per talent tree (Affliction, Demonology, Destruction), from the dash-separated talent string. */
const treePoints = (talents: string) => [0, 1, 2].map((i) => [...(talents.split('-')[i] ?? '')].reduce((s, d) => s + Number(d), 0));

/** The WoWSims build rotation for a player: by their deepest tree, then Wrack, or Searing Pain against Shadow Bolt. */
export function warlockAplFile(raw: Pick<PlayerFightRaw, 'fight'>): string {
  const casts = (name: string) => raw.fight.casts.find((c) => c.name === name)?.casts ?? 0;
  const [affliction, demonology, destruction] = treePoints(raw.fight.talents);
  if (destruction > affliction && destruction > demonology) return 'warlock-destro.apl.json';
  if (demonology > affliction) return casts('Shadow Bolt') > casts('Searing Pain') ? 'warlock-demo-shadow-brand.apl.json' : 'warlock-demo-fire-brand.apl.json';
  return talentRank('Warlock', raw.fight.talents, 'Wrack') > 0 ? 'warlock-aff-wrack.apl.json' : 'warlock-sm-ruin.apl.json';
}

const DEMONS = ['Imp', 'Voidwalker', 'Succubus', 'Felhunter'] as const;
type Demon = (typeof DEMONS)[number];
/**
 * Demonic Sacrifice's buff per demon sacrificed (sim/warlock/talents_demonology.go): the Imp's raises shadow damage
 * 15%, the Succubus's fire damage 15%; the Felhunter's and Voidwalker's give health and mana back.
 */
const SACRIFICES: Record<number, { demon: Demon; buff: string; school?: 'shadow' | 'fire' }> = {
  18789: { demon: 'Imp', buff: 'Burning Shadow', school: 'shadow' },
  18790: { demon: 'Felhunter', buff: 'Fel Stamina' },
  18791: { demon: 'Succubus', buff: 'Touch of Fire', school: 'fire' },
  18792: { demon: 'Voidwalker', buff: 'Fel Energy' },
};
/**
 * The demon each of the sim's builds sacrifices (ui/specs/warlock/dps/builds): the Imp for Affliction and Shadow Brand,
 * the Succubus for Fire Brand. SM/Ruin and Destruction don't take the talent; with it, the one for their school.
 */
const BUILD_SACRIFICE: Record<string, Demon> = {
  'warlock-aff-wrack.apl.json': 'Imp',
  'warlock-demo-shadow-brand.apl.json': 'Imp',
  'warlock-demo-fire-brand.apl.json': 'Succubus',
  'warlock-sm-ruin.apl.json': 'Imp',
  'warlock-destro.apl.json': 'Succubus',
};
/** The DoTs whose ticks show a sacrifice of each school: fixed sizes, so the 15% shows from one kill to the next. */
const SACRIFICE_DOTS = { shadow: ['Corruption', 'Bane of Agony', 'Wrack', 'Siphon Life'], fire: ['Immolate'] };
/** Ticks at this share of the player's usual ones (%) are a missing sacrifice: 1/1.15 is 87%. */
const MISSING_TICK_PCT = { min: 84, max: 90 };

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/**
 * The player's DoT ticks on one fight as a share (%) of their usual ticks on the report's other boss fights: per DoT,
 * the median normal tick (no crits, resists or absorbs) against the upper quartile of the other fights' medians, and
 * the median of those over the DoTs. `setups`: per fight, the player's consumables at the pull; only fights with the same ones are compared
 * (an elixir of Shadow Power moves the ticks too). Undefined without another fight to compare with.
 */
export function sacrificeTickPct(
  events: WclEvent[],
  fights: { id: number; boss?: number; start_time: number; end_time: number }[],
  fightId: number,
  dots: string[],
  setups?: Map<number, string>,
) {
  const same = (id: number) => !setups || (setups.has(id) && setups.get(id) === setups.get(fightId));
  const bossFights = fights.filter((f) => f.boss && (f.id === fightId || same(f.id)));
  const fightOf = (t: number) => bossFights.find((f) => t >= f.start_time && t <= f.end_time)?.id;
  const ratios: number[] = [];
  let compared = 0;
  for (const dot of dots) {
    const byFight = new Map<number, number[]>();
    for (const e of events) {
      if (e.type !== 'damage' || !e.tick || e.ability?.name !== dot || e.hitType !== 1 || e.resisted || e.absorbed || typeof e.amount !== 'number') continue;
      const id = fightOf(e.timestamp);
      if (id === undefined) continue;
      const ticks = byFight.get(id) ?? [];
      ticks.push(Number(e.unmitigatedAmount ?? e.amount));
      byFight.set(id, ticks);
    }
    const medians = new Map([...byFight].filter(([, xs]) => xs.length >= 4).map(([id, xs]) => [id, median(xs)]));
    const own = medians.get(fightId);
    const others = [...medians].filter(([id]) => id !== fightId).map(([, m]) => m);
    if (own === undefined || !others.length) continue;
    // The others' upper quartile: their usual level with the sacrifice up, which one fight with an odd buff can't move.
    const sorted = [...others].sort((a, b) => a - b);
    const reference = sorted[Math.floor((sorted.length - 1) * 0.75)];
    ratios.push(Math.min(100, (own / reference) * 100));
    compared = Math.max(compared, others.length);
  }
  return ratios.length ? { pct: Math.round(median(ratios) * 10) / 10, fights: compared } : undefined;
}

/** The demon that fought for them: one that did no damage may be an Imp phase-shifted for Blood Pact. */
const demonOut = (fight: Pick<PlayerFight, 'pets'>) => {
  const summons = (fight.pets ?? []).filter((p) => p.kind === 'pet' && p.damage > 0).map((p) => p.summon ?? '');
  return DEMONS.find((d) => summons.includes(`Summon ${d}`));
};
/** A demon fought for them and they lack Demonic Pact, so none was sacrificed: summoning one ends the bonus. */
const keptDemon = (fight: Pick<PlayerFight, 'pets' | 'talents'>) => !!demonOut(fight) && talentRank('Warlock', fight.talents, 'Demonic Pact') <= 0;

/**
 * Demonic Sacrifice on a kill. WoW Forever's log rarely shows its buff: the sacrifice before the pull is never logged,
 * only its removal at a death, so Warcraft Logs' table has it on a kill only when it ended there. With the talent, a
 * kill without the buff counts as the sim build's sacrifice, unless the player's DoTs ticked about 1/1.15 of their usual
 * ticks on the report's other boss fights with the same consumables: then it wasn't up. One request: plain hits of two
 * DoTs they cast on the kill, over the report's boss fights, which stays under Warcraft Logs' 5,000 events a page.
 */
export async function demonicSacrificeOf(ctx: Parameters<NonNullable<SpecConfig['fightExtras']>>[0]): Promise<Partial<PlayerFight>> {
  const { fight } = ctx;
  if (talentRank('Warlock', fight.talents, 'Demonic Sacrifice') <= 0) return {};
  const seen = fight.buffs.find((b) => SACRIFICES[b.id] && b.uptimePct > 0);
  if (seen) return { demonicSacrifice: { demon: SACRIFICES[seen.id].demon, buff: SACRIFICES[seen.id].buff, state: 'log' } };
  if (keptDemon(fight)) return {};
  const demon = BUILD_SACRIFICE[warlockAplFile({ fight } as Pick<PlayerFightRaw, 'fight'>)] ?? 'Imp';
  const sacrifice = Object.values(SACRIFICES).find((s) => s.demon === demon)!;
  const all = SACRIFICE_DOTS[sacrifice.school ?? 'shadow'];
  const used = all.filter((d) => fight.casts.some((c) => c.name === d));
  const dots = (used.length ? used : all).slice(0, 2);
  const reportEnd = Math.max(0, ...ctx.fights.fights.map((f) => f.end_time));
  const who = `source.name="${ctx.actorName.replace(/"/g, '\\"')}"`;
  const [events, infos] = await Promise.all([
    ctx.client.events('damage-done', ctx.report, 0, reportEnd, { filter: `encounterid > 0 and ${who} and ability.name in (${dots.map((d) => `"${d}"`).join(', ')}) and hitType = 1` }).catch(() => [] as WclEvent[]),
    playerLogEvents(ctx.client, ctx.report, ctx.fights, ctx.actorName, ctx.fights.fights.find((f) => f.id === ctx.fightId)?.boss ?? 0)
      .then((all) => all.filter((e) => e.type === 'combatantinfo'))
      .catch(() => [] as WclEvent[]),
  ]);
  const tick = sacrificeTickPct(events, ctx.fights.fights, ctx.fightId, dots, consumableSetups(infos as unknown as SetupInfo[]));
  const missing = !!tick && tick.pct >= MISSING_TICK_PCT.min && tick.pct <= MISSING_TICK_PCT.max;
  return { demonicSacrifice: { demon, buff: sacrifice.buff, state: missing ? 'missing' : 'assumed', ...(tick ? { tickPct: tick.pct, comparedFights: tick.fights } : {}) } };
}

type SetupInfo = { timestamp: number; fight?: number; auras?: { ability: number; name?: string }[] };
/** Per fight, the player's flask, elixirs and food at the pull (their combatant info), as one string. */
function consumableSetups(infos: SetupInfo[]) {
  const out = new Map<number, string>();
  for (const i of infos) {
    if (i.fight === undefined || out.has(i.fight)) continue;
    // By the spell's name: Warcraft Logs sends some auras' names as null now.
    const found = detectConsumes({ buffs: (i.auras ?? []).map((a) => ({ id: a.ability, name: spellName(a.ability, a.name ?? '') })), casts: [] }).list;
    out.set(i.fight, found.map((c) => c.name).sort().join('|'));
  }
  return out;
}

/** Your setup with the sim build's sacrifice, when the kill shows it missing. */
export function warlockWhatIfs(raw: PlayerFightRaw) {
  const sac = raw.fight.demonicSacrifice;
  if (sac?.state !== 'missing') return [];
  return [
    {
      key: 'sacrifice',
      label: 'With Demonic Sacrifice',
      description: `Your setup with your ${sac.demon} sacrificed before the pull (${sac.buff}, 15% more ${sac.demon === 'Imp' ? 'shadow' : 'fire'} damage), as the sim's build does.`,
      setup: (s: SimPlayerSetup) => {
        const options = s.specOptions as { options: { classOptions: Record<string, unknown> } };
        const classOptions: Record<string, unknown> = { ...options.options.classOptions, sacrificedDemon: sac.demon };
        // Without Demonic Pact the sacrificed demon is gone; a demon out that isn't it stays only with the pact.
        if (classOptions.summon === sac.demon || talentRank('Warlock', raw.fight.talents, 'Demonic Pact') <= 0) classOptions.summon = 'NoSummon';
        return { ...s, specOptions: { ...options, options: { ...options.options, classOptions } } };
      },
    },
  ];
}

/** The assigned curse, as WoWSims' CurseOptions, from the curse the player cast; NoCurse if none. */
export function curseOf(raw: Pick<PlayerFightRaw, 'fight'>): string {
  const cast = (name: string) => raw.fight.casts.some((c) => c.name === name);
  if (cast('Curse of the Elements')) return 'Elements';
  if (cast('Curse of Recklessness')) return 'Recklessness';
  if (cast('Curse of Weakness')) return 'Weakness';
  return 'NoCurse';
}

/**
 * The demon out and the demon sacrificed (from Demonic Sacrifice's buff), as WoWSims' Summon. Only a demon that did
 * damage counts as out: an Imp kept phase-shifted for Blood Pact is in the log's pet list but doesn't attack.
 */
export function demonsOf(raw: Pick<PlayerFightRaw, 'fight'>): { summon: string; sacrificedDemon: string } {
  const summon = demonOut(raw.fight);
  const sac = raw.fight.demonicSacrifice;
  // Saved analyses from before demonicSacrifice: the buff, if the log has it.
  const fromBuff = raw.fight.buffs.find((b) => SACRIFICES[b.id] && b.uptimePct > 0);
  const sacrificed = sac ? (sac.state === 'missing' || (sac.state === 'assumed' && keptDemon(raw.fight)) ? undefined : sac.demon) : fromBuff && SACRIFICES[fromBuff.id].demon;
  return { summon: summon ?? 'NoSummon', sacrificedDemon: sacrificed ?? 'NoSummon' };
}

const SPELLS = [
  'Shadow Bolt',
  'Searing Pain',
  'Soul Fire',
  'Immolate',
  'Incinerate',
  'Conflagrate',
  'Shadowburn',
  'Corruption',
  'Wrack',
  'Siphon Life',
  'Bane of Agony',
  'Bane of Doom',
  'Bane of Havoc',
  'Death Coil',
];
const tracked = (main: string[]) => [
  ...main.map((name) => ({ name, higherIsBetter: true })),
  ...SPELLS.filter((s) => !main.includes(s)).map((name) => ({ name, higherIsBetter: null })),
  { name: 'Life Tap', higherIsBetter: null },
];

/** Affliction casts Shadow Bolt on Nightfall's Shadow Trance, and one to open with. 4.7% of the ticks gave it in the logs (49 of 1,039), 4% by the talent. */
const SHADOW_TRANCE = { spell: 'Shadow Bolt', name: 'Shadow Trance', aura: 17941, fedBy: ['Corruption', 'Wrack', 'Drain Life', 'Drain Soul'], instead: ['Wrack', 'Drain Life', 'Drain Soul'], ticks: { talent: 'Nightfall' } };

const warlockBase = {
  className: 'Warlock',
  procSpells: [SHADOW_TRANCE],
  fightExtras: async (ctx: Parameters<NonNullable<SpecConfig['fightExtras']>>[0]) => ({ ...(await demonicSacrificeOf(ctx)), cooldowns: withPrepullInfernal(ctx.fight) }),
  caster: true,
  activityLabel: 'Time casting',
  gapThresholdSec: 1,
  efficiency: [],
  // Instants on the GCD, and cast-time spells made instant (Shadow Trance, Decimation) that then log only a cast.
  gcdAbilities: [
    'Corruption',
    'Bane of Agony',
    'Bane of Doom',
    'Bane of Havoc',
    'Curse of the Elements',
    'Curse of Recklessness',
    'Curse of Weakness',
    'Siphon Life',
    'Wrack',
    'Life Tap',
    'Death Coil',
    'Shadowburn',
    'Conflagrate',
    'Fear',
    'Shadow Ward',
    'Shadow Bolt',
    'Soul Fire',
    'Searing Pain',
    'Immolate',
    'Incinerate',
  ],
  channels: { 'Drain Life': 5, 'Drain Mana': 5, 'Drain Soul': 15, Hellfire: 15, 'Rain of Fire': 8, Wrack: 6 },
  gcdSec: 1.5,
  castLabels: { 'Restore Mana': 'Mana Potion' },
  expectedAbilities: [],
  petUptime: true,
  // Spell hit rating from the gear, 10 per 1%, against 17% (a level 63 boss's spell miss; Forever has no 1% floor). Suppression adds 1% per rank to all spells.
  hit: { stat: 'gear', perPct: 10, capPct: 17, talents: [{ name: 'Suppression', pctPerPoint: 1 }] },
  // The sim's builds (ui/specs/warlock/dps/builds), only when the log has no talent tree.
  talentPresets: [
    { name: 'Aff (Wrack)', talents: '25500020135201351-0050203001-05' },
    { name: 'SM/Ruin', talents: '2550002013520105--0550205003' },
    { name: 'Demo (Fire Brand)', talents: '011-0305003201220301351-0050055003' },
    { name: 'Demo (Shadow Brand)', talents: '011-0005003231220301351-0550005003' },
    { name: 'Destro', talents: '2550002013--0050355103101351' },
  ],
} satisfies Partial<SpecConfig>;

const HELLFIRE = 11684;
const HELLFIRE_RANGE = 'in 5y range of 3T';
const LIFE_TAP = 11689;
const castsHellfire = (item: AplListItem) => item.action.castSpell?.spellId.spellId === HELLFIRE;
const condition = (item: AplListItem) => JSON.stringify(item.action.condition ?? null);
const SEVERAL_TARGETS = '{"op":"OpGt","lhs":{"numberTargets":{}},"rhs":{"const":{"val":"1"}}}';
const ONE_TARGET = '{"cmp":{"op":"OpEq","lhs":{"numberTargets":{}},"rhs":{"const":{"val":"1"}}}}';

/**
 * Warlocks on adds, from the log. Hellfire (sim/warlock/hellfire.go) burns every enemy within reach each second, and
 * the warlock too.
 * - Hellfire only for a warlock who cast it. Without it, the rotation's Hellfire and its step into melee range go.
 * - Affliction with Wrack keeps its DoTs on the boss, and Corruption and Bane of Agony on as many adds as the warlock did in the
 *   log (Old Gloomlurker's Foglurkers: one or two, for a quarter of the top players' damage). Its multi-target logic curses and DoTs every target, which is
 *   built for several bosses and loses on short-lived adds (805 to 612 DPS on Bandalar's Treants).
 * - With Hellfire in the log, Affliction gets the Destruction rotation's own Hellfire: step in and channel it while
 *   three targets are within 5 yards. As players do when a wave comes, it goes ahead of the DoTs and cuts a Wrack
 *   channel short. On Bandalar that put 67% of the sim's damage on the boss, as in the log (68%). Placed at the filler,
 *   a running Wrack held it back to half the log's Hellfires, and SM/Ruin, which DoTs every target, never got to it.
 * - Out of mana for the next one (1,300), it Life Taps. The rotation only does under 6% mana, and until then started a Wrack
 *   and cut it short every 1.5 seconds: a third of the log's Hellfire hits on the Council of Thorns, where adds are up all fight.
 */
const ADD_DOTS = [
  { name: 'Bane of Agony', spellId: 11713, tickSec: 2 },
  { name: 'Corruption', spellId: 11672, tickSec: 3 },
];

export function warlockAdds(apl: AplRotation, player: PlayerUse, aplFile: string) {
  const hellfire = castOften(player, 'Hellfire');
  if (aplFile === 'warlock-aff-wrack.apl.json') {
    for (const item of apl.priorityList) {
      if (condition(item).includes(SEVERAL_TARGETS)) item.hide = true;
      else if (condition(item) === ONE_TARGET) delete item.action.condition;
    }
    const curses = apl.groups?.find((g) => g.name === 'Single/Multi Target Curse Logic');
    if (curses) curses.actions = curses.actions.filter((a) => !JSON.stringify(a).includes('"changeTarget"'));
    // The boss's own DoTs come first; these then find it dotted and go to the adds.
    const onBoss = apl.priorityList.findIndex((i) => JSON.stringify(i.action.groupReference ?? '').includes('Single Target DoT Logic'));
    const onAdds = ADD_DOTS.flatMap(({ name, spellId, tickSec }): AplListItem[] => {
      const adds = Math.round((player.addTicks?.[name] ?? 0) * tickSec);
      return adds ? [{ action: { condition: JSON.parse(`{"cmp":${SEVERAL_TARGETS}}`), strictMultidot: { spellId: { spellId, rank: 6 }, maxDots: adds + 1, maxOverlap: { const: { val: '0ms' } } } } }] : [];
    });
    if (onBoss >= 0) apl.priorityList.splice(onBoss + 1, 0, ...onAdds);
  }
  if (!hellfire) {
    for (const item of apl.priorityList) if (castsHellfire(item) || 'move' in item.action) item.hide = true;
    return;
  }
  const tap: AplListItem = { action: { condition: { variableRef: { name: HELLFIRE_RANGE } }, castSpell: { spellId: { spellId: LIFE_TAP, rank: 6 } as { spellId: number } } } };
  const has = apl.priorityList.findIndex((i) => !i.hide && castsHellfire(i));
  if (has >= 0) {
    apl.priorityList.splice(has + 1, 0, tap);
    return;
  }
  const destro = loadJson<AplRotation>('warlock-destro.apl.json');
  const range = destro.valueVariables?.find((v) => v.name === HELLFIRE_RANGE);
  const stepIn = destro.priorityList.find((i) => 'move' in i.action);
  const hellfireCast = destro.priorityList.find(castsHellfire);
  if (!range || !stepIn || !hellfireCast) throw new Error('WoWSims’ Destruction rotation no longer has its Hellfire: check warlockAdds');
  if (!apl.valueVariables?.some((v) => v.name === HELLFIRE_RANGE)) (apl.valueVariables ??= []).push(structuredClone(range));
  const dots = apl.priorityList.findIndex((i) => !i.hide && ('strictMultidot' in i.action || JSON.stringify(i.action.groupReference ?? '').includes('DoT Logic')));
  const filler = apl.priorityList.findIndex((i) => !i.hide && !i.action.condition && (i.action.castSpell || i.action.channelSpell));
  const at = dots >= 0 ? dots : filler >= 0 ? filler : apl.priorityList.length;
  apl.priorityList.splice(at, 0, structuredClone(stepIn), structuredClone(hellfireCast), tap);
  for (const item of apl.priorityList) {
    const channel = item.action.channelSpell as { interruptIf?: unknown } | undefined;
    if (channel) channel.interruptIf = channel.interruptIf ? { or: { vals: [channel.interruptIf, { variableRef: { name: HELLFIRE_RANGE } }] } } : { variableRef: { name: HELLFIRE_RANGE } };
  }
}

const warlockSim = {
  specField: 'warlock',
  specOptions: (raw: PlayerFightRaw) => ({
    options: {
      classOptions: {
        ...demonsOf(raw),
        armor: raw.fight.buffs.some((b) => b.name === 'Demon Armor' && b.uptimePct > 0) ? 'DemonArmor' : 'NoArmor',
        curseOptions: curseOf(raw),
        // Unknown from the log; the sim's default, a full Felcloth Bag.
        soulShards: 32,
      },
    },
  }),
  aplFile: warlockAplFile,
  aplRewrite: warlockAdds,
  whatIfs: warlockWhatIfs,
  // The Infernal comes when the warlock summoned theirs, or not at all: it costs all their base mana and has a 1-hour cooldown the raid plans around.
  // One from before the pull goes at -10 s, clear of the rotation's own casts before it.
  timedCooldowns: [{ spellId: INFERNO_ID, name: INFERNO, castSec: 2, prepullSec: 10, onlyIfUsed: true }],
  // The rotation keeps the assigned curse up itself, and Improved Shadow Bolt's Shadow Vulnerability.
  selfProvided: ['Curse of the Elements', 'Curse of Recklessness', 'Curse of Weakness', 'Shadow Vulnerability'],
  notes: [
    'Talents come from the log; the rotation is one of WoWSims Forever’s five warlock builds, picked from them: Affliction with Wrack (or SM/Ruin without it), Demonology with Searing Pain (Fire Brand) or Shadow Bolt (Shadow Brand), or Destruction.',
    'Your demon, Demon Armor and the curse you kept up (Elements, Recklessness or Weakness) come from the log. Bane of Doom is cast only when the fight lasts long enough for it to tick.',
    'Demonic Sacrifice: WoW Forever’s log almost never shows its buff, so with the talent you’re simmed with the sim build’s sacrifice (the Imp for Affliction and Shadow Brand, the Succubus for Fire Brand), unless your DoT ticks on the kill were about 13% smaller than on your other boss fights in the log with the same consumables: then it wasn’t up.',
    'Your Infernal comes when you summoned it in the log, or 10 seconds before the pull when it was out from the start. Without one, what it’s worth is measured from the logs of the players you’re compared with.',
  ],
  knockOn: 'Decimation and mana',
  distanceFromTarget: 20,
  defaultRace: { horde: 'RaceOrc', alliance: 'RaceHuman' },
} satisfies Partial<SpecConfig['sim']>;

export const warlockAffliction: SpecConfig = {
  ...warlockBase,
  key: 'warlock-affliction',
  specName: 'Affliction',
  wcl: { classId: 10, specId: 1, actorType: 'Warlock' },
  trackedCasts: tracked(['Wrack', 'Corruption', 'Bane of Agony']),
  cooldowns: ['Amplify Curse', INFERNO, ...RACIALS, 'Restore Mana', ...CASTER_TRINKETS],
  // No Shadow Trance: its uptime is how many procs came and how long they waited. The luck part counts them (procSpells).
  uptimes: [],
  debuffUptimes: ['Corruption', 'Bane of Agony', 'Siphon Life'],
  sim: { ...warlockSim },
};

export const warlockDemonology: SpecConfig = {
  ...warlockBase,
  key: 'warlock-demonology',
  specName: 'Demonology',
  wcl: { classId: 10, specId: 2, actorType: 'Warlock' },
  trackedCasts: tracked(['Searing Pain', 'Soul Fire']),
  cooldowns: [INFERNO, ...RACIALS, 'Restore Mana', ...CASTER_TRINKETS],
  uptimes: ['Decimation'],
  debuffUptimes: ['Immolate', 'Bane of Agony', 'Demonic Brand'],
  sim: { ...warlockSim },
};

export const warlockDestruction: SpecConfig = {
  ...warlockBase,
  key: 'warlock-destruction',
  specName: 'Destruction',
  wcl: { classId: 10, specId: 3, actorType: 'Warlock' },
  trackedCasts: tracked(['Conflagrate', 'Incinerate', 'Immolate']),
  cooldowns: [INFERNO, ...RACIALS, 'Restore Mana', ...CASTER_TRINKETS],
  uptimes: [],
  debuffUptimes: ['Immolate', 'Bane of Agony'],
  sim: { ...warlockSim },
};
