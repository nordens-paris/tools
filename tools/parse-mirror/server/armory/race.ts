// A WoW Forever character's race from Blizzard's official armory, for players whose log shows no racial (a Troll who
// never pressed Berserking). Forever characters have two-part names and no realms, so the page is
// worldofwarcraft.blizzard.com/<locale>/forever/<region>/armory/character/<first-last>; it embeds the character as
// JSON (characterProfileInitialState), with its class and race. The same name can be a different character in
// another region, so only the report's region is asked, and the class must match. Cached on disk: a week for a
// character found, 6 hours for one that isn't.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

// The same root as the Warcraft Logs cache (PARSE_MIRROR_CACHE, server/wcl/client.ts).
const CACHE_DIR = path.join(path.resolve(process.env.PARSE_MIRROR_CACHE ?? '.cache'), 'armory');
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 6 * 60 * 60 * 1000;
const TIMEOUT_MS = 8_000;

const LOCALES: Record<string, string> = { us: 'en-us', eu: 'en-gb', kr: 'ko-kr', tw: 'zh-tw' };
/** The sim's races (proto Race), by the armory's race name without spaces. */
const SIM_RACES = new Set(['Human', 'Dwarf', 'NightElf', 'Gnome', 'Orc', 'Undead', 'Tauren', 'Troll', 'HighOrderSkyborne', 'WindshaperSkyborne']);

interface Cached {
  className?: string;
  race?: string;
}

/** The character's class and race names from an armory page, or undefined if the page has no character. */
export function parseArmoryPage(html: string): Cached | undefined {
  const at = html.indexOf('characterProfileInitialState');
  if (at < 0) return undefined;
  const page = html.slice(at);
  const field = (key: string) => (page.match(new RegExp(`"${key}":\\{"id":\\d+,"name":"([^"]+)"`)) ?? [])[1];
  const className = field('class');
  const race = field('race');
  return className && race ? { className, race } : undefined;
}

/** The sim's race for an armory race name ("High Order Skyborne" -> "RaceHighOrderSkyborne"), if the sim has it. */
export function simRace(armoryRace: string): string | undefined {
  const key = armoryRace.replace(/[^A-Za-z]/g, '');
  return SIM_RACES.has(key) ? `Race${key}` : undefined;
}

async function lookUp(name: string, region: string): Promise<Cached> {
  const slug = name.trim().toLowerCase().replace(/\s+/g, '-');
  const file = path.join(CACHE_DIR, crypto.createHash('sha1').update(`forever:${region}:${slug}`).digest('hex') + '.json');
  try {
    const stat = await fs.stat(file);
    const cached = JSON.parse(await fs.readFile(file, 'utf8')) as Cached;
    if (Date.now() - stat.mtimeMs < (cached.race ? TTL_MS : MISS_TTL_MS)) return cached;
  } catch {
    // Not cached.
  }
  const url = `https://worldofwarcraft.blizzard.com/${LOCALES[region]}/forever/${region}/armory/character/${encodeURIComponent(slug)}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; parse-mirror)' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  // The armory answers 500 for a character it doesn't have; being refused (403, 429) or down says nothing about them.
  if (res.status > 500 || res.status === 403 || res.status === 429) return {};
  const found = res.ok ? (parseArmoryPage(await res.text()) ?? {}) : {};
  // A full or read-only disk only means asking again next time.
  await fs
    .mkdir(CACHE_DIR, { recursive: true })
    .then(() => fs.writeFile(file, JSON.stringify(found)))
    .catch(() => {});
  return found;
}

/**
 * The sim's race for a Forever character of this class in this region (us, eu, kr, tw), from the official armory.
 * Without a region (Warcraft Logs' v2 API not set up or busy) the US and EU armories are both asked, and a race is
 * only taken when they don't disagree.
 */
export async function armoryRace(name: string, region: string | undefined, className: string): Promise<string | undefined> {
  if (!name) return undefined;
  const raceIn = async (r: string) => {
    const found = await lookUp(name, r).catch(() => ({}) as Cached);
    return found.race && found.className === className ? simRace(found.race) : undefined;
  };
  const r = region?.toLowerCase();
  if (r) return LOCALES[r] ? raceIn(r) : undefined;
  const races = new Set((await Promise.all(['us', 'eu'].map(raceIn))).filter((x) => x !== undefined));
  return races.size === 1 ? [...races][0] : undefined;
}
