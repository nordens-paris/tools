// Which of a tank's peers can be compared with on the enemy: some tanked another one (peer.otherTarget).

/** Fewer peers than this on the same enemy say little. */
export const MIN_PEERS = 3;

/** Who the advice compares with: the peers on the same enemy, and nobody when leaving the others out leaves too few. */
export function advicePeers<T extends { peer: { otherTarget?: true } }>(peers: T[]): T[] {
  const same = peers.filter((p) => !p.peer.otherTarget);
  return same.length === peers.length || same.length >= MIN_PEERS ? same : [];
}
