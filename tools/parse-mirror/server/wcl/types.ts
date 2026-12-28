// Shapes of the Warcraft Logs v1 API responses we use (only the fields we read).

export interface WclFight {
  id: number;
  boss: number;
  start_time: number;
  end_time: number;
  name: string;
  kill?: boolean;
  /** Players in the fight (5 for a dungeon). */
  size?: number;
  /** Set by raidBossesOnly on a dungeon run or a dungeon's boss: no boss fight here. */
  dungeon?: boolean;
  /** Dungeon runs: the pulls in the run. */
  dungeonPulls?: { boss: number }[];
  /** The game's map ID (Hyjal Summit 2981), not Warcraft Logs' ranking zone: see rankingZoneOf. */
  zoneID?: number;
}

export interface WclActor {
  id: number;
  name: string;
  type: string;
  icon: string;
  server?: string;
  /** Enemies: the NPC's game ID, the same in every log language. */
  guid?: number;
  fights: { id: number }[];
}

/**
 * A player, not a pet or an NPC on the raid's side. Friendly NPCs can be "Boss" actors (the Seven in Blackrock Depths
 * turn friendly). Players Warcraft Logs has no class for are "Unknown": players, but nothing can be analyzed for them.
 */
export const isPlayer = (a: Pick<WclActor, 'type'>) => a.type !== 'Pet' && a.type !== 'NPC' && a.type !== 'Boss';

export interface WclFightsResponse {
  title: string;
  lang: string;
  /** Report start/end, epoch ms. A report that ended recently may still be logging. */
  start?: number;
  end?: number;
  /** Warcraft Logs zone (raid tier) of the report. */
  zone?: number;
  fights: WclFight[];
  friendlies: WclActor[];
  enemies: WclActor[];
  friendlyPets?: (WclActor & { petOwner: number })[];
}

export interface WclTableEntry {
  guid: number;
  /** Actor id, in tables not split by ability (e.g. damage done by everyone). */
  id?: number;
  /** Class and the spec played, in the same tables ("Druid-Feral"). */
  icon?: string;
  name: string;
  abilityIcon?: string;
  total: number;
  type?: number;
  uses?: number;
  hitCount?: number;
  missCount?: number;
  /** Who the ability hit; `type` is "Boss", "NPC" or, for a player a boss had charmed, their class. */
  targets?: { name: string; type: string; total: number }[];
}

export interface WclTableEntries {
  totalTime: number;
  entries: WclTableEntry[];
}

export interface WclAura {
  guid: number;
  name: string;
  abilityIcon?: string;
  totalUptime: number;
  totalUses: number;
  /** When the aura was up (buffs/debuffs tables). */
  bands?: { startTime: number; endTime: number }[];
  /** A tank's Righteous Fury the pull says nothing about: counted as up (tank/data.ts). */
  assumed?: true;
}

export interface WclTableAuras {
  totalTime: number;
  auras: WclAura[];
}

export interface WclEvent {
  timestamp: number;
  type: string;
  sourceID?: number;
  targetID?: number;
  /** type is the spell school bitmask (32 = shadow). */
  ability?: { guid: number; name: string; type?: number; abilityIcon?: string };
  [key: string]: unknown;
}

export interface WclGear {
  id: number;
  itemLevel?: number;
  quality?: number;
  icon?: string;
  permanentEnchant?: number;
  temporaryEnchant?: number;
  gems?: { id: number }[];
}

export interface WclCombatantInfo extends WclEvent {
  type: 'combatantinfo';
  faction: number;
  gear: WclGear[];
  /** Points per talent tree (TBC-era logs). Forever logs leave it empty; normalizeCombatantInfo fills it in. */
  talents: { id: number }[];
  /** Forever: talents as game TraitNodeEntry IDs and ranks. */
  talentTree?: { id: number; rank: number; nodeID?: number }[];
  /** The WoWSims talent string, from talentTree (normalizeCombatantInfo). */
  talentsString?: string;
  /** talentTree IDs not in data/wowsims/talent-entries.json. */
  unknownTalents?: number[];
  /** Forever: a class ID (the same for every spec of a class), not a spec. */
  specID?: number;
  auras: { ability: number; name?: string; source?: number; icon?: string }[];
  /** Stamina, Intellect and Spirit at the pull, buffs included. */
  stamina?: number;
  intellect?: number;
  spirit?: number;
  hitSpell?: number;
  hitMelee?: number;
  hitRanged?: number;
  /** Expertise rating (not points), without talents or racial weapon skill. */
  expertise?: number;
}

export interface WclRanking {
  name: string;
  class: number;
  spec: number;
  total: number;
  duration: number;
  reportID: string;
  fightID: number;
  /** Missing for an anonymous player (hidden). */
  serverName?: string;
  regionName?: string;
  guildName?: string;
  itemLevel?: number;
  hidden?: boolean;
}

export interface WclRankingsResponse {
  count: number;
  hasMorePages: boolean;
  rankings: WclRanking[];
}

/** A whole raid's kill in the speed/execution rankings. */
export interface WclRaidRanking {
  reportID: string;
  fightID: number;
  /** Pull and report start, epoch ms: startTime - reportStart is the fight's start in the report. */
  startTime: number;
  reportStart: number;
  duration: number;
  /** Raid-wide damage taken over the kill. */
  damageTaken: number;
  deaths: number;
  tanks: number;
  healers: number;
  melee: number;
  ranged: number;
  size: number;
  guildName?: string;
  serverName?: string;
  regionName?: string;
}

export interface WclRaidRankingsResponse {
  count: number;
  hasMorePages: boolean;
  rankings: WclRaidRanking[];
}

export interface WclParse {
  encounterID: number;
  encounterName: string;
  spec: string;
  reportID: string;
  fightID: number;
  characterName: string;
  server: string;
  percentile: number;
  total: number;
  duration: number;
  startTime: number;
  /** Item level on the kill. */
  ilvlKeyOrPatch?: number;
  /**
   * Rank among all parses of the spec on this boss, and how many there are, when the kill was ranked: Warcraft Logs
   * locks the percentile in then, and shows that one.
   */
  rank?: number;
  outOf?: number;
  /** The same against today's parses, which today's rankings list is made of (v2 only). */
  today?: { percentile: number; rank: number; outOf: number };
  /** Warcraft Logs hasn't worked out the percentile yet (fresh rankings): `percentile` is a placeholder 0. */
  pending?: boolean;
}
