// Product name in one place, so renaming the tool is a one-line change.
export const APP_NAME = 'Parse Mirror';
export const GUILD_NAME = 'Nordens Paris';

export const specIcon = (className: string, specName: string) => `/icons/${className.toLowerCase()}-${specName.toLowerCase()}.jpg`;

// WoW Forever specs with the full analysis and sim; the rest come one at a time (docs/new-spec.md).
export const SUPPORTED = [
  { className: 'Warrior', specName: 'Fury' },
  { className: 'Warrior', specName: 'Arms' },
  { className: 'Rogue', specName: 'Assassination' },
  { className: 'Rogue', specName: 'Combat' },
  { className: 'Rogue', specName: 'Subtlety' },
  { className: 'Hunter', specName: 'BeastMastery' },
  { className: 'Hunter', specName: 'Marksmanship' },
  { className: 'Hunter', specName: 'Survival' },
  { className: 'Shaman', specName: 'Enhancement' },
  { className: 'Shaman', specName: 'Elemental' },
  { className: 'Druid', specName: 'Feral' },
  { className: 'Druid', specName: 'Balance' },
  { className: 'Paladin', specName: 'Retribution' },
  { className: 'Mage', specName: 'Arcane' },
  { className: 'Mage', specName: 'Fire' },
  { className: 'Mage', specName: 'Frost' },
  { className: 'Warlock', specName: 'Affliction' },
  { className: 'Warlock', specName: 'Demonology' },
  { className: 'Warlock', specName: 'Destruction' },
  { className: 'Priest', specName: 'Shadow' },
];

/** Tank specs: compared with tanks from well-run raids, with threat sims. */
export const TANKS = [
  { className: 'Warrior', specName: 'Protection' },
  { className: 'Paladin', specName: 'Protection' },
  { className: 'Druid', specName: 'Guardian' },
];

/** Healer specs: compared with healers from well-run raids, no sims. */
export const HEALERS = [
  { className: 'Priest', specName: 'Holy' },
  { className: 'Priest', specName: 'Discipline' },
  { className: 'Paladin', specName: 'Holy' },
  { className: 'Shaman', specName: 'Restoration' },
  { className: 'Druid', specName: 'Restoration' },
];

/** Example fights on the landing page: raid kills (fight and source in the URL), and a whole log. */
export const EXAMPLES: { label: string; url: string; icon: string }[] = [
  {
    label: 'Jacob Xaxa · Fury · Gharalis the Abyssal',
    url: 'https://forever.warcraftlogs.com/reports/RJzQWtFX8yCr6vTG?fight=23&type=damage-done&source=17',
    icon: specIcon('Warrior', 'Fury'),
  },
  {
    label: 'Twisted Bb · Retribution · Gharalis the Abyssal',
    url: 'https://forever.warcraftlogs.com/reports/RJzQWtFX8yCr6vTG?fight=23&type=damage-done&source=2',
    icon: specIcon('Paladin', 'Retribution'),
  },
  {
    label: 'Dog Noodle · Arcane · Old Gloomlurker',
    url: 'https://forever.warcraftlogs.com/reports/RJzQWtFX8yCr6vTG?fight=9&type=damage-done&source=9',
    icon: specIcon('Mage', 'Arcane'),
  },
  {
    label: 'Joerogan Experience · Marksmanship · Well of Sorrow',
    url: 'https://forever.warcraftlogs.com/reports/wAPd921GjWkZYbfq?fight=58&type=damage-done&source=27',
    icon: specIcon('Hunter', 'Marksmanship'),
  },
  {
    label: 'Goated Hyjal Raid · whole log',
    url: 'https://forever.warcraftlogs.com/reports/RJzQWtFX8yCr6vTG',
    icon: specIcon('Warrior', 'Fury'),
  },
];
