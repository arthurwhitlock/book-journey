import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { dropRoomBooks } from "./roomBook";

/**
 * Takes the book a session shared away from the room: its pieces, and a whole file from
 * before books were cut up. Safe to call more than once.
 */
export async function deleteSharedBookFile(ctx: MutationCtx, session: Doc<"sessions">) {
  await dropRoomBooks(ctx, session._id);
  const storageId = session.sharedBook?.storageId;
  if (!storageId) return;
  const file = await ctx.db.system.get(storageId);
  if (file) await ctx.storage.delete(storageId);
}

/** What stays of a session's book once the room can't open it anymore: which one it was. */
export function onlyItsName(book: Doc<"sessions">["sharedBook"]): Doc<"sessions">["sharedBook"] {
  return book && { name: book.name, size: book.size, format: book.format };
}
