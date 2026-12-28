// Tank specs in the DPS spec format, for the tank sims only (they aren't DPS specs a visitor can
// analyze). This lets the tank sims reuse the DPS fight collector (gear, race, talents, raid
// buffs) and request builder. Talents, options and rotations are WoWSims' own tank presets.
// All three run on WoWSims Forever.
import { SUNDER_ARMOR } from '../analysis/debuffCasts.ts';
import { tankSpecs } from './tanks.ts';
import type { SpecConfig } from './types.ts';
import { DEATH_WISH, RECKLESSNESS, RETALIATION_TIMED, warriorBase, warriorOptions } from './warrior.ts';

// The prot paladin rotation's seals and Templar's Bulwark (talent).
const SEAL_OF_FURY = 20423;
const SEAL_OF_RIGHTEOUSNESS = 20293;
const TEMPLARS_BULWARK = 1311015;
// The bear's situational cooldowns.
const BARKSKIN = 22812;
const FRENZIED_REGENERATION = 22842;

const gcdOf = (className: string) => tankSpecs.find((t) => t.className === className)!.gcd;

const tankSim = (spec: Omit<SpecConfig, 'caster' | 'activityLabel' | 'gapThresholdSec' | 'trackedCasts' | 'efficiency' | 'castLabels' | 'uptimes' | 'expectedAbilities' | 'gcdSec' | 'tankOpener'>): SpecConfig => ({
  caster: false,
  activityLabel: 'GCD usage',
  gapThresholdSec: 3,
  trackedCasts: [],
  efficiency: [],
  castLabels: {},
  uptimes: [],
  expectedAbilities: [],
  gcdSec: 1.5,
  tankOpener: true,
  ...spec,
});

export const tankSimSpecs: Record<string, SpecConfig> = {
  Warrior: tankSim({
    key: 'warrior-protection',
    className: 'Warrior',
    specName: 'Protection',
    wcl: { classId: 11, specId: 3, actorType: 'Warrior' },
    gcdAbilities: gcdOf('Warrior'),
    cooldowns: ['Shield Wall', 'Last Stand', 'Shield Block', 'Bloodrage', 'Retaliation', 'Recklessness', 'Death Wish'],
    rageFromDamageTaken: true,
    tankDebuffs: [
      SUNDER_ARMOR,
      { id: 11581, name: 'Thunder Clap' },
      { id: 11556, name: 'Demoralizing Shout' },
    ],
    // The DPS warriors' hit: gear hit rating against the weapon-skill miss table.
    hit: warriorBase.hit,
    // The sim's builds (ui/specs/warrior/protection/presets.ts), only when the log has no talent tree.
    talentPresets: [
      { name: 'Offensive', talents: '103-0505000500-050032120331021351' },
      { name: 'Balanced', talents: '04-05050005-050530120301021351' },
    ],
    sim: {
      specField: 'protectionWarrior',
      // Battle Shout and its rank from their casts, as for the DPS warriors. No starting rage: the rotation's pre-pull
      // Bloodrage gives it.
      specOptions: (raw) => {
        const opts = warriorOptions(raw, 'WarriorStanceDefensive');
        opts.options.classOptions.startingRage = 0;
        return opts;
      },
      aplFile: 'warrior-protection.apl.json',
      // Cooldowns a tank uses when the raid needs them, not on cooldown: when the player first used them, or never.
      // The rotation keeps Defensive Stance, so Retaliation and Recklessness come with a swap to their stance and back.
      timedCooldowns: [
        RETALIATION_TIMED,
        { spellId: RECKLESSNESS, name: 'Recklessness', stanceSwap: true },
        { spellId: DEATH_WISH, name: 'Death Wish' },
        { spellId: 871, name: 'Shield Wall' },
        { spellId: 12975, name: 'Last Stand' },
      ],
      notes: [
        'The rotation is WoWSims Forever’s Protection Warrior APL: Bloodrage, Battle Shout and Defensive Stance before the pull, then Revenge, Shield Slam, Bloodthirst or Mortal Strike if talented, Sunder Armor to five, Demoralizing Shout and Thunder Clap kept up, and Heroic Strike with spare rage. Other warriors’ Sunder Armor lands when it did in the log, and the simmed tank stacks the rest; in the opener they cast theirs when you did. Thunder Clap and Demoralizing Shout only come from the raid if others cast most of them.',
        'Retaliation, Recklessness, Death Wish, Shield Wall and Last Stand are used when you first used them in the log (Retaliation before the pull if you cast it then), or never if you didn’t; Retaliation and Recklessness with a swap to their stance and back. Potions go at low health; the simmed tank is healed as you were, so those are rare.',
      ],
      distanceFromTarget: 5,
      defaultRace: { horde: 'RaceOrc', alliance: 'RaceHuman' },
    },
  }),
  Paladin: tankSim({
    key: 'paladin-protection',
    className: 'Paladin',
    specName: 'Protection',
    wcl: { classId: 6, specId: 2, actorType: 'Paladin' },
    gcdAbilities: gcdOf('Paladin'),
    cooldowns: ["Templar's Bulwark", 'Divine Protection', 'Lay on Hands'],
    // The Retribution paladin's hit: gear hit rating against the weapon-skill miss table, and Precision.
    hit: { stat: 'gear', perPct: 10, capPct: 8, weaponSkill: true, talents: [{ name: 'Precision', pctPerPoint: 1 }] },
    // The sim's default build (ui/specs/paladin/protection/defaults.siml), only when the log has no talent tree.
    talentPresets: [{ name: 'Protection', talents: '-05302102313501531-50233000201' }],
    sim: {
      specField: 'protectionPaladin',
      specOptions: () => ({ options: { classOptions: {} } }),
      aplFile: 'paladin-protection.apl.json',
      // The rotation keeps Seal of Fury up; its Seal of Righteousness line is switched off. A player who used Seal of
      // Righteousness and not Seal of Fury gets that instead.
      aplEdit: (list, { used }) => {
        if (!used.includes('Seal of Righteousness') || used.includes('Seal of Fury')) return;
        for (const item of list) {
          const id = item.action.castSpell?.spellId.spellId;
          if (id === SEAL_OF_RIGHTEOUSNESS) item.hide = false;
          if (id === SEAL_OF_FURY) item.hide = true;
        }
      },
      // Templar's Bulwark when the player first used it, or never.
      timedCooldowns: [{ spellId: TEMPLARS_BULWARK, name: "Templar's Bulwark" }],
      notes: [
        'The rotation is WoWSims Forever’s Protection Paladin APL: Righteous Fury, Retribution Aura and Seal of the Crusader before the pull, then Judgement and Swift Judgement on cooldown, Seal of Fury kept up (Seal of Righteousness if you used it and not Seal of Fury), Consecration, Holy Shock if talented, Holy Shield, Holy Strike and Exorcism.',
        'Templar’s Bulwark is used when you first used it in the log, or never if you didn’t. Divine Protection and Lay on Hands aren’t simmed.',
      ],
      distanceFromTarget: 5,
      defaultRace: { horde: 'RaceUndead', alliance: 'RaceHuman' },
    },
  }),
  Druid: tankSim({
    key: 'druid-bear',
    className: 'Druid',
    specName: 'Feral Tank',
    wcl: { classId: 2, specId: 3, actorType: 'Druid' },
    gcdAbilities: gcdOf('Druid'),
    cooldowns: ['Frenzied Regeneration', 'Barkskin', 'Enrage'],
    rageFromDamageTaken: true,
    // The cat's hit: gear hit rating and Nature's Reach.
    hit: { stat: 'gear', perPct: 10, capPct: 8, talents: [{ name: "Nature's Reach", pctPerPoint: 2 }] },
    // The sim's bear presets (ui/specs/druid/feralbear/presets.ts), only when the log has no talent tree.
    talentPresets: [
      { name: 'Hybrid', talents: '050012-50230302123110125011-055' },
      { name: 'Bear', talents: '050022-5023030212310112501-055' },
    ],
    sim: {
      specField: 'feralBearDruid',
      specOptions: () => ({ options: { classOptions: {}, startingRage: 0 } }),
      aplFile: 'druid-bear.apl.json',
      // The rotation keeps up Faerie Fire and Demoralizing Roar unless the raid has them; the bear's own aren't the raid's.
      selfProvided: ['Faerie Fire', 'Demoralizing Roar'],
      // Barkskin and Frenzied Regeneration go when the player first used them, or never (the rotation uses them at
      // low health).
      timedCooldowns: [
        { spellId: BARKSKIN, name: 'Barkskin' },
        { spellId: FRENZIED_REGENERATION, name: 'Frenzied Regeneration' },
      ],
      notes: [
        'The rotation is WoWSims Forever’s Feral Bear APL: Enrage before the pull, then Faerie Fire and Demoralizing Roar kept up (unless the raid has them), Primal Bite on cooldown, Lacerate if talented (Swipe without it), and Maul with spare rage, kept back when Primal Bite is about to be ready. No starting rage.',
        'Barkskin and Frenzied Regeneration are used when you first used them in the log, or never if you didn’t.',
      ],
      distanceFromTarget: 5,
      defaultRace: { horde: 'RaceTauren', alliance: 'RaceNightElf' },
    },
  }),
};
