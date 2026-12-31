// Everything that depends on the game version (WoW Forever) in one place: Warcraft Logs hosts, Wowhead path and
// the bosses' level, armor and creature type. Class and spec logic lives in server/specs/, the sim in WoWSims
// (github.com/wowsims/forever, built by npm run update-wowsims).

export { RAID_ZONES, raidOf } from './raids.ts';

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

/**
 * The bosses with less armor than the others. Every hit in the log carries the target's armor at that moment; before the
 * first debuff it was 3731 or 3022 on every raid boss (67 pulls, December 2026). In fights with several bosses Vaelorian
 * and Lady Starsong have 3022 too, and the others there 3731.
 */
const CASTER_ARMOR = 3022;
/** The same by NPC ID, for the bosses that aren't their encounter's first: Vaelorian, Lady Starsong. */
const CASTER_NPCS = [250081, 250083];

// Neither the logs nor WoWSims' database give a creature's level or type. Raid bosses are level 63, with the
// sim's default 3731 armor unless their own entry says less. Add each raid boss here by encounter ID once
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
    3341: { name: 'Anara Chillwind', armor: CASTER_ARMOR, mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3342: { name: 'Elder Minderel', mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3343: { name: 'Tracker Stillwind', mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3344: { name: 'Ancient of Decay', mobType: 'MobTypeElemental', creatureFamily: 'CreatureFamilyPlant' },
    3345: { name: 'Gharalis the Abyssal', mobType: 'MobTypeUndead', creatureFamily: 'CreatureFamilyDinosaur' },
    3346: { name: 'Kathris the Haunted', mobType: 'MobTypeUndead' },
    // Mave, Starsong and Sendariel are Elves all fight; Baelin only in caster form.
    3347: { name: 'Council of Thorns', mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3348: { name: 'Nythus the Dreambound', armor: CASTER_ARMOR, mobType: 'MobTypeDragonkin', creatureFamily: 'CreatureFamilyPlant' },
    3349: { name: 'The Wild King', armor: CASTER_ARMOR, mobType: 'MobTypeHumanoid' },
    3483: { name: 'Well of Sorrow', armor: CASTER_ARMOR, mobType: 'MobTypeElemental', creatureFamily: 'CreatureFamilyAquatic' },
    3484: { name: 'Amethrax', mobType: 'MobTypeGiant', creatureFamily: 'CreatureFamilyEarthElemental' },
    3485: { name: 'Ravus and Darlissa', mobType: 'MobTypeDemon', creatureFamily: 'CreatureFamilyWinged' },
    3486: { name: 'Elder Tangleclaw', mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyFurbolg' },
    3487: { name: "Del'lynar Songwood", armor: CASTER_ARMOR, mobType: 'MobTypeHumanoid', creatureFamily: 'CreatureFamilyElf' },
    3488: { name: 'Umbrinoth', mobType: 'MobTypeDemon', creatureFamily: 'CreatureFamilyWinged' },
    3489: { name: 'Khalith the Dreadspinner', mobType: 'MobTypeBeast' },
    3490: { name: 'Sonya Darkhallow', armor: CASTER_ARMOR, mobType: 'MobTypeHumanoid' },
    3491: { name: 'Chillhowl', mobType: 'MobTypeBeast' },
  },
};

/** What changes the damage a boss takes, or how fast the raid is, in its log. */
export interface BossPhases {
  /** Its own buffs, by spell ID, and what they do to the damage it takes and to everyone's attack and cast speed. */
  buffs: { id: number; name: string; multiplier: number; speed?: number }[];
  /** A phase in which hits do 1 damage: it ends when the boss gets this buff, or the kill does. The buff table doesn't show it. */
  awayUntil?: { name: string; buff: number };
  /** With several bosses that take turns: the NPC ID of the one all this is about. The other can be damaged while it can't. */
  npc?: number;
}

/**
 * By encounter ID. The multipliers are measured: the same ability's normal hits on the boss inside the buff against
 * those outside it (December 2026; Unstable Dream 1.15 and Dreamless Waking 2.00 on 14 players, Unstable Possession 1.19
 * on 7). The other bosses' own buffs changed nothing measurable. Unstable Dream also makes the whole raid 20% faster, which no
 * buff in the log shows: swings, Auto Shots and every cast time are 1.20 times as fast in it, and as usual in Dreamless Waking.
 */
export const BOSS_PHASES: Record<number, BossPhases> = {
  // Nythus: 30 s of Unstable Dream from about 0:55, then 10 s of Dreamless Waking.
  3348: { buffs: [{ id: 1270643, name: 'Unstable Dream', multiplier: 1.15, speed: 1.2 }, { id: 1270648, name: 'Dreamless Waking', multiplier: 2 }] },
  // Gharalis: immune while Kathris is out, then Unstable Possession to the end of the kill.
  3345: { buffs: [{ id: 1287664, name: 'Unstable Possession', multiplier: 1.2 }], awayUntil: { name: 'Kathris is out', buff: 1287664 }, npc: 250075 },
  // Sonya Darkhallow: hits on her do 1 damage while her Avatar of Vengeance is out, about a minute.
  3490: { buffs: [{ id: 1292836, name: 'Avatar of Vengeance', multiplier: 0 }] },
};

/**
 * When a boss keeps the whole raid from acting, for bosses where the log shows it only in what everyone does: from the pull
 * (`atSec`), from when its health drops to a mark (`atHp`), for `sec` seconds, or until the kill ends (`closingSec`: a gap in the
 * last seconds that lasts to the end). Measured on the top players' kills of December 2026, the share of the time they were idle:
 * - Sonya, about 20 kills of two specs: under 20% before each mark, 45 to 95% for 24 s from it (her Deepening Shadows).
 * - Del'lynar, about 30 kills of three specs: under 20% before 0:45 and 1:45, 15 to 60% for 20 s after. Her Time Stop holds
 *   everyone for the last 6 to 14 s of nearly every kill.
 * How long is up to each player, so their sims sit out only the idle time in it that most of the others had too (bossBreaks).
 */
export interface BossBreaks {
  atSec?: number[];
  atHp?: number[];
  sec: number;
  closingSec?: number;
}
export const BOSS_BREAKS: Record<number, BossBreaks> = {
  3487: { atSec: [45, 105], sec: 22, closingSec: 16 },
  3490: { atHp: [75, 50, 25], sec: 28 },
};

/**
 * Debuffs with which a boss takes a player out of the fight, by encounter ID: they can't cast or shoot while it lasts, so their
 * sims can't either (wowsims-patches/logged-fears.patch). Onyxia's Bellowing Roar, 2 to 3% of a top 10 kill.
 */
export const BOSS_FEARS: Record<number, number[]> = { 251084: [22686] };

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

/**
 * An add's armor, by NPC ID. Most have 3566 (the Council's, Bandalar's, Nythus') or within 5% of it (Onyxia's whelps 3402,
 * Kathris' imps and the Foglurkers 3677). The casters among them have about what a caster boss has: Huntress Aelandra and
 * Sylandris and the Avatar of Vengeance 3022, the Corrupted Tear 2978.
 */
const ADD_ARMOR = 3566;
const CASTER_ADDS = [254160, 254161, 261108, 264891];
export const addArmor = (npc: number | undefined) => (npc !== undefined && CASTER_ADDS.includes(npc) ? CASTER_ARMOR : ADD_ARMOR);

/** A boss's own armor in a fight with several. */
export const npcArmor = (encounterId: number, npc: number | undefined) => (npc !== undefined && CASTER_NPCS.includes(npc) ? CASTER_ARMOR : bossInfo(encounterId).armor);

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
