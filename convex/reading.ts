import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import {
  getAuthUserIdFromIdentity,
  getProfileByAuthUserId,
  requireIdentity,
  upsertViewerProfile,
} from "./lib/authProfile";
import {
  clampPassageWords,
  getPassageSize,
  getPassageWords,
  isMeasuredInWords,
  MAX_PASSAGE_SIZE,
} from "./lib/passage";
import { getParticipant } from "./lib/permissions";
import { deleteSharedBookFile, MAX_SHARED_BOOK_BYTES } from "./lib/sharedBook";

const MAX_BOOK_NAME = 200;
const MAX_SECTION = 100_000;
const MAX_INDEX = 1_000_000;
/** Most paragraphs in one part; a list or a table can have a word or two in each. */
const MAX_PART_BLOCKS = 1000;

async function getActiveSession(ctx: MutationCtx, sessionId: Id<"sessions">) {
  const session = await ctx.db.get(sessionId);
  if (!session) throw new Error("Session not found.");
  if (session.status === "ended") throw new Error("Session has ended.");
  return session;
}

async function isCurrentReader(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
  userId: Id<"profiles">,
) {
  const item = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", userId))
    .unique();
  return item?.status === "reading";
}

async function assertHostOrMod(ctx: MutationCtx, session: Doc<"sessions">) {
  const viewer = await upsertViewerProfile(ctx);
  const participant = await getParticipant(ctx, session._id, viewer._id);
  if (participant?.role !== "host" && participant?.role !== "moderator") {
    throw new Error("Only the host or a moderator can change this.");
  }
  return viewer;
}

/** What every device in the room needs to follow the same part of the same book. */
export const getReadingStateServer = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const identity = await requireIdentity(ctx);
    const session = await ctx.db.get(args.sessionId);
    if (!session) return null;
    const viewer = await getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
    const room = session.roomId ? await ctx.db.get(session.roomId) : null;
    const viewerItem = viewer
      ? await ctx.db
          .query("queueItems")
          .withIndex("by_sessionId_userId", (q) =>
            q.eq("sessionId", args.sessionId).eq("userId", viewer._id),
          )
          .unique()
      : null;

    return {
      roomName: room?.name ?? null,
      // The file's storage id stays on the server; the link comes from getSharedBookUrlServer.
      sharedBook: session.sharedBook
        ? {
            name: session.sharedBook.name,
            size: session.sharedBook.size,
            format: session.sharedBook.format,
            hasFile: Boolean(session.sharedBook.storageId),
          }
        : null,
      passage: session.passage
        ? {
            section: session.passage.section,
            start: session.passage.start,
            end: session.passage.end,
            startWord: session.passage.startWord,
            endWord: session.passage.endWord,
            updatedAt: session.passage.updatedAt,
          }
        : null,
      passageSize: getPassageSize(session),
      passageWords: getPassageWords(session),
      focusBlur: session.focusBlur ?? true,
      showEveryonePartFullScreen: session.showEveryonePartFullScreen ?? false,
      allowPartFullScreen: session.allowPartFullScreen ?? true,
      readingPace: session.readingPace ?? "medium",
      viewerIsReading: viewerItem?.status === "reading",
    };
  },
});

/** The host or a moderator gets a one-time link to upload the room's book file. */
export const generateBookUploadUrlServer = mutation({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await getActiveSession(ctx, args.sessionId);
    await assertHostOrMod(ctx, session);
    return await ctx.storage.generateUploadUrl();
  },
});

/**
 * The host or a moderator sets the book the room reads. With `storageId`, the file
 * they uploaded is shared with the room's participants until the book changes or the
 * session ends. Without it, only the name, size and format are kept.
 */
export const shareBookServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    book: v.union(
      v.null(),
      v.object({
        name: v.string(),
        size: v.number(),
        format: v.union(v.literal("pdf"), v.literal("epub")),
        storageId: v.optional(v.id("_storage")),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const session = await getActiveSession(ctx, args.sessionId);
    await assertHostOrMod(ctx, session);

    if (!args.book) {
      await deleteSharedBookFile(ctx, session);
      await ctx.db.patch(session._id, { sharedBook: undefined, passage: undefined });
      return;
    }

    const name = args.book.name.trim().slice(0, MAX_BOOK_NAME);
    const storageId = args.book.storageId;
    const rejectUpload = async (message: string) => {
      if (storageId && storageId !== session.sharedBook?.storageId) {
        const file = await ctx.db.system.get(storageId);
        if (file) await ctx.storage.delete(storageId);
      }
      throw new Error(message);
    };
    if (!name) await rejectUpload("The book needs a name.");
    if (!Number.isFinite(args.book.size) || args.book.size <= 0) {
      await rejectUpload("The book size is not valid.");
    }
    const size = Math.round(args.book.size);

    if (storageId) {
      const file = await ctx.db.system.get(storageId);
      if (!file) await rejectUpload("The uploaded book was not found. Try sharing it again.");
      else if (file.size !== size || file.size > MAX_SHARED_BOOK_BYTES) {
        await rejectUpload("The uploaded file doesn't match the open book. Try sharing it again.");
      }
    }

    const sameBook =
      session.sharedBook?.name === name &&
      session.sharedBook.size === size &&
      session.sharedBook.format === args.book.format;

    // Keep the old file when the same book is named again without a new upload.
    const nextStorageId = storageId ?? (sameBook ? session.sharedBook?.storageId : undefined);
    if (session.sharedBook?.storageId && session.sharedBook.storageId !== nextStorageId) {
      await deleteSharedBookFile(ctx, session);
    }

    await ctx.db.patch(session._id, {
      sharedBook: { name, size, format: args.book.format, storageId: nextStorageId },
      // A new book means the old part no longer points anywhere.
      passage: sameBook ? session.passage : undefined,
    });
  },
});

/**
 * A download link for the room's book file, for the session's participants only.
 * Returns null when there is no shared file or the session has ended.
 */
export const getSharedBookUrlServer = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const identity = await requireIdentity(ctx);
    const session = await ctx.db.get(args.sessionId);
    const storageId = session?.sharedBook?.storageId;
    if (!session || session.status === "ended" || !storageId) return null;
    const viewer = await getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
    if (!viewer) return null;
    const participant = await getParticipant(ctx, session._id, viewer._id);
    if (!participant) return null;
    return await ctx.storage.getUrl(storageId);
  },
});

/**
 * Set the part being read. The host, a moderator, or the reader whose turn it is
 * can set it; readers' devices also use this to move a part into the next chapter.
 */
export const setPassageServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    section: v.number(),
    start: v.number(),
    end: v.number(),
    startWord: v.optional(v.number()),
    endWord: v.optional(v.number()),
    /**
     * Set when a device only works out where the current part ends: the start it worked
     * from. The write is dropped when the part has moved on in the meantime.
     */
    workedOutFrom: v.optional(
      v.object({ section: v.number(), start: v.number(), startWord: v.number() }),
    ),
  },
  handler: async (ctx, args) => {
    const session = await getActiveSession(ctx, args.sessionId);
    const viewer = await upsertViewerProfile(ctx);
    const participant = await getParticipant(ctx, session._id, viewer._id);
    const canControl = participant?.role === "host" || participant?.role === "moderator";
    if (!canControl && !(participant && (await isCurrentReader(ctx, session._id, viewer._id)))) {
      throw new Error("Only the host, a moderator or the current reader can move the part.");
    }
    if (!session.sharedBook) {
      throw new Error("Pick the room's book first.");
    }

    const section = Math.round(args.section);
    const start = Math.round(args.start);
    const end = Math.round(args.end);
    const startWord = Math.round(args.startWord ?? 0);
    const endWord = args.endWord === undefined ? undefined : Math.round(args.endWord);
    if (
      section < 0 ||
      section > MAX_SECTION ||
      start < 0 ||
      start > MAX_INDEX ||
      end < start ||
      end - start >= MAX_PART_BLOCKS ||
      startWord < 0 ||
      startWord > MAX_INDEX ||
      (endWord !== undefined &&
        (endWord < 1 || endWord > MAX_INDEX || (end === start && endWord <= startWord)))
    ) {
      throw new Error("That part is not valid.");
    }

    const current = session.passage;
    if (current && args.workedOutFrom) {
      const from = args.workedOutFrom;
      if (
        current.section !== from.section ||
        current.start !== from.start ||
        (current.startWord ?? 0) !== from.startWord
      ) {
        return;
      }
    }
    if (current && current.section === section && current.start === start) {
      // A page opened before parts were measured in words would put its own end back.
      if (isMeasuredInWords(session) && args.startWord === undefined) return;
      if (
        current.end === end &&
        (current.startWord ?? 0) === startWord &&
        current.endWord === endWord
      ) {
        return;
      }
    }

    await ctx.db.patch(session._id, {
      passage: {
        section,
        start,
        end,
        ...(startWord > 0 ? { startWord } : {}),
        ...(endWord !== undefined ? { endWord } : {}),
        updatedAt: Date.now(),
      },
    });
  },
});

export const setReadingSettingsServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    passageSize: v.optional(v.number()),
    passageWords: v.optional(v.number()),
    focusBlur: v.optional(v.boolean()),
    showEveryonePartFullScreen: v.optional(v.boolean()),
    allowPartFullScreen: v.optional(v.boolean()),
    readingPace: v.optional(
      v.union(v.literal("off"), v.literal("min"), v.literal("medium"), v.literal("max")),
    ),
  },
  handler: async (ctx, args) => {
    const session = await getActiveSession(ctx, args.sessionId);
    await assertHostOrMod(ctx, session);

    const patch: Partial<Doc<"sessions">> = {};
    if (args.passageSize !== undefined) {
      const size = Math.min(MAX_PASSAGE_SIZE, Math.max(1, Math.round(args.passageSize)));
      patch.passageSize = size;
      // Resize the part being read now, so the change shows at once.
      if (session.passage && !isMeasuredInWords(session)) {
        patch.passage = {
          ...session.passage,
          end: session.passage.start + size - 1,
          updatedAt: Date.now(),
        };
      }
    }
    // Devices work out the current part's new end themselves.
    if (args.passageWords !== undefined) patch.passageWords = clampPassageWords(args.passageWords);
    if (args.focusBlur !== undefined) patch.focusBlur = args.focusBlur;
    if (args.showEveryonePartFullScreen !== undefined) {
      patch.showEveryonePartFullScreen = args.showEveryonePartFullScreen;
    }
    if (args.allowPartFullScreen !== undefined) patch.allowPartFullScreen = args.allowPartFullScreen;
    if (args.readingPace !== undefined) patch.readingPace = args.readingPace;
    await ctx.db.patch(session._id, patch);
  },
});
