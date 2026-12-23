// WoW Forever's Shadow priest: Shadow Word: Pain, Devouring Plague (every priest's in Forever), Mind Blast, Forever's
// Shadow Word: Death, Starshards and Mind Flay, with Inner Focus and Dark Sacrifice for mana. WoWSims Forever's one
// rotation is in the spec's defaults (ui/specs/priest/dps/defaults.siml, a whole saved player), compiled by the built
// wowsimcli and extracted from player.rotation; it uses the race's own spells (Elune's Light, Eureka!, Shadowguard)
// when the race has them.
import type { PlayerFightRaw } from '../analysis/collect.ts';
import { talentRank } from '../data/talents.ts';
import type { SpecConfig } from './types.ts';

/** Offensive racials a priest can have: Troll, Gnome (Eureka!) and Night Elf (Elune's Light). */
const RACIALS = ['Berserking', 'Eureka!', "Elune's Light"];
const TRINKETS = ['Eye of the Beast', 'Analyzing Weaknesses', 'Ephemeral Power', 'Mind Quickening', 'Unstable Power', 'Essence of Sapphiron', 'Chromatic Infusion'];

export const priestShadow: SpecConfig = {
  key: 'priest-shadow',
  className: 'Priest',
  specName: 'Shadow',
  wcl: { classId: 7, specId: 3, actorType: 'Priest' },
  caster: true,
  activityLabel: 'Time casting',
  gapThresholdSec: 1,

  trackedCasts: [
    { name: 'Mind Blast', higherIsBetter: true },
    { name: 'Mind Flay', higherIsBetter: true },
    { name: 'Shadow Word: Pain', higherIsBetter: null },
    { name: 'Devouring Plague', higherIsBetter: null },
    { name: 'Shadow Word: Death', higherIsBetter: null },
    { name: 'Starshards', higherIsBetter: null },
    { name: 'Vampiric Embrace', higherIsBetter: null },
  ],
  efficiency: [],
  gcdAbilities: [
    'Shadow Word: Pain',
    'Devouring Plague',
    'Shadow Word: Death',
    'Vampiric Embrace',
    'Shadowform',
    'Power Word: Shield',
    'Mana Burn',
    'Dark Sacrifice',
    "Elune's Light",
    'Mind Blast',
  ],
  // One cast event at the start of each channel.
  channels: { 'Mind Flay': 3, Starshards: 6 },
  gcdSec: 1.5,
  cooldowns: ['Inner Focus', 'Dark Sacrifice', ...RACIALS, 'Restore Mana', ...TRINKETS],
  castLabels: { 'Restore Mana': 'Mana Potion' },
  uptimes: [],
  debuffUptimes: ['Shadow Word: Pain', 'Devouring Plague', 'Shadow Weaving'],
  expectedAbilities: [],
  // Spell hit rating from the gear, 10 per 1%, against 17% (a level 63 boss's spell miss; Forever has no 1% floor). Shadow Focus adds 1% per rank to Shadow.
  hit: { stat: 'gear', perPct: 10, capPct: 17, talents: [{ name: 'Shadow Focus', pctPerPoint: 1 }] },
  // The sim's build (defaults.siml), only when the log has no talent tree.
  talentPresets: [{ name: 'Standard', talents: '00530200103-3-50042201251312051' }],

  sim: {
    specField: 'dpsPriest',
    // Inner Fire is armor only in the sim; Shadowform starts up when the player has it (the rotation casts it anyway).
    specOptions: (raw: PlayerFightRaw) => ({
      options: {
        classOptions: {
          armor: raw.fight.buffs.some((b) => b.name === 'Inner Fire' && b.uptimePct > 0) ? 'InnerFire' : 'NoArmor',
          preShadowform: talentRank('Priest', raw.fight.talents, 'Shadowform') > 0,
        },
      },
    }),
    aplFile: 'priest-shadow.apl.json',
    // The player's own Shadow Weaving comes from their talents in the sim.
    selfProvided: ['Shadow Weaving'],
    notes: [
      'Talents come from the log; the rotation is WoWSims Forever’s Shadow APL: Shadow Word: Pain and Devouring Plague kept up, Mind Blast and Shadow Word: Death on cooldown, Starshards when it beats Mind Flay, Inner Focus with Mind Flay, and Mind Flay clipped after its third tick. Adds get Shadow Word: Pain, up to five targets.',
      'The sim casts no Vampiric Embrace (it heals, it adds no damage). Your race’s own spells (Elune’s Light, Eureka!, Shadowguard) are used when your race has them.',
    ],
    knockOn: 'mana and Shadow Weaving',
    distanceFromTarget: 20,
    defaultRace: { horde: 'RaceUndead', alliance: 'RaceHuman' },
  },
};
