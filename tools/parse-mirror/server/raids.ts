// The game's raids and their bosses. Apart from game.ts, which reads the server's settings: the browser's Warcraft Logs
// reader needs these too (wcl/forever.ts).

/**
 * WoW Forever's raids, all opening 9 December 2026, by Warcraft Logs zone. The bosses are the game's own list
 * (the raid achievements), not Warcraft Logs': its encounter IDs (`encounters`) come when each raid opens.
 */
export const RAID_ZONES: Record<number, { name: string; size: number; encounters: [from: number, to: number]; bosses: string[] }> = {
  3001: { name: 'Onyxia', size: 40, encounters: [251084, 251084], bosses: ['Onyxia'] },
  3002: {
    name: 'Hyjal Summit',
    size: 20,
    encounters: [3337, 3349],
    bosses: [
      'Bandalar',
      'Time-Lost Battalion',
      'Old Gloomlurker',
      'Kathris the Haunted',
      'Elder Minderel',
      'Council of Thorns',
      'The Wild King',
      'Ancient of Decay',
      'Sylvestris Dusksong',
      'Gharalis the Abyssal',
      'Anara Chillwind',
      'Tracker Stillwind',
      'Nythus the Dreambound',
    ],
  },
  3003: {
    name: 'Barrow Deeps',
    size: 10,
    encounters: [3483, 3491],
    bosses: ['Chillhowl', 'Khalith the Dreadspinner', 'Amethrax', 'Ravus and Darlissa', 'Elder Tangleclaw', 'Well of Sorrow', "Del'lynar Songwood", 'Sonya Darkhallow', 'Umbrinoth'],
  },
};

/** Encounters Warcraft Logs' v2 API names after an NPC in them, by the name the logs and the game give the fight. */
const LOG_NAMES: Record<number, string> = {
  3340: 'Sylvestris and Stormwraith',
  3341: 'Priestess of the Eclipse',
  3342: "The Restoration of Ala'ro",
  3485: 'Torment of the Sayaad',
};

/** A boss's name as in the logs, so it's called the same on every page. `name`: what the v2 API calls it. */
export const encounterName = (encounterId: number, name: string) => LOG_NAMES[encounterId] ?? name;

/** A log's title on the raid pages: every raid in it, when it's only named after one of them (Warcraft Logs' own default). */
export function raidTitle(title: string, encounters: number[]): string {
  const raids = [...new Set(encounters.map(raidOf).filter((r) => r !== undefined))];
  return raids.includes(title) ? raids.join(' + ') : title;
}

const zoneOf = (encounterId: number) => Object.entries(RAID_ZONES).find(([, z]) => encounterId >= z.encounters[0] && encounterId <= z.encounters[1]);
/** The raid an encounter is in; undefined for dungeons, and for raids not in RAID_ZONES yet (their bosses aren't offered until they are). */
export const raidOf = (encounterId: number) => zoneOf(encounterId)?.[1].name;
/** Warcraft Logs' ranking zone for that raid. */
export const raidZoneOf = (encounterId: number) => (zoneOf(encounterId) ? Number(zoneOf(encounterId)![0]) : undefined);
