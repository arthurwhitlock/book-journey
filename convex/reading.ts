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
import { setRoomPart } from "./lib/roomBook";
import { deleteSharedBookFile } from "./lib/sharedBook";

const MAX_SECTION = 100_000;
const MAX_INDEX = 1_000_000;
/** Most paragraphs in one part; a list or a table can have a word or two in each. */
const MAX_PART_BLOCKS = 1000;

export async function getActiveSession(ctx: MutationCtx, sessionId: Id<"sessions">) {
  const session = await ctx.db.get(sessionId);
  if (!session) throw new Error("Session not found.");
  if (session.status === "ended") throw new Error("Session has ended.");
  return session;
}

export async function assertHostOrMod(ctx: MutationCtx, session: Doc<"sessions">) {
  const viewer = await upsertViewerProfile(ctx);
  const participant = await getParticipant(ctx, session._id, viewer._id);
  if (participant?.role !== "host" && participant?.role !== "moderator") {
    throw new Error("Only the host or a moderator can change this.");
  }
  return viewer;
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
      sharedBook: session.sharedBook
        ? {
            name: session.sharedBook.name,
            size: session.sharedBook.size,
            format: session.sharedBook.format,
            // Pages opened before books were cut up ask for a file when this is true.
            hasFile: false,
            /** The room sees the pages around the part (roomBook.getRoomPagesServer). */
            hasPages: Boolean(session.sharedBook.roomBookId),
            /** A Free book: anyone in the room can open all of it (getFreeBookUrlServer). */
            isFree: Boolean(session.sharedBook.freeBookId),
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

/** Takes the room's book away. Setting one is in roomBook.ts. */
export const shareBookServer = mutation({
  args: { sessionId: v.id("sessions"), book: v.null() },
  handler: async (ctx, args) => {
    const session = await getActiveSession(ctx, args.sessionId);
    await assertHostOrMod(ctx, session);
    await deleteSharedBookFile(ctx, session);
    await ctx.db.patch(session._id, { sharedBook: undefined, passage: undefined });
  },
});

/**
 * Was a download link for the room's book file. Nobody gets one anymore; it only stays for
 * pages opened before that, which then ask for the person's own copy.
 */
export const getSharedBookUrlServer = query({
  args: { sessionId: v.id("sessions") },
  returns: v.null(),
  handler: async () => null,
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

    // A book in pieces: the server works out the part itself, and moves what the room sees.
    if (session.sharedBook.roomBookId) {
      if (args.workedOutFrom) return;
      await setRoomPart(ctx, session, { section, start, startWord }, canControl ? "room" : "reader");
      return;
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
    // Without the book in pieces, devices work out the current part's new end themselves.
    if (args.passageWords !== undefined) patch.passageWords = clampPassageWords(args.passageWords);
    if (args.focusBlur !== undefined) patch.focusBlur = args.focusBlur;
    if (args.showEveryonePartFullScreen !== undefined) {
      patch.showEveryonePartFullScreen = args.showEveryonePartFullScreen;
    }
    if (args.allowPartFullScreen !== undefined) patch.allowPartFullScreen = args.allowPartFullScreen;
    if (args.readingPace !== undefined) patch.readingPace = args.readingPace;
    await ctx.db.patch(session._id, patch);
    if (session.passage && (args.passageSize !== undefined || args.passageWords !== undefined)) {
      await setRoomPart(ctx, { ...session, ...patch }, session.passage);
    }
  },
});
