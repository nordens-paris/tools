// Everything that depends on the game version (WoW Forever) in one place: Warcraft Logs hosts, Wowhead path and
// the bosses' level, armor and creature type. Class and spec logic lives in server/specs/, the sim in WoWSims
// (github.com/wowsims/forever, built by npm run update-wowsims).

export interface BossInfo {
  level: number;
  armor: number;
  /** WoWSims MobType; matters for gear and talents that only work on some creature types. */
  mobType: string;
  /** WoWSims CreatureFamily, for the items that hit one harder (Prism of Duality on Elves, Secare'alas on Winged). */
  creatureFamily?: string;
  /** The game zone (AreaTable ID in the sim's db.json) the fight is in; see ENCOUNTER_ZONES. */
  zoneId?: number;
}

export interface GameProfile {
  id: string;
  name: string;
  /** Warcraft Logs site for links and the profile page (where visitors find their v1 key). */
  siteHost: string;
  /** Host that serves report data through the v1 API. forever.warcraftlogs.com has no v1 API, but reports are
   * shared between Warcraft Logs' classic sites, and the classic host serves Forever reports. */
  reportHost: string;
  /** Wowhead path for item and spell links (wowhead.com/<path>/item=...). */
  wowheadPath: string;
  /** Raid bosses without their own entry: WoWSims' default raid target (sim/encounters). */
  raidBoss: BossInfo;
  /** Per encounter ID (Warcraft Logs' boss ID). */
  bosses: Record<number, Partial<BossInfo> & { name: string }>;
}

// Neither the logs nor WoWSims' database give a creature's level, armor or type. Raid bosses are level 63 with the
// sim's default 3731 armor. Add each raid boss here by encounter ID once
// Warcraft Logs lists it (scripts/dev/raid-encounters.ts prints them), with its mob type: the sim's bonuses against
// undead, demons and other types (Mark of the Champion, Seal of the Dawn) only count when the target's type is set.
// Its creature family too, for the items that only work on some (40 of them, Prism of Duality and Rotcleaver among them):
// WoWSims counted those items' damage per boss in the logs, github.com/wowsims/forever/issues/1722.
const FOREVER: GameProfile = {
  id: 'forever',
  name: 'WoW Forever',
  siteHost: 'forever.warcraftlogs.com',
  reportHost: 'classic.warcraftlogs.com',
  wowheadPath: 'forever',
  raidBoss: { level: 63, armor: 3731, mobType: 'MobTypeUnknown' },
  bosses: {
    // Onyxia's Lair (Warcraft Logs zone 3001)
    251084: { name: 'Onyxia', mobType: 'MobTypeDragonkin' },
    // Hyjal Summit (3002) and Barrow Deeps (3003): each boss NPC's type from its Wowhead Forever tooltip
    // (nether.wowhead.com/forever/tooltip/npc/<id>, 12 December 2026). Left out, so of no type: Time-Lost Battalion
    // (3339: a Giant, a Humanoid and a Dragonkin) and Sylvestris and Stormwraith (3340: a Humanoid and a Beast). The
    // types of 3347, 3485, 3487, 3488 and 3490 and the families are from WoWSims' issue 1722 (22 December 2026). No
    // family where it changes with the boss's form (the Wild King) or no item shows one.
    3337: { name: 'Bandalar, Summit Guardian', mobType: 'MobTypeHumanoid' },
    3338: { name: 'Old Gloomlurker', mobType: 'MobTypeElemental', creatureFamily: 'CreatureFamilyPlant' },
    3341: { name: 'Anara Chillwind', mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3342: { name: 'Elder Minderel', mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3343: { name: 'Tracker Stillwind', mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3344: { name: 'Ancient of Decay', mobType: 'MobTypeElemental', creatureFamily: 'CreatureFamilyPlant' },
    3345: { name: 'Gharalis the Abyssal', mobType: 'MobTypeUndead', creatureFamily: 'CreatureFamilyDinosaur' },
    3346: { name: 'Kathris the Haunted', mobType: 'MobTypeUndead' },
    // Mave, Starsong and Sendariel are Elves all fight; Baelin only in caster form.
    3347: { name: 'Council of Thorns', mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3348: { name: 'Nythus the Dreambound', mobType: 'MobTypeDragonkin', creatureFamily: 'CreatureFamilyPlant' },
    3349: { name: 'The Wild King', mobType: 'MobTypeHumanoid' },
    3483: { name: 'Well of Sorrow', mobType: 'MobTypeElemental', creatureFamily: 'CreatureFamilyAquatic' },
    3484: { name: 'Amethrax', mobType: 'MobTypeGiant', creatureFamily: 'CreatureFamilyEarthElemental' },
    3485: { name: 'Ravus and Darlissa', mobType: 'MobTypeDemon', creatureFamily: 'CreatureFamilyWinged' },
    3486: { name: 'Elder Tangleclaw', mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyFurbolg' },
    3487: { name: "Del'lynar Songwood", mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3488: { name: 'Umbrinoth', mobType: 'MobTypeDemon', creatureFamily: 'CreatureFamilyWinged' },
    3489: { name: 'Khalith the Dreadspinner', mobType: 'MobTypeBeast' },
    3490: { name: 'Sonya Darkhallow', mobType: 'MobTypeHumanoid' },
    3491: { name: 'Chillhowl', mobType: 'MobTypeBeast' },
  },
};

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

/** The raid an encounter is in; undefined for dungeon runs, and for raids not in RAID_ZONES yet. */
export const raidOf = (encounterId: number) => Object.values(RAID_ZONES).find((z) => encounterId >= z.encounters[0] && encounterId <= z.encounters[1])?.name;

/**
 * The guild whose characters the front page finds by name and whose logs ship with a release
 * (scripts/prefetch-guild-logs.ts), by its Warcraft Logs ID: WoW Forever's guilds, like its characters, aren't found
 * by name and server.
 */
export const GUILD_ID = 835949;

/** WoW Forever's servers in the guild's region (EU), by Warcraft Logs' server ID: whose guilds the name search offers. */
export const GUILD_SERVERS: Record<number, string> = { 15001: 'PvP', 15006: 'Normal', 15011: 'Roleplay', 15016: 'Roleplay PvP' };

export const game: GameProfile = { ...FOREVER, reportHost: process.env.WCL_HOST || FOREVER.reportHost };

/**
 * The game zone of each raid's Warcraft Logs encounter IDs. The sim reads it only for the Flasks of Natural Accuracy,
 * Aggression, Precision and Swiftness: their 2 % counts in Hyjal Summit and the Barrow Deeps.
 */
const ENCOUNTER_ZONES: { from: number; to: number; zoneId: number }[] = [
  { from: 3337, to: 3349, zoneId: 16597 }, // Hyjal Summit
  { from: 3483, to: 3491, zoneId: 16871 }, // The Barrow Deeps
];

/** Level, armor, creature type, family and zone of a boss, for the sim. */
export const bossInfo = (encounterId: number): BossInfo => ({
  ...game.raidBoss,
  ...game.bosses[encounterId],
  zoneId: ENCOUNTER_ZONES.find((z) => encounterId >= z.from && encounterId <= z.to)?.zoneId,
});

/** What the web UI needs to know. No secrets here: this is served to anyone. */
export const publicGameConfig = () => ({
  id: game.id,
  name: game.name,
  wclHost: game.siteHost,
  reportHost: game.reportHost,
  wowheadPath: game.wowheadPath,
});
