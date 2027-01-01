// Tank specs: how to recognise them, their Warcraft Logs ranking ids, and their threat. Threat
// follows WoWSims exactly (core/spell_result.go ThreatFromDamage):
//   threat = (damage × spell multiplier + flat bonus) × the player's multiplier, on hits that land.
// Values are copied from WoWSims; `src` names the file, and scripts/check-threat.ts (npm run check-threat) checks them
// against a WoWSims checkout. WoWSims Forever reads most of them from the game files (core/spelldata/spells_auto_gen.go:
// a spell's FlatThreat or E_THREAT effect, a stance's A_MOD_THREAT); a few multipliers are constants in the class code.
// All three tank specs are on WoW Forever's values.
// Healing makes threat in Forever as in the game: 0.5 a point of health restored (core/health.go ThreatPerHealingDone),
// times the spell's heal multiplier and the player's, split between the enemies in combat.

export interface ThreatRule {
  /** Damage multiplier for the spell (1 when unset). */
  mult?: number;
  /**
   * Flat threat on a hit that lands (or on the cast, for spells without damage like Sunder); by spell id where the
   * ranks differ (the highest for a rank not listed).
   */
  flat?: number | Record<number, number>;
  /** Share of the player's attack power added to the flat threat (Forever's Sunder Armor: 5%). */
  apCoef?: number;
  /** The flat threat is the cast's total, split between the targets it lands on (Cleave). */
  split?: boolean;
  /** Added to the damage multiplier per rank of a talent (Iron Creed: +10% per rank on Holy Strike; full rank without talents). */
  talentMult?: { name: string; perRank: number; maxRank: number };
  /** Multiplier on the spell's healing threat (Holy Light and Flash of Light make half). */
  healMult?: number;
  /** Damage multiplier for its periodic ticks, where they differ from the hit (Lacerate: 1.5 on the hit, 2.3 a tick). */
  tickMult?: number;
  /** Flat threat only while the tank aura is up (Faerie Fire threatens in bear form only). */
  onlyInTankAura?: boolean;
  /** WoWSims source file the value comes from (sim/<class>/<file>). */
  src: string;
  /** The literal in that file, for scripts/check-threat.ts. */
  check: string;
}

export interface TankSpec {
  /** Warcraft Logs actor icons for the spec ("Paladin-Justicar" is a tanking paladin too). */
  icons: string[];
  /**
   * Icons a DPS spec shares with this one (a bear's "Druid-Feral"): this spec when the tanking aura was up longer
   * than `rivalAura`, the DPS spec's own (Cat Form).
   */
  auraIcons?: string[];
  rivalAura?: string;
  className: string;
  label: string;
  /** More than one of them, in a sentence. */
  plural: string;
  wcl: { classId: number; specId: number };
  /**
   * The stance/form/aura that marks someone as tanking, and its threat multiplier. `kept`: a buff or form taken before
   * the pull (Righteous Fury, Dire Bear Form) that neither combatant info nor the buff table shows. A form was up if the
   * player cast one of `castIn` (the spells only that form allows) in the pull; a buff without it counts as up unless the
   * pull shows it being put on or taken off (tank/data.ts). `survivesDeath`: the buff stays through a death, but Warcraft
   * Logs writes a removebuff at it anyway, so those don't count.
   */
  tankAura: { name: string[]; mult: number; src: string; check: string; kept?: { spell: number; castIn?: string[]; survivesDeath?: boolean } };
  /**
   * Talent threat multiplier while tanking: `mult` at full rank (TBC's Feral Instinct), or `perRank` by the rank in the
   * player's talents (full rank without them), only with a shield on when `shieldOnly` (Forever's Defiance).
   */
  talent?: { name: string; mult?: number; perRank?: number[]; shieldOnly?: boolean; src: string; check: string };
  /** Defense skill per rank of a talent (Forever's Anticipation: 4); without it a warrior or paladin gets TBC's +10. */
  defenseTalent?: { name: string; perRank: number };
  /**
   * Rage gains make 5 threat per rage times the player's threat multiplier (WoW Forever, core/rage.go), except those in
   * `unscaledRage` (by spell id or name: Bloodrage's instant rage, Shield Specialization). Without it, rage threat
   * takes no multiplier (TBC).
   */
  rageScaled?: boolean;
  unscaledRage?: (number | string)[];
  /** Rage a spell gives in ticks the log has no line for (a bear's Enrage: 2 rage a second for 10 s), from its casts. */
  unloggedRage?: { spell: string; perTick: number; ticks: number; periodMs: number; src: string; check: string };
  /** Holy spells and heals while the tank aura is up: Forever's Righteous Fury makes Holy threat 90% higher on top. */
  holyMult?: { mult: number; src: string; check: string };
  spells: Record<string, ThreatRule>;
  /** Buffs that are active mitigation (uptime and the share of boss swings they cover). */
  mitigation: string[];
  /**
   * Whether the first mitigation buff pushes crits off the boss's attack table while it's up (a warrior's Shield
   * Block: +75% block). Then crits while it was down are what matters, not 440 defense from gear.
   */
  coversCrits?: boolean;
  /** When the first mitigation buff can be pressed: its cooldown, and the rage it costs. */
  mitigationUse?: { cooldownSec: number; rage?: number };
  /** Debuffs a tank of this class keeps on the boss. */
  bossDebuffs: string[];
  /** Defensive cooldowns. */
  cooldowns: string[];
  /** Spells that drop or hand off threat when used on yourself. */
  threatDrops: string[];
  /** Taunts. */
  taunts: string[];
  /** Abilities on the global cooldown (1.5 s), for the opener. */
  gcd: string[];
  /** Class abilities off the global cooldown that belong in an opener (not trinkets or potions). */
  offGcd: string[];
}

/** Spells only a bear form allows (StanceMask 0x90 in the game's data): cast in a pull, the druid was a bear. */
const BEAR_ONLY = ['Maul', 'Swipe', 'Lacerate', 'Primal Bite', 'Demoralizing Roar', 'Growl', 'Bash', 'Enrage', 'Frenzied Regeneration', 'Challenging Roar', 'Feral Charge (Bear)'];

export const tankSpecs: TankSpec[] = [
  {
    icons: ['Warrior-Protection'],
    className: 'Warrior',
    label: 'Protection Warrior',
    plural: 'Protection Warriors',
    wcl: { classId: 11, specId: 3 },
    // Defensive Stance Passive (7376): +80% threat, with 10% less damage taken and done.
    tankAura: { name: ['Defensive Stance'], mult: 1.8, src: 'core/spelldata/spells_auto_gen.go', check: 'SpellID: 7376, Index: 2, Type: dbcenums.E_APPLY_AURA, Aura: dbcenums.A_MOD_THREAT, BasePoints: 80' },
    // Defiance (12792): 7, 13 or 20% more threat in Defensive Stance, only with a shield (warrior/stances.go).
    talent: { name: 'Defiance', perRank: [1.07, 1.13, 1.2], shieldOnly: true, src: 'core/spelldata/spells_auto_gen.go', check: '12792:   {{7, 13, 20}}' },
    // Anticipation (12297): 4 defense skill per rank.
    defenseTalent: { name: 'Anticipation', perRank: 4 },
    // Bloodrage's instant rage (2687; its rage over time, 29131, is scaled) and the rage on a block, dodge or parry.
    rageScaled: true,
    unscaledRage: [2687, 'Shield Specialization', 'Master of Defense', 'Unbridled Wrath'],
    spells: {
      // Rank 8 is the trainer's top rank; Rank 9 comes from a book.
      'Heroic Strike': { flat: { 11566: 120, 11567: 145, 25286: 150 }, src: 'core/spelldata/spells_auto_gen.go', check: 'override: FlatThreat 145 -- Heroic Strike Rank 8' },
      Cleave: { flat: { 11608: 62, 11609: 80, 20569: 100 }, split: true, src: 'core/spelldata/spells_auto_gen.go', check: 'override: FlatThreat 100 -- Cleave Rank 5' },
      'Shield Slam': { flat: { 23923: 203, 23924: 229, 23925: 254 }, src: 'core/spelldata/spells_auto_gen.go', check: 'override: FlatThreat 254 -- Shield Slam Rank 4' },
      Revenge: { mult: 2.25, src: 'warrior/revenge.go', check: 'const revengeThreatMultiplier = 2.25' },
      // 206 plus 5% of attack power (E_THREAT with APCoef 0.05).
      'Sunder Armor': { flat: 206, apCoef: 0.05, src: 'core/spelldata/spells_auto_gen.go', check: 'SpellID: 11597, Index: 1, Type: dbcenums.E_THREAT, BasePoints: 206' },
      'Thunder Clap': { mult: 1, src: 'warrior/thunder_clap.go', check: 'config.ThreatMultiplier = 1' },
      Execute: { mult: 1.25, src: 'warrior/execute.go', check: 'const executeThreatMultiplier = 1.25' },
      Hamstring: { mult: 1.25, src: 'warrior/hamstring.go', check: 'const hamstringThreatMultiplier = 1.25' },
      Overpower: { mult: 0.75, src: 'warrior/overpower.go', check: 'const overpowerThreatMultiplier = 0.75' },
      'Shield Bash': { mult: 1.5, src: 'warrior/shield_bash.go', check: 'const shieldBashThreatMultiplier = 1.5' },
      // Rank 5's E_THREAT at level 60: 43 + 0.8 per level over 54, rounded down; on each target it lands on. Battle
      // Shout makes none in Forever.
      'Demoralizing Shout': { flat: 47, src: 'core/spelldata/spells_auto_gen.go', check: 'SpellID: 11556, Index: 1, Type: dbcenums.E_THREAT, BasePoints: 43, PPL: 0.800000011920929, BaseLevel: 54, MaxLevel: 64' },
    },
    mitigation: ['Shield Block'],
    mitigationUse: { cooldownSec: 5, rage: 10 },
    coversCrits: true,
    bossDebuffs: ['Sunder Armor', 'Thunder Clap', 'Demoralizing Shout or Roar'],
    cooldowns: ['Shield Wall', 'Last Stand'],
    threatDrops: [],
    taunts: ['Taunt', 'Mocking Blow', 'Challenging Shout'],
    offGcd: ['Bloodrage', 'Berserker Rage', 'Shield Block'],
    gcd: ['Shield Slam', 'Revenge', 'Concussion Blow', 'Sunder Armor', 'Thunder Clap', 'Demoralizing Shout', 'Battle Shout', 'Commanding Shout', 'Shield Bash', 'Mocking Blow', 'Execute', 'Hamstring', 'Disarm', 'Challenging Shout'],
  },
  {
    icons: ['Paladin-Protection', 'Paladin-Justicar'],
    className: 'Paladin',
    label: 'Protection Paladin',
    plural: 'Protection Paladins',
    wcl: { classId: 6, specId: 2 },
    // Righteous Fury (25780): +80% threat on all schools (Misc 127) and +90% more on Holy (Misc 2), so Holy is ×3.42.
    // Improved Righteous Fury is damage taken in Forever, not threat.
    tankAura: {
      name: ['Righteous Fury'],
      mult: 1.8,
      src: 'core/spelldata/spells_auto_gen.go',
      check: 'SpellID: 25780, Index: 4, Type: dbcenums.E_APPLY_AURA, Aura: dbcenums.A_MOD_THREAT, BasePoints: 80',
      // It stays through a death: a recast after one is logged as a refreshbuff, not an applybuff.
      kept: { spell: 25780, survivesDeath: true },
    },
    holyMult: { mult: 1.9, src: 'core/spelldata/spells_auto_gen.go', check: 'SpellID: 25780, Type: dbcenums.E_APPLY_AURA, Aura: dbcenums.A_MOD_THREAT, BasePoints: 90' },
    // Anticipation (20096): 4 defense skill per rank.
    defenseTalent: { name: 'Anticipation', perRank: 4 },
    spells: {
      // Holy Shield's damage on a block (1239570 and lower ranks) and the shield strike of a Shieldsworn Holy Strike
      // (456544): +20% threat.
      'Holy Shield': { mult: 1.2, src: 'paladin/holy_shield.go', check: 'procConfig.ThreatMultiplier = 1.2' },
      // Iron Creed (1311034): +10/20/30% threat on Holy Strike (SPELLMOD_THREAT, Misc 2).
      'Holy Strike': {
        talentMult: { name: 'Iron Creed', perRank: 0.1, maxRank: 3 },
        src: 'core/spelldata/spells_auto_gen.go',
        check: 'SpellID: 1311034, Type: dbcenums.E_APPLY_AURA, Aura: dbcenums.A_ADD_PCT_MODIFIER, BasePoints: 30, PvpMult: 1, Misc: 2',
      },
      'Holy Light': { healMult: 0.5, src: 'paladin/holy_light.go', check: 'config.ThreatMultiplier = 0.5' },
      'Flash of Light': { healMult: 0.5, src: 'paladin/flash_of_light.go', check: 'config.ThreatMultiplier = 0.5' },
      'Holy Shock': { healMult: 0.5, src: 'paladin/holy_shock.go', check: 'healConfig.ThreatMultiplier = 0.5' },
    },
    mitigation: ['Holy Shield'],
    mitigationUse: { cooldownSec: 10 },
    bossDebuffs: ['Judgement of Wisdom', 'Judgement of Light', 'Judgement of the Crusader'],
    cooldowns: ['Divine Protection', "Templar's Bulwark", 'Lay on Hands'],
    threatDrops: ['Divine Shield', 'Blessing of Protection', 'Divine Intervention'],
    // Judging Seal of Fury taunts for 3 s (Judgement of Fury 20232).
    taunts: [],
    // Judgement and Swift Judgement are off the global cooldown in Forever, and so is Templar's Bulwark.
    offGcd: ['Judgement', 'Swift Judgement', "Templar's Bulwark"],
    gcd: ['Holy Strike', 'Holy Shield', 'Consecration', 'Exorcism', 'Holy Wrath', 'Hammer of Wrath', 'Holy Shock', 'Seal of Fury', 'Seal of Righteousness', 'Seal of Wisdom', 'Seal of Light', 'Seal of the Crusader', 'Seal of Command', 'Seal of Justice', 'Flash of Light', 'Holy Light', 'Cleanse', 'Righteous Fury'],
  },
  {
    icons: ['Druid-Guardian'],
    auraIcons: ['Druid-Feral'],
    rivalAura: 'Cat Form',
    className: 'Druid',
    label: 'Feral Tank (Bear)',
    plural: 'bear tanks',
    wcl: { classId: 2, specId: 3 },
    // Bear Form (Passive2) 21178: +115% threat in Bear Form and Dire Bear Form. Feral Instinct is no threat in Forever.
    // Warcraft Logs shows a form taken before the pull nowhere in it, so Dire Bear Form comes from the report before it.
    tankAura: {
      name: ['Dire Bear Form', 'Bear Form'],
      mult: 2.15,
      src: 'core/spelldata/spells_auto_gen.go',
      check: 'SpellID: 21178, Type: dbcenums.E_APPLY_AURA, Aura: dbcenums.A_MOD_THREAT, BasePoints: 115',
      kept: { spell: 9634, castIn: BEAR_ONLY },
    },
    // Rage threat takes the form's multiplier, except Blood Frenzy's (druid/talents_feral_combat.go).
    rageScaled: true,
    unscaledRage: [16959, 'Blood Frenzy'],
    unloggedRage: { spell: 'Enrage', perTick: 2, ticks: 10, periodMs: 1000, src: 'druid/enrage.go', check: 'The combat log writes no line for these ticks' },
    spells: {
      Maul: { mult: 1.2, src: 'druid/maul.go', check: 'config.ThreatMultiplier = 1.2' },
      Swipe: { mult: 1.75, src: 'druid/swipe.go', check: 'config.ThreatMultiplier = 1.75' },
      Lacerate: { mult: 1.5, tickMult: 2.3, src: 'druid/lacerate.go', check: 'lacerateTickThreatMultiplier = 2.3' },
      'Primal Bite': { mult: 2.1, src: 'druid/primal_bite.go', check: 'config.ThreatMultiplier = 2.1' },
      // Two per level in a bear form, none otherwise.
      'Faerie Fire': { flat: 120, onlyInTankAura: true, src: 'druid/faerie_fire.go', check: 'druid.InForm(Bear), 2*float64(druid.level())' },
      // Rank 5's E_THREAT at level 60: 42 + 0.8 per level over 52, rounded down.
      'Demoralizing Roar': { flat: 48, src: 'core/spelldata/spells_auto_gen.go', check: 'SpellID: 9898, Index: 1, Type: dbcenums.E_THREAT, BasePoints: 42, PPL: 0.800000011920929, BaseLevel: 52, MaxLevel: 62' },
    },
    mitigation: [],
    bossDebuffs: ['Demoralizing Shout or Roar', 'Lacerate', 'Faerie Fire or Curse of Recklessness'],
    cooldowns: ['Frenzied Regeneration', 'Barkskin'],
    threatDrops: [],
    taunts: ['Growl', 'Challenging Roar'],
    offGcd: ['Enrage', 'Maul', 'Growl', 'Feral Charge (Bear)'],
    gcd: ['Swipe', 'Lacerate', 'Primal Bite', 'Demoralizing Roar', 'Faerie Fire', 'Frenzied Regeneration', 'Barkskin', 'Bash', 'Challenging Roar', 'Bear Form', 'Dire Bear Form', 'Cat Form'],
  },
];

/** Cat Form while "tanking" is threat ×0.71 (Cat Form 3025's A_MOD_THREAT −29% in the game's data): worth flagging. */
export const CAT_FORM_MULT = 0.71;

export const TANK_ICONS = new Set(tankSpecs.flatMap((s) => s.icons));

/**
 * The tank spec for a player: by icon, or for a bare class icon ("Druid") or a shared one ("Druid-Feral") by the
 * tanking aura they held for most of the fight (uptime 0-1 by aura name).
 */
export function tankSpecFor(icon: string, uptime: (aura: string) => number = () => 0): TankSpec | undefined {
  const byIcon = tankSpecs.find((s) => s.icons.includes(icon));
  if (byIcon) return byIcon;
  return tankSpecs.find((s) => {
    if (s.className === icon) return s.tankAura.name.some((n) => uptime(n) > 0.5);
    if (!s.auraIcons?.includes(icon)) return false;
    const tank = s.tankAura.name.reduce((sum, n) => sum + uptime(n), 0);
    return tank > 0 && tank > (s.rivalAura ? uptime(s.rivalAura) : 0.5);
  });
}

/** Whether a player could be a tank (bare class icons included), before looking at the fight. */
export function mayTank(icon: string) {
  return TANK_ICONS.has(icon) || ['Warrior', 'Druid', 'Paladin'].includes(icon);
}
