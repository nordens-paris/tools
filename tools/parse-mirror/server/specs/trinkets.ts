// On-use trinkets. One table, so the cooldowns a spec looks for and the check that you wear the trinket can't drift apart.

/** By the name the log gives the use (WoW Forever renamed some): the trinket, and who wears it for damage. */
const TRINKETS: Record<string, { item: string; id: number; for: ('melee' | 'hunter' | 'caster')[] }> = {
  "Blackhand's Breadth": { item: "Blackhand's Breadth", id: 13965, for: ['melee', 'hunter'] },
  'Kiss of the Spider': { item: 'Kiss of the Spider', id: 22954, for: ['melee', 'hunter'] },
  'Jom Gabbar': { item: 'Jom Gabbar', id: 23570, for: ['melee', 'hunter'] },
  Earthstrike: { item: 'Earthstrike', id: 21180, for: ['melee', 'hunter'] },
  'Badge of the Swarmguard': { item: 'Badge of the Swarmguard', id: 21670, for: ['melee', 'hunter'] },
  'Diamond Flask': { item: 'Diamond Flask', id: 20130, for: ['melee'] },
  "Slayer's Crest": { item: "Slayer's Crest", id: 23041, for: ['melee', 'hunter'] },
  'Restless Strength': { item: 'Zandalarian Hero Medallion', id: 19949, for: ['melee', 'hunter'] },
  'Devilsaur Glare': { item: 'Devilsaur Eye', id: 19991, for: ['hunter'] },
  'Eye of the Beast': { item: 'Eye of the Beast', id: 13968, for: ['caster'] },
  'Analyzing Weaknesses': { item: 'Weakness Analyzer', id: 272438, for: ['caster'] },
  'Ephemeral Power': { item: 'Talisman of Ephemeral Power', id: 18820, for: ['caster'] },
  'Mind Quickening': { item: 'Mind Quickening Gem', id: 19339, for: ['caster'] },
  'Unstable Power': { item: 'Zandalarian Hero Charm', id: 19950, for: ['caster'] },
  'Essence of Sapphiron': { item: 'The Restrained Essence of Sapphiron', id: 23046, for: ['caster'] },
  'Draconic Infused Emblem': { item: 'Draconic Infused Emblem', id: 22268, for: ['caster'] },
};

/** The trinket behind a cooldown, by the use's name. */
export const trinketOf = (use: string): { item: string; id: number } | undefined => (Object.hasOwn(TRINKETS, use) ? TRINKETS[use] : undefined);

const usesFor = (who: 'melee' | 'hunter' | 'caster') => Object.keys(TRINKETS).filter((use) => TRINKETS[use].for.includes(who));
export const MELEE_TRINKETS = usesFor('melee');
export const HUNTER_TRINKETS = usesFor('hunter');
export const CASTER_TRINKETS = usesFor('caster');
