import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import {
  getAuthUserIdFromIdentity,
  getProfileByAuthUserId,
  requireIdentity,
  upsertViewerProfile,
} from "./lib/authProfile";
import { getPassageSize, MAX_PASSAGE_SIZE } from "./lib/passage";
import { getParticipant } from "./lib/permissions";

const MAX_BOOK_NAME = 200;
const MAX_SECTION = 100_000;
const MAX_INDEX = 1_000_000;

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
      sharedBook: session.sharedBook ?? null,
      passage: session.passage
        ? {
            section: session.passage.section,
            start: session.passage.start,
            end: session.passage.end,
            updatedAt: session.passage.updatedAt,
          }
        : null,
      passageSize: getPassageSize(session),
      focusBlur: session.focusBlur ?? true,
      viewerIsReading: viewerItem?.status === "reading",
    };
  },
});

/** The host or a moderator names the file the room reads. Only name, size and format are kept. */
export const shareBookServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    book: v.union(
      v.null(),
      v.object({
        name: v.string(),
        size: v.number(),
        format: v.union(v.literal("pdf"), v.literal("epub")),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const session = await getActiveSession(ctx, args.sessionId);
    await assertHostOrMod(ctx, session);

    if (!args.book) {
      await ctx.db.patch(session._id, { sharedBook: undefined, passage: undefined });
      return;
    }

    const name = args.book.name.trim().slice(0, MAX_BOOK_NAME);
    if (!name) throw new Error("The book needs a name.");
    if (!Number.isFinite(args.book.size) || args.book.size <= 0) {
      throw new Error("The book size is not valid.");
    }

    const sameBook =
      session.sharedBook?.name === name &&
      session.sharedBook.size === args.book.size &&
      session.sharedBook.format === args.book.format;

    await ctx.db.patch(session._id, {
      sharedBook: { name, size: Math.round(args.book.size), format: args.book.format },
      // A new book means the old part no longer points anywhere.
      passage: sameBook ? session.passage : undefined,
    });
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
    if (
      section < 0 ||
      section > MAX_SECTION ||
      start < 0 ||
      start > MAX_INDEX ||
      end < start ||
      end - start >= MAX_PASSAGE_SIZE * 4
    ) {
      throw new Error("That part is not valid.");
    }

    const current = session.passage;
    if (current && current.section === section && current.start === start && current.end === end) {
      return;
    }

    await ctx.db.patch(session._id, {
      passage: { section, start, end, updatedAt: Date.now() },
    });
  },
});

export const setReadingSettingsServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    passageSize: v.optional(v.number()),
    focusBlur: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const session = await getActiveSession(ctx, args.sessionId);
    await assertHostOrMod(ctx, session);

    const patch: Partial<Doc<"sessions">> = {};
    if (args.passageSize !== undefined) {
      const size = Math.min(MAX_PASSAGE_SIZE, Math.max(1, Math.round(args.passageSize)));
      patch.passageSize = size;
      // Resize the part being read now, so the change shows at once.
      if (session.passage) {
        patch.passage = {
          ...session.passage,
          end: session.passage.start + size - 1,
          updatedAt: Date.now(),
        };
      }
    }
    if (args.focusBlur !== undefined) patch.focusBlur = args.focusBlur;
    await ctx.db.patch(session._id, patch);
  },
});
