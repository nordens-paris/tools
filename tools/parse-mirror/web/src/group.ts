// Words for who the fight is compared with ("Top 10" / "Peer", "top players" / "players a step
// ahead"), so every panel says the same thing.
import { createContext, useContext } from 'react';

import type { ComparisonGroup } from '../../shared/types.ts';

export const GroupContext = createContext<Pick<ComparisonGroup, 'short' | 'players' | 'got'>>({ short: 'Top 10', players: 'top players' });

const NOUNS: Record<string, string> = { 'Top 10': 'the top 10', Peer: 'the peers', Ref: 'the other players', Sim: 'your sim' };

export function useGroup() {
  const g = useContext(GroupContext);
  // "Top 10" reads as a noun on its own; "Peer" needs one ("the peers").
  const all = NOUNS[g.short] ?? 'the peers';
  const noun = g.got ? `${g.got} of ${all}` : all;
  return { ...g, noun, Noun: noun[0].toUpperCase() + noun.slice(1) };
}
