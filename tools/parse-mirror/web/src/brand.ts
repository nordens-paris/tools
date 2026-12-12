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

/** Example fights on the landing page, from the guild's own Hyjal Summit raid (10 December 2026): raid kills (fight and
 * source in the URL), and the whole log. */
export const EXAMPLES: { label: string; url: string; icon: string }[] = [
  {
    label: 'Prime Prime · Fury · Bandalar, Summit Guardian',
    url: 'https://forever.warcraftlogs.com/reports/3HBhDn19wpJMdrc6?fight=1&type=damage-done&source=1',
    icon: specIcon('Warrior', 'Fury'),
  },
  {
    label: 'Kimjong Jonas · Frost · Gharalis the Abyssal',
    url: 'https://forever.warcraftlogs.com/reports/3HBhDn19wpJMdrc6?fight=37&type=damage-done&source=28',
    icon: specIcon('Mage', 'Frost'),
  },
  {
    label: 'Dotty Mcnutty · Affliction · Gharalis the Abyssal',
    url: 'https://forever.warcraftlogs.com/reports/3HBhDn19wpJMdrc6?fight=37&type=damage-done&source=32',
    icon: specIcon('Warlock', 'Affliction'),
  },
  {
    label: 'Smed Forever · Marksmanship · Old Gloomlurker',
    url: 'https://forever.warcraftlogs.com/reports/3HBhDn19wpJMdrc6?fight=30&type=damage-done&source=18',
    icon: specIcon('Hunter', 'Marksmanship'),
  },
  {
    label: 'Nordens Paris · Hyjal Summit · whole log',
    url: 'https://forever.warcraftlogs.com/reports/3HBhDn19wpJMdrc6',
    icon: specIcon('Warrior', 'Fury'),
  },
];
