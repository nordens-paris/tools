// Procs the log shows one by one, whose number is chance: extra attacks, poisons, free or faster spells. Each spec lists its own, and
// sim/chanceProcs.ts holds how many came against what the sim gives for the same hits or casts. Left out: procs that come from crits (Flurry,
// Ignite), which the re-rolled sim has; those that are certain (Winter's Chill at 5/5); Fingers of Frost, whose worth is its crits; and those the
// log doesn't show (rage and energy procs, extra swings logged as Melee). How each one was checked: docs/sim-accuracy.md.
import type { ChanceProc, ProcSpell } from './types.ts';

/** White swings and what replaces them: with two weapons only the main hand's count for Windfury. */
const SWINGS = ['Melee', 'Heroic Strike', 'Cleave', 'Raptor Strike'];
const SPECIALS = [
  'Mortal Strike', 'Bloodthirst', 'Whirlwind', 'Slam', 'Execute', 'Overpower', 'Hamstring', 'Spearing Strike', 'Sunder Armor', 'Stormstrike', 'Holy Strike', 'Shred', 'Rake', 'Claw', 'Ferocious Bite',
  'Ravage', 'Mongoose Bite', 'Wing Clip', 'Strider Kick', 'Sinister Strike', 'Hemorrhage', 'Backstab', 'Eviscerate', 'Shank', 'Ambush', 'Ghostly Strike', 'Seal of Command', 'Judgement of Command',
];

/** What its extra attack brings beyond its own damage (rage, combo points) comes from a sim without the totem. */
const WINDFURY_TOTEM: ChanceProc = { name: 'Windfury Totem', gives: 'an extra attack', damage: 'Windfury Totem', from: { mainHand: SWINGS, hits: SPECIALS }, worth: 'windfuryTotem' };

/** Weapons and trinkets that do damage of their own. They follow the swings in the logs: counted over every attack, players who weave in fewer specials than the sim would look lucky. */
const ITEMS = ['Lightning Strike', 'Flame Lash', 'Shadow Bolt', 'Storm Shot', 'Light in the Dark', 'Rotcleaver', "Yjn'raathma, Sword of the Still Wind", 'Lightning', 'Rumination', 'Ancient Power'];

/** For everyone who swings or shoots. */
export const MELEE_PROCS: ChanceProc[] = [WINDFURY_TOTEM, ...ITEMS.map((name): ChanceProc => ({ name, gives: 'damage', damage: name, from: { hits: [...SWINGS, 'Auto Shot', 'Windfury Totem'] } }))];

/** Assassination and Combat; Subtlety's hits don't follow the sim's (many seem to change or skip a poison). */
export const INSTANT_POISON: ChanceProc = { name: 'Instant Poison', gives: 'damage', damage: 'Instant Poison VI', from: { hits: [...SWINGS, ...SPECIALS, 'Windfury Totem'] } };

export const SEAL_OF_COMMAND: ChanceProc = { name: 'Seal of Command', gives: 'an extra hit', damage: 'Seal of Command', from: { hits: ['Melee', 'Windfury Totem'] } };

const SHAMAN_SPELLS = { 'Lightning Bolt': 1, 'Chain Lightning': 1, 'Earth Shock': 1, 'Flame Shock': 1, 'Frost Shock': 1, 'Fire Nova': 1 };
const ELEMENTAL_FOCUS: ChanceProc = { name: 'Clearcasting', gives: 'a free spell', aura: 16246, from: { casts: SHAMAN_SPELLS } };
export const ENHANCEMENT_PROCS: ChanceProc[] = [
  ...MELEE_PROCS,
  // Two attacks at a time.
  { name: 'Windfury Weapon', gives: 'two extra attacks', damage: 'Windfury Weapon', perProc: 2, from: { mainHand: SWINGS, hits: ['Stormstrike'] } },
  // Stacks; those Windfury Weapon's attacks give are left out of what it rolls on, so more of them count here.
  { name: 'Maelstrom Weapon', gives: 'faster Lightning Bolts', aura: 408505, from: { hits: ['Melee', 'Stormstrike'] }, worth: { talent: 'Maelstrom Weapon', rank: 0 }, spell: 'Lightning Bolt' },
  ELEMENTAL_FOCUS,
];
export const ELEMENTAL_PROCS: ChanceProc[] = [
  { name: 'Lightning Bolt overload', gives: 'a second bolt', overload: { spell: 'Lightning Bolt', cast: 15208, log: 408477 }, from: {} },
  { name: 'Chain Lightning overload', gives: 'a second bolt', overload: { spell: 'Chain Lightning', cast: 10605, log: 408484 }, from: {} },
  ELEMENTAL_FOCUS,
];

/** In the logs these are cast once for each time the buff came, and never without it: how often is no choice. Their luck is in the lists here. */
export const LIGHTNING_BOLT_ON_MAELSTROM: ProcSpell = { spell: 'Lightning Bolt', name: 'Maelstrom Weapon', aura: 408505, fedBy: ['Stormstrike'] };
export const ARCANE_MISSILES_ON_BARRAGE: ProcSpell = { spell: 'Arcane Missiles', name: 'Missile Barrage', aura: 400589, fedBy: ['Arcane Blast', 'Arcane Wrath', 'Fireball', 'Frostbolt', 'Frostfire Bolt'] };
export const MONGOOSE_BITE_ON_PREY: ProcSpell = { spell: 'Mongoose Bite', name: 'Expose Prey', aura: 1310726, fedBy: ['Raptor Strike', 'Wing Clip', 'Strider Kick'] };

/** Only in the sim's Fire and Arcane rotations: Frost's never casts Arcane Missiles. Without the talent the rotation falls apart, so it's measured a rank away. */
const MISSILE_BARRAGE: ChanceProc = {
  name: 'Missile Barrage',
  gives: 'fast, free Arcane Missiles',
  aura: 400589,
  from: { casts: { 'Arcane Blast': 1, 'Arcane Wrath': 0.5, Fireball: 0.5, Frostbolt: 0.5, 'Frostfire Bolt': 0.5 } },
  worth: { talent: 'Missile Barrage', rank: 1 },
  spell: 'Arcane Missiles',
};
const ARCANE_CONCENTRATION: ChanceProc = {
  name: 'Clearcasting',
  gives: 'a free spell',
  aura: 12536,
  from: {
    casts: Object.fromEntries(
      ['Fireball', 'Frostbolt', 'Frostfire Bolt', 'Scorch', 'Pyroblast', 'Fire Blast', 'Arcane Blast', 'Arcane Wrath', 'Arcane Missiles', 'Arcane Explosion', 'Cone of Cold', 'Ice Lance', 'Blast Wave', 'Flamestrike', 'Blizzard'].map((n) => [n, 1]),
    ),
    area: ['Arcane Explosion', 'Cone of Cold', 'Blast Wave', 'Flamestrike', 'Blizzard'],
  },
};
export const FROST_PROCS: ChanceProc[] = [ARCANE_CONCENTRATION];
export const MAGE_PROCS: ChanceProc[] = [MISSILE_BARRAGE, ...FROST_PROCS];

const RANGED = ['Auto Shot', 'Arcane Shot', 'Aimed Shot', 'Multi-Shot', 'Sniper Shot'];
export const HUNTER_PROCS: ChanceProc[] = [
  ...MELEE_PROCS,
  { name: 'Quick Shots', gives: 'ranged attack speed', aura: 6150, from: { hits: ['Auto Shot'] }, worth: { talent: 'Deadly Aspects', rank: 0 } },
  { name: 'Expose Prey', gives: 'Mongoose Bites', aura: 1310726, from: { hits: ['Melee', 'Raptor Strike', 'Mongoose Bite', 'Wing Clip', 'Strider Kick', ...RANGED] }, worth: { talent: 'Expose Prey', rank: 0 }, spell: 'Mongoose Bite' },
];

export const FERAL_PROCS: ChanceProc[] = [
  ...MELEE_PROCS,
  // No talent to sim without: each one is a free Shred.
  { name: 'Omen of Clarity', gives: 'a free Shred', aura: 16870, from: { hits: ['Melee', 'Shred', 'Rake', 'Claw', 'Ferocious Bite', 'Ravage'] }, worth: 'spell', spell: 'Shred' },
];
