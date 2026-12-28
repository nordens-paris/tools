// Survival hunters are played from range or in melee, and both reach the top 10. What one of them casts says little
// about the other, so each is compared with the players who do it the same way.
import type { PlayerFight } from './types.ts';

export type PlayStyle = 'melee' | 'ranged';

/** Fewer players than this who play your way are too few to go by. */
const MIN_PEERS = 3;

const damageOf = (p: PlayerFight, name: string) => p.abilityDamage?.find((a) => a.name === name)?.damage ?? 0;

/** From range or in melee, by which white attack did more. Undefined for every class with one way, and without damage per ability. */
export function playStyle(p: PlayerFight): PlayStyle | undefined {
  if (p.className !== 'Hunter') return undefined;
  const [shots, swings] = [damageOf(p, 'Auto Shot'), damageOf(p, 'Melee')];
  return shots || swings ? (shots > swings ? 'ranged' : 'melee') : undefined;
}

export interface LikeYou {
  /** Who to compare with: those of the group who play your way, or all of them. */
  peers: PlayerFight[];
  /** How the peers play, after "top players": only set when the rest of the group plays another way and was left out. */
  noun?: 'in melee' | 'at range';
  /** The ones who play the other way. */
  others: PlayerFight[];
  /** Your way of playing, when anyone in the group plays the other way. */
  style?: PlayStyle;
}

/** The part of a group that plays your way. With too few of them, it's the whole group (`noun` undefined), and `others` says how many differ. */
export function likeYou(you: PlayerFight, top: PlayerFight[]): LikeYou {
  const style = playStyle(you);
  const others = style ? top.filter((p) => (playStyle(p) ?? style) !== style) : [];
  if (!style || !others.length) return { peers: top, others: [] };
  const same = top.filter((p) => !others.includes(p));
  if (same.length < MIN_PEERS) return { peers: top, others, style };
  return { peers: same, noun: style === 'melee' ? 'in melee' : 'at range', others, style };
}
