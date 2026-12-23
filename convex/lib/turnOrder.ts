/**
 * Whose turn comes when. The site, the Discord message and the turns themselves all use
 * this one order: whoever reads now is first, and the turn goes down the list from there.
 */

type Turn = {
  status: "waiting" | "reading" | "done";
  isSkipped?: boolean;
  /** Set while they are away, as the server keeps it and as the site gets it. */
  awaySince?: number;
  isAway?: boolean;
};

/** Someone the turn can go to: waiting, here, and not sitting out. */
export function canReadNext(item: Turn) {
  return item.status === "waiting" && !item.isSkipped && !item.awaySince && !item.isAway;
}

const RANK = { reading: 0, waiting: 1, done: 2 } as const;

/** The queue from the top: the reader, everyone who waits, then those who are done. */
export function inTurnOrder<T extends Turn & { position: number }>(queue: readonly T[]): T[] {
  return [...queue].sort((a, b) => RANK[a.status] - RANK[b.status] || a.position - b.position);
}

/** Who reads after the one reading now: the first in the list who can. */
export function nextInTurn<T extends Turn & { position: number }>(queue: readonly T[]): T | null {
  return inTurnOrder(queue).find(canReadNext) ?? null;
}
