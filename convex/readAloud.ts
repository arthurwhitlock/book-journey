import { ConvexError, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { getAuthUserIdFromIdentity, getProfileByAuthUserId } from "./lib/authProfile";
import { hasPlus } from "./lib/plus";

/**
 * Book Journey Plus, read aloud: totals of what someone read aloud on their
 * own, per book. Only counts arrive here; the audio never reaches BookJourney.
 */

const MAX_KEY = 300;
const MAX_TITLE = 200;
// One report covers at most a few pages, so anything bigger is a mistake.
const MAX_WORDS_PER_REPORT = 5000;
const MAX_PAGES_PER_REPORT = 20;
const MAX_SECONDS_PER_REPORT = 2 * 60 * 60;

async function viewerProfileId(ctx: { auth: MutationCtx["auth"]; db: MutationCtx["db"] }) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const profile = await getProfileByAuthUserId(ctx as MutationCtx, getAuthUserIdFromIdentity(identity));
  return profile?._id ?? null;
}

function clampInt(value: number, max: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.round(value)));
}

async function progressRow(ctx: MutationCtx, userId: Id<"profiles">, bookKey: string) {
  return ctx.db
    .query("readAloudProgress")
    .withIndex("by_userId_bookKey", (q) => q.eq("userId", userId).eq("bookKey", bookKey))
    .unique();
}

/** Adds what was just read aloud to this book's totals. Plus only. */
export const recordServer = mutation({
  args: {
    bookKey: v.string(),
    title: v.string(),
    words: v.number(),
    pages: v.number(),
    seconds: v.number(),
    finished: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const userId = await viewerProfileId(ctx);
    if (!userId) throw new ConvexError("Sign in first.");
    if (!(await hasPlus(ctx, userId))) throw new ConvexError("Read aloud comes with Book Journey Plus.");
    const bookKey = args.bookKey.trim().slice(0, MAX_KEY);
    if (!bookKey) return null;
    const title = args.title.trim().slice(0, MAX_TITLE) || "Untitled";
    const words = clampInt(args.words, MAX_WORDS_PER_REPORT);
    const pages = clampInt(args.pages, MAX_PAGES_PER_REPORT);
    const seconds = clampInt(args.seconds, MAX_SECONDS_PER_REPORT);
    const now = Date.now();
    const row = await progressRow(ctx, userId, bookKey);
    if (row) {
      await ctx.db.patch(row._id, {
        title,
        words: row.words + words,
        pages: row.pages + pages,
        seconds: row.seconds + seconds,
        ...(args.finished && !row.finishedAt ? { finishedAt: now } : {}),
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("readAloudProgress", {
        userId,
        bookKey,
        title,
        words,
        pages,
        seconds,
        ...(args.finished ? { finishedAt: now } : {}),
        updatedAt: now,
      });
    }
    return null;
  },
});

/** This book's read-aloud totals for the signed-in reader. */
export const getMineServer = query({
  args: { bookKey: v.string() },
  handler: async (ctx, { bookKey }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const profile = await getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
    if (!profile) return null;
    const row = await ctx.db
      .query("readAloudProgress")
      .withIndex("by_userId_bookKey", (q) => q.eq("userId", profile._id).eq("bookKey", bookKey.slice(0, MAX_KEY)))
      .unique();
    if (!row) return null;
    return { words: row.words, pages: row.pages, seconds: row.seconds, finishedAt: row.finishedAt ?? null };
  },
});

/** Removes someone's read-aloud totals, when their account is deleted. */
export async function deleteReadAloudOf(ctx: MutationCtx, userId: Id<"profiles">) {
  const rows = await ctx.db
    .query("readAloudProgress")
    .withIndex("by_userId_bookKey", (q) => q.eq("userId", userId))
    .collect();
  for (const row of rows) await ctx.db.delete(row._id);
}
