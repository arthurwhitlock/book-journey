import type { ParticipantListItem } from "@/features/participants/types";
import type { QueueItem } from "@/features/queue/types";
import type { FocusPassage } from "./passage";

/**
 * A made-up room, so anyone can see how a session looks to its host without opening one.
 * The queue is kept in turn order with the reader first, and moves as a real one does
 * (`convex/lib/turns.ts`), but only in the browser: nothing here reaches the server.
 */

export const PREVIEW_HOST_ID = "preview-host";
const READERS = ["Maya", "Leo", "Ida", "Sam"];
const LISTENERS = ["Nora", "Eli"];

const idOf = (name: string) => `preview-${name.toLowerCase()}`;

/** The first in the list reads, everyone after them waits. */
function settle(queue: readonly QueueItem[]): QueueItem[] {
  return queue.map((item, position) => ({ ...item, position, status: position === 0 ? "reading" : "waiting" }));
}

export function previewQueue(now: number): QueueItem[] {
  return settle(
    READERS.map((name) => ({
      queueItemId: idOf(name),
      userId: idOf(name),
      name,
      position: 0,
      status: "waiting",
      joinedAt: now,
      joinedVia: "website",
    })),
  );
}

export function previewPeople(now: number): ParticipantListItem[] {
  return [
    { userId: PREVIEW_HOST_ID, name: "Host", role: "host", joinedAt: now },
    ...[...READERS, ...LISTENERS].map((name) => ({
      userId: idOf(name),
      name,
      role: "reader" as const,
      joinedAt: now,
    })),
  ];
}

/** Ends someone's turn, or skips it: they wait at the end of the queue. */
export function sendToEnd(queue: readonly QueueItem[], userId: string | undefined): QueueItem[] {
  const item = queue.find((entry) => entry.userId === userId);
  return settle(item ? [...queue.filter((entry) => entry !== item), item] : queue);
}

/** Moves someone one place back; the person after them goes first. */
export function moveBack(queue: readonly QueueItem[], userId: string): QueueItem[] {
  const at = queue.findIndex((entry) => entry.userId === userId);
  const next = queue[at + 1];
  if (at < 0 || !next) return [...queue];
  const moved = [...queue];
  moved[at + 1] = queue[at]!;
  moved[at] = next;
  return settle(moved);
}

export function putInOrder(queue: readonly QueueItem[], userIds: readonly string[]): QueueItem[] {
  const place = (item: QueueItem) => {
    const at = userIds.indexOf(item.userId);
    return at < 0 ? userIds.length : at;
  };
  return settle([...queue].sort((a, b) => place(a) - place(b)));
}

export function takeOut(queue: readonly QueueItem[], userId: string): QueueItem[] {
  return settle(queue.filter((entry) => entry.userId !== userId));
}

export function addToEnd(queue: readonly QueueItem[], person: ParticipantListItem, now: number): QueueItem[] {
  if (queue.some((entry) => entry.userId === person.userId)) return [...queue];
  const { userId, name } = person;
  return settle([
    ...queue,
    { queueItemId: userId, userId, name, position: 0, status: "waiting", joinedAt: now, joinedVia: "website" },
  ]);
}

/** A part from `start` on. The open EPUB works out where it ends; a PDF's part is `pages` long. */
export function partAt(
  { section, start, startWord }: Pick<FocusPassage, "section" | "start" | "startWord">,
  pages: number | null,
): FocusPassage {
  const part = { section, start, end: pages === null ? start : start + pages - 1 };
  return startWord ? { ...part, startWord } : part;
}

/** The next reader's part, as `stepPassageAfterTurn` in `convex/lib/passage.ts` sets it. */
export function nextPart(part: FocusPassage, pages: number | null): FocusPassage {
  if (pages === null && part.endWord) {
    // The turn ended inside a long paragraph; the next reader goes on from that sentence.
    return partAt({ section: part.section, start: part.end, startWord: part.endWord }, null);
  }
  return partAt({ section: part.section, start: part.end + 1 }, pages);
}
