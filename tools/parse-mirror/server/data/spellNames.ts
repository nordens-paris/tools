// WoWSims Forever's spell names (data/wowsims/spell-names.json), without reading files at runtime: the healer and tank analyses also run in the
// browser (web/src/roleBrowser.ts), so the data comes in as an import.
import names from '../../data/wowsims/spell-names.json' with { type: 'json' };

// Wrong in the game's own data, so in the sim's names and in logs too: Flask of Natural Swiftness's buff is called
// after Flask of Natural Accuracy (Wowhead Forever, spell 1293743, December 2026).
const FIXES: Record<number, string> = { 1293743: 'Flask of Natural Swiftness' };

/** A log's name of a spell, with the game's wrong names fixed. */
export const fixedSpellName = (id: number, name: string) => FIXES[id] ?? name;

/** The sim's name of a spell, falling back to the name Warcraft Logs gave. */
export const spellName = (id: number, fallback: string) => FIXES[id] ?? (names as Record<string, string>)[id] ?? fallback;
