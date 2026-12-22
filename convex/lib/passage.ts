import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const MAX_PASSAGE_SIZE = 20;
export const DEFAULT_PASSAGE_WORDS = 100;
export const MIN_PASSAGE_WORDS = 50;
export const MAX_PASSAGE_WORDS = 600;

/** EPUB parts are measured in words, PDF parts in pages (a PDF's text isn't read). */
export function isMeasuredInWords(session: Pick<Doc<"sessions">, "sharedBook">) {
  return session.sharedBook?.format !== "pdf";
}

/** Pages per turn for PDF. */
export function getPassageSize(session: Pick<Doc<"sessions">, "passageSize">) {
  return Math.min(MAX_PASSAGE_SIZE, Math.max(1, Math.round(session.passageSize ?? 1)));
}

/** About how many words one turn has, for EPUB. */
export function getPassageWords(session: Pick<Doc<"sessions">, "passageWords">) {
  return clampPassageWords(session.passageWords ?? DEFAULT_PASSAGE_WORDS);
}

export function clampPassageWords(words: number) {
  return Math.min(MAX_PASSAGE_WORDS, Math.max(MIN_PASSAGE_WORDS, Math.round(words)));
}

/**
 * Move the part forward when a reader finishes their turn. The server only counts
 * forward. For EPUB it knows where the next part starts, and readers' devices, which have
 * the text, work out where it ends (or that it starts in the next chapter) and write that
 * back.
 */
export async function stepPassageAfterTurn(ctx: MutationCtx, session: Doc<"sessions">) {
  const { passage } = session;
  if (!passage) return;
  let next: { start: number; end: number; startWord?: number };
  if (!isMeasuredInWords(session)) {
    const start = passage.end + 1;
    next = { start, end: start + getPassageSize(session) - 1 };
  } else if (passage.endWord) {
    // The turn ended inside a long paragraph; the next reader goes on from that sentence.
    next = { start: passage.end, end: passage.end, startWord: passage.endWord };
  } else {
    next = { start: passage.end + 1, end: passage.end + 1 };
  }
  await ctx.db.patch(session._id, {
    passage: { section: passage.section, ...next, updatedAt: Date.now() },
  });
}
