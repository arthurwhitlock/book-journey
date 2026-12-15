import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/** Same limit as the reader on the device: a book file of at most 100 MB. */
export const MAX_SHARED_BOOK_BYTES = 100 * 1024 * 1024;

/** Delete the book file a session shared, if it has one. Safe to call more than once. */
export async function deleteSharedBookFile(ctx: MutationCtx, session: Doc<"sessions">) {
  const storageId = session.sharedBook?.storageId;
  if (!storageId) return;
  const file = await ctx.db.system.get(storageId);
  if (file) await ctx.storage.delete(storageId);
}
