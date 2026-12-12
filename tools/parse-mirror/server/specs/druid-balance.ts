// WoW Forever's Balance druid: Wrath and Starfire tied together by Forever's Eclipse (each Wrath stores charges that cut
// the cast time of the next Starfires), Moonfire and Insect Swarm kept up, Nature's Grace and Moonkin Form. WoWSims
// Forever's one rotation is in the spec's defaults (ui/specs/druid/balance/defaults.siml, a whole saved player),
// compiled by the built wowsimcli and extracted from player.rotation; it opens with Read Leyline when the race has it.
import type { PlayerFightRaw } from '../analysis/collect.ts';
import type { SpecConfig } from './types.ts';

const INNERVATE = 29166;
/** Offensive and mana racials a druid can have: Night Elf (Elune's Light) and High Order Skyborne (Read Leyline). */
const RACIALS = ["Elune's Light", 'Read Leyline'];
const TRINKETS = ['Eye of the Beast', 'Analyzing Weaknesses', 'Ephemeral Power', 'Mind Quickening', 'Unstable Power', 'Essence of Sapphiron', 'Chromatic Infusion'];

/**
 * Where the player's Innervate went: themselves, another player (a healer; with Dreamstate a share comes back to the
 * druid) or nowhere (never cast).
 */
export function innervateUse(raw: Pick<PlayerFightRaw, 'fight' | 'ownAuras'>): 'self' | 'other' | 'none' {
  if (raw.ownAuras.includes('Innervate')) return 'self';
  return raw.fight.casts.some((c) => c.name === 'Innervate') ? 'other' : 'none';
}

export const druidBalance: SpecConfig = {
  key: 'druid-balance',
  className: 'Druid',
  specName: 'Balance',
  wcl: { classId: 2, specId: 1, actorType: 'Druid' },
  caster: true,
  activityLabel: 'Time casting',
  gapThresholdSec: 1,

  trackedCasts: [
    { name: 'Starfire', higherIsBetter: true },
    { name: 'Wrath', higherIsBetter: true },
    { name: 'Moonfire', higherIsBetter: null },
    { name: 'Insect Swarm', higherIsBetter: null },
    { name: 'Hurricane', higherIsBetter: null },
    { name: 'Faerie Fire', higherIsBetter: null },
  ],
  efficiency: [],
  // Instants on the GCD, and Starfire made instant by Eclipse charges, which then logs only a cast.
  gcdAbilities: [
    'Moonfire',
    'Insect Swarm',
    'Faerie Fire',
    'Innervate',
    'Barkskin',
    'Moonkin Form',
    "Elune's Light",
    'Starfire',
    'Wrath',
  ],
  // One cast event at the start of the channel.
  channels: { Hurricane: 10 },
  gcdSec: 1.5,
  cooldowns: ['Innervate', ...RACIALS, 'Restore Mana', ...TRINKETS],
  castLabels: { 'Restore Mana': 'Mana Potion' },
  // Not Moonkin Form: a form taken before the pull is in neither the buff table nor combatant info in WoW Forever logs.
  uptimes: ['Eclipse', "Nature's Grace"],
  debuffUptimes: ['Moonfire', 'Insect Swarm', 'Faerie Fire'],
  expectedAbilities: [],
  // Spell hit rating from the gear, 10 per 1%, against 17% (a level 63 boss's spell miss; Forever has no 1% floor).
  // Nature's Reach adds 2% per rank.
  hit: { stat: 'gear', perPct: 10, capPct: 17, talents: [{ name: "Nature's Reach", pctPerPoint: 2 }] },
  // The sim's build (defaults.siml), only when the log has no talent tree.
  talentPresets: [{ name: 'Moonkin', talents: '5532220115001321--5553' }],

  sim: {
    specField: 'balanceDruid',
    // Innervate goes where it went in the log: no target is the druid, one given away goes to a target dummy (raid
    // slot 1), so only Dreamstate's share comes back.
    specOptions: (raw: PlayerFightRaw) => ({
      options: { classOptions: innervateUse(raw) === 'other' ? { innervateTarget: { type: 'Player', index: 1 } } : {} },
    }),
    targetDummies: (raw: PlayerFightRaw) => (innervateUse(raw) === 'other' ? 1 : 0),
    aplFile: 'druid-balance.apl.json',
    // Innervate only if they cast it; their own buff (or Dreamstate's share) is then left out of the raid buffs.
    onlyIfCast: [{ spellId: INNERVATE, name: 'Innervate' }],
    selfProvidedIfCast: { Innervate: 'Innervate' },
    notes: [
      'Talents come from the log; the rotation is WoWSims Forever’s Balance APL: Moonfire and Insect Swarm kept up, Starfire while Eclipse has charges, Wrath otherwise, and Hurricane only on five or more targets.',
      'Innervate is cast below 40% mana only if you cast it in the log: on yourself if you did, otherwise on someone else, so you get only Dreamstate’s share. Read Leyline opens the fight when your race has it.',
    ],
    knockOn: 'Eclipse charges, Nature’s Grace and mana',
    distanceFromTarget: 20,
    defaultRace: { horde: 'RaceTauren', alliance: 'RaceNightElf' },
  },
};
