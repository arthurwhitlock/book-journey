import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const MAX_PASSAGE_SIZE = 20;

/** Paragraphs per turn for EPUB, pages per turn for PDF. */
export function getPassageSize(session: Pick<Doc<"sessions">, "passageSize" | "sharedBook">) {
  const fallback = session.sharedBook?.format === "pdf" ? 1 : 3;
  const size = session.passageSize ?? fallback;
  return Math.min(MAX_PASSAGE_SIZE, Math.max(1, Math.round(size)));
}

/**
 * Move the part forward when a reader finishes their turn. The server only
 * counts forward; each reader's device knows where a chapter ends and moves a
 * part that runs past it into the next chapter (and writes that back).
 */
export async function stepPassageAfterTurn(ctx: MutationCtx, session: Doc<"sessions">) {
  if (!session.passage) return;
  const size = getPassageSize(session);
  const start = session.passage.end + 1;
  await ctx.db.patch(session._id, {
    passage: {
      section: session.passage.section,
      start,
      end: start + size - 1,
      updatedAt: Date.now(),
    },
  });
}
