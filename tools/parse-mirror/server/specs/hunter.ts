// WoW Forever's hunters: one sim spec (hunter), set apart by talents and by where the hunter stands. Warcraft Logs ranks
// Beast Mastery, Marksmanship and Survival separately, so each gets a module built from one base. WoWSims Forever has
// three playstyles, each its own rotation (ui/specs/hunter/dps/apls): the turret shoots from range (Aimed, Arcane and
// Sniper Shot, Summon Hawk), the weave walks in for a melee swing between Auto Shots (Raptor Strike, Mongoose Bite,
// Strider Kick), and the melee hunter stays in melee and only runs out for Serpent Sting. The playstyle and the
// rotation's "Use ..." toggles come from what the player cast, as the sim's own simple rotation sets them.
import type { PlayerFightRaw } from '../analysis/collect.ts';
import type { SimPlayerSetup } from '../sim/request.ts';
import { HUNTER_TRINKETS } from './trinkets.ts';
import { HUNTER_PROCS, MONGOOSE_BITE_ON_PREY } from './chanceProcs.ts';
import { castOften, type SpecConfig } from './types.ts';

const RAPID_FIRE = 3045;
const BESTIAL_WRATH = 19574;
/** Offensive and mana racials a hunter can have: Orc, Troll, Night Elf (Elune's Light) and High Order Skyborne. */
const RACIALS = ['Blood Fury', 'Berserking', "Elune's Light", 'Read Leyline'];
/** Melee attacks only a hunter in melee range uses (Wing Clip is also a kiting tool, so it doesn't count). */
const MELEE_ATTACKS = ['Raptor Strike', 'Mongoose Bite', 'Strider Kick'];

export type HunterPlaystyle = 'turret' | 'weave' | 'melee';

/**
 * Where the hunter stood, from their casts: melee attacks fewer than 3 a minute (a Raptor Strike while the boss stood on
 * them) is the turret; melee attacks with Auto Shots going on (8 or more a minute, a third of a turret's) is the weave;
 * melee attacks with Auto Shot only on the way in is melee.
 */
export function hunterPlaystyle(raw: Pick<PlayerFightRaw, 'fight'>): HunterPlaystyle {
  const casts = (name: string) => raw.fight.casts.find((c) => c.name === name)?.casts ?? 0;
  const minutes = Math.max(raw.fight.durationSec, 1) / 60;
  if (MELEE_ATTACKS.reduce((n, a) => n + casts(a), 0) / minutes < 3) return 'turret';
  return casts('Auto Shot') / minutes >= 8 ? 'weave' : 'melee';
}

const turretApl = (raw: Pick<PlayerFightRaw, 'fight'>) => (raw.fight.casts.some((c) => c.name === 'Summon Hawk') ? 'hunter-turret-hawk.apl.json' : 'hunter-turret.apl.json');

/**
 * The sim's rotation for the playstyle: the turret (with hawks first if they summoned them), the weave or the melee
 * rotation. A weaver weaves as often as they did in the log (missedWeaves).
 */
export function hunterAplFile(raw: Pick<PlayerFightRaw, 'fight'>): string {
  const style = hunterPlaystyle(raw);
  return style === 'melee' ? 'hunter-melee.apl.json' : style === 'weave' ? 'hunter-weave.apl.json' : turretApl(raw);
}

/**
 * The share of weave windows a weaver let go by, as the sim's missed_weaves takes it: each Auto Shot opens a window,
 * and a window taken is one melee swing (a white swing, or the Raptor Strike that takes its place). The top hunters
 * take a fifth to a third of them: a boss that moves, or no room by it, closes the rest. Two decimals.
 */
export function missedWeaves(raw: Pick<PlayerFightRaw, 'fight' | 'outcomes'>): number {
  const shots = raw.fight.casts.find((c) => c.name === 'Auto Shot')?.casts ?? 0;
  if (!shots) return 0;
  const swings = raw.outcomes.filter((o) => !o.pet && (o.name === 'Melee' || o.name === 'Raptor Strike')).reduce((s, o) => s + o.landed + o.avoided, 0);
  return Math.round((1 - Math.min(1, swings / shots)) * 100) / 100;
}

/** The hunter's spec options with missed_weaves set. */
const withMissedWeaves = (specOptions: unknown, missed: number) => {
  const o = specOptions as { options: { classOptions: Record<string, unknown> } };
  return { ...o, options: { ...o.options, classOptions: { ...o.options.classOptions, missedWeaves: missed } } };
};

/** A hunter's melee attacks in the damage table: white swings, the melee specials and Windfury on them. */
const WEAVE_DAMAGE = new Set(['Melee', ...MELEE_ATTACKS, 'Windfury Attack']);

/** DPS and share of the player's own damage from melee attacks, from the log. */
export function weaveDamage(raw: Pick<PlayerFightRaw, 'fight' | 'outcomes'>) {
  const own = raw.outcomes.filter((o) => !o.pet);
  const melee = own.filter((o) => WEAVE_DAMAGE.has(o.name)).reduce((s, o) => s + o.total, 0);
  const total = own.reduce((s, o) => s + o.total, 0);
  return { dps: melee / Math.max(raw.fight.durationSec, 1), pct: total ? (melee / total) * 100 : 0 };
}

/** A weaver who let this share of the windows go by or more gets the full weave as a what-if. */
const WEAVE_WHAT_IF_MISSED = 0.1;

/** For a weaver: every weave window taken, and no weaving at all (the turret), as what-ifs. */
export function hunterWhatIfs(raw: PlayerFightRaw) {
  if (hunterPlaystyle(raw) !== 'weave') return [];
  const weave = weaveDamage(raw);
  const missed = missedWeaves(raw);
  const taken = `${Math.round((1 - missed) * 100)}%`;
  return [
    ...(missed >= WEAVE_WHAT_IF_MISSED
      ? [
          {
            key: 'weave',
            label: 'Full melee weave',
            description: `A melee swing after every Auto Shot, which takes a boss that stands still and room by it. You swung after ${taken} of your Auto Shots, and your sim weaves as often; your melee attacks did ${Math.round(weave.dps)} DPS in the log (${weave.pct.toFixed(1)}% of your damage).`,
            setup: (s: SimPlayerSetup) => ({ ...s, specOptions: withMissedWeaves(s.specOptions, 0) }),
          },
        ]
      : []),
    {
      key: 'turret',
      label: 'No weaving',
      description: `Your setup shooting from range only, without walking in for melee swings. You swung after ${taken} of your Auto Shots.`,
      setup: (s: SimPlayerSetup) => ({ ...s, aplFile: turretApl(raw) }),
    },
  ];
}

/** The pet the sim gets: its family from the abilities it used, and how long it was attacking. None with no pet out. */
export function hunterPet(raw: Pick<PlayerFightRaw, 'fight' | 'hasPet'>) {
  const pet = raw.fight.pets?.find((p) => p.kind === 'pet');
  return {
    petType: pet?.family ?? (raw.hasPet ? 'Cat' : 'PetNone'),
    petUptime: pet?.uptimePct !== undefined ? Math.round(pet.uptimePct) / 100 : 1,
  };
}

const on = (yes: boolean) => ({ const: { val: yes ? 'true' : 'false' } });

const hunterBase = {
  className: 'Hunter',
  caster: false,
  activityLabel: 'GCD usage',
  gapThresholdSec: 2,
  petUptime: true,

  trackedCasts: [
    { name: 'Auto Shot', higherIsBetter: true },
    { name: 'Aimed Shot', higherIsBetter: null },
    { name: 'Arcane Shot', higherIsBetter: null },
    { name: 'Multi-Shot', higherIsBetter: null },
    { name: 'Sniper Shot', higherIsBetter: null },
    { name: 'Serpent Sting', higherIsBetter: null },
    { name: 'Summon Hawk', higherIsBetter: null },
    { name: 'Raptor Strike', higherIsBetter: null },
    { name: 'Mongoose Bite', higherIsBetter: null },
    { name: 'Strider Kick', higherIsBetter: null },
    { name: 'Immolation Trap', higherIsBetter: null },
  ],
  efficiency: [],
  // Instants on the GCD. Raptor Strike goes on the next swing, as Heroic Strike does; Aimed, Sniper and Multi-Shot
  // have a cast time.
  gcdAbilities: [
    'Arcane Shot',
    'Serpent Sting',
    "Hunter's Mark",
    'Summon Hawk',
    'Mongoose Bite',
    'Strider Kick',
    'Wing Clip',
    'Immolation Trap',
    'Explosive Trap',
    'Frost Trap',
    'Aspect of the Hawk',
    'Aspect of the Beast',
    'Aspect of the Monkey',
    'Intimidation',
  ],
  // Its wind-up takes no global cooldown: instants go off during it. A third of a turret's kill is Auto Shots winding up.
  autoAttacks: ['Auto Shot'],
  // Volley logs one cast for the whole channel.
  channels: { Volley: 6 },
  gcdSec: 1.5,
  cooldowns: ['Rapid Fire', 'Bestial Wrath', ...RACIALS, 'Frenzy Potion', 'Restore Mana', ...HUNTER_TRINKETS],
  castLabels: { 'Restore Mana': 'Mana Potion' },
  // Trueshot Aura gives only ranged attack power, so it's compared here rather than on the raid page.
  uptimes: ['Rapid Fire', 'Quick Shots', 'Quick Strikes', 'Strider Kick', 'Rapid Killing', 'Trueshot Aura'],
  debuffUptimes: ['Serpent Sting', "Hunter's Mark"],
  chanceProcs: HUNTER_PROCS,
  procSpells: [MONGOOSE_BITE_ON_PREY],
  expectedAbilities: [],
  // Hit rating from the gear, 10 per 1%, against 8% (a level 63 boss's miss on special attacks, ranged and melee alike).
  // Surefooted (Survival) adds 1% per rank.
  hit: { stat: 'gear', perPct: 10, capPct: 8, talents: [{ name: 'Surefooted', pctPerPoint: 1 }] },
} satisfies Partial<SpecConfig>;

const hunterSim: SpecConfig['sim'] = {
  specField: 'hunter',
  // Logs show neither ammo nor quiver: the sim's builds' Thorium Headed Arrow and Ancient Sinew Wrapped Lamina.
  specOptions: (raw: PlayerFightRaw) => ({
    options: {
      classOptions: {
        quiverBonus: 'AncientSinewWrappedLamina',
        ammo: 'ThoriumHeadedArrow',
        ...hunterPet(raw),
        // A weaver weaves as often as in the log.
        ...(hunterPlaystyle(raw) === 'weave' ? { missedWeaves: missedWeaves(raw) } : {}),
      },
    },
  }),
  aplFile: hunterAplFile,
  whatIfs: hunterWhatIfs,
  // The rotations' toggles, from what the player cast. Rapid Fire goes when it did in the log (timedCooldowns).
  aplVariables: (_gear, player) => ({
    // Aimed and Arcane Shot have a 6 s cooldown, Multi-Shot 10 s.
    'Use Aimed Shot': on(castOften(player, 'Aimed Shot', 2)),
    'Use Multi-Shot': on(castOften(player, 'Multi-Shot', 1.2)),
    'Use Arcane Shot': on(castOften(player, 'Arcane Shot', 2)),
    'Use Sniper Shot': on(castOften(player, 'Sniper Shot', 0.75)),
    'Use Summon Hawk': on(player.used.includes('Summon Hawk')),
  }),
  timedCooldowns: [
    { spellId: RAPID_FIRE, name: 'Rapid Fire' },
    { spellId: BESTIAL_WRATH, name: 'Bestial Wrath' },
  ],
  // The rotation keeps its own Hunter's Mark up.
  selfProvided: ["Hunter's Mark"],
  notes: [
    'Talents come from the log; the rotation is WoWSims Forever’s turret at range (with hawks first if you summoned them), its weave if you walked in for melee swings between Auto Shots, or its melee rotation if you stayed in melee. A weaver weaves as often as in the log: the share of Auto Shots followed by a melee swing (or Raptor Strike). Weavers get what-ifs for a swing after every Auto Shot and for no weaving at all.',
    'Aimed Shot, Arcane Shot, Multi-Shot, Sniper Shot and Summon Hawk are used only if they were part of your rotation: a cast or two doesn’t count. Rapid Fire and Bestial Wrath go when you first used them.',
    'Logs don’t show ammo or quiver: Thorium Headed Arrow and Ancient Sinew Wrapped Lamina are assumed, as in the sim’s builds. Your pet’s family comes from its abilities, and its uptime from how long it was attacking in the log.',
  ],
  knockOn: 'Quick Shots, Rapid Killing and mana',
  distanceFromTarget: 12,
  defaultRace: { horde: 'RaceOrc', alliance: 'RaceNightElf' },
};

// The sim's builds (ui/specs/hunter/dps/builds), only when the log has no talent tree.
const PRESETS = {
  bm: { name: 'BM', talents: '5320001505101251-00530502014' },
  mm: { name: 'MM', talents: '502-0053552501520051-5' },
  sv: { name: 'SV', talents: '3-00510503113-52225303000021004' },
  svWeave: { name: 'SV Weave', talents: '-00530501114-500230230050221051' },
  svMelee: { name: 'SV Melee', talents: '53200005001-005005-5002302300500221' },
};

export const hunterBeastMastery: SpecConfig = {
  ...hunterBase,
  key: 'hunter-beast-mastery',
  specName: 'BeastMastery',
  wcl: { classId: 3, specId: 1, actorType: 'Hunter' },
  talentPresets: [PRESETS.bm, PRESETS.mm, PRESETS.sv],
  sim: hunterSim,
};

export const hunterMarksmanship: SpecConfig = {
  ...hunterBase,
  key: 'hunter-marksmanship',
  specName: 'Marksmanship',
  wcl: { classId: 3, specId: 2, actorType: 'Hunter' },
  talentPresets: [PRESETS.mm, PRESETS.bm, PRESETS.sv],
  sim: hunterSim,
};

export const hunterSurvival: SpecConfig = {
  ...hunterBase,
  key: 'hunter-survival',
  specName: 'Survival',
  wcl: { classId: 3, specId: 3, actorType: 'Hunter' },
  talentPresets: [PRESETS.svMelee, PRESETS.svWeave, PRESETS.sv],
  sim: hunterSim,
};
