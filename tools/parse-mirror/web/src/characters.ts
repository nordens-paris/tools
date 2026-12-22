// The search by name: a guild's characters and the list of guilds (each fetched once per page load, then matched here,
// so typing costs no requests), and the characters opened last in this browser.
import type { CharacterRef, GuildRef } from '../../shared/types.ts';
import { getCharacters, getGuilds } from './api.ts';

const lists = new Map<string, Promise<unknown>>();
/** One fetch per list; a failed one is tried again next time. */
function once<T>(key: string, fetch: () => Promise<T>): Promise<T> {
  if (!lists.has(key)) {
    const list = fetch();
    list.catch(() => lists.delete(key));
    lists.set(key, list);
  }
  return lists.get(key) as Promise<T>;
}
/** A guild's characters; our own without an ID. */
export const guildCharacters = (guild?: number) => once<CharacterRef[]>(`guild ${guild ?? 'own'}`, () => getCharacters(guild));
export const allGuilds = () => once<GuildRef[]>('guilds', getGuilds);

/** The character ID in a link to a Warcraft Logs character page. */
export const characterInLink = (text: string) => {
  const id = Number(text.match(/warcraftlogs\.com\/(?:[a-z-]+\/)?character\/id\/(\d+)/)?.[1]);
  return id > 0 ? id : undefined;
};

/** The name in a link from Warcraft Logs' own search (".../character/eu/pvp/dark%20fade"). */
export function nameInLink(text: string): string | undefined {
  const name = text.match(/warcraftlogs\.com\/(?:[a-z-]+\/)?character\/[a-z]{2}\/[^/]+\/([^/?#]+)/)?.[1];
  try {
    return name && decodeURIComponent(name);
  } catch {
    return undefined;
  }
}

/** Lower case without accents, so "bjorn" finds "Björn". */
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/ø/gi, 'o').replace(/æ/gi, 'ae').toLowerCase().trim().replace(/\s+/g, ' ');

/** Characters or guilds whose name has the text in it: the whole name first, then names and later words starting with it. */
export function matchNames<T extends { name: string }>(list: T[], text: string): T[] {
  const q = plain(text);
  if (!q) return [];
  const rank = (name: string) => (name === q ? 0 : name.startsWith(q) ? 1 : name.includes(` ${q}`) ? 2 : name.includes(q) ? 3 : 4);
  return list
    .map((c) => ({ c, r: rank(plain(c.name)) }))
    .filter((x) => x.r < 4)
    .sort((a, b) => a.r - b.r || a.c.name.localeCompare(b.c.name))
    .map((x) => x.c);
}

const RECENT_KEY = 'parse-mirror:characters';
const RECENT_KEPT = 4;

export function recentCharacters(): CharacterRef[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((c) => typeof c?.id === 'number' && typeof c.name === 'string' && typeof c.className === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberCharacter({ id, name, className }: CharacterRef) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([{ id, name, className }, ...recentCharacters().filter((c) => c.id !== id)].slice(0, RECENT_KEPT)));
  } catch {
    // Storage blocked (private window); not worth failing over.
  }
}
