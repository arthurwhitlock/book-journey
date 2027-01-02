import { ConvexError, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  httpAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { botAuthorized } from "./discordQueue";
import { getAuthUserIdFromIdentity, getProfileByAuthUserId, getViewerProfile } from "./lib/authProfile";

/**
 * How many pages someone read of a book on a day, for the to-do in Aura that the book is on.
 *
 * Only a number, only for people who connected Aura, and only for as long as Aura may still
 * ask for it. Which pages they were stays on the reader's device.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** Aura fills in today and the day before. */
export const KEPT_DAYS = 7;
const MAX_PAGES_A_DAY = 5000;
const CLEANUP_BATCH = 500;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const dayAt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The reader's own date can be a day off from the server's. */
function isAroundToday(day: string) {
  const now = Date.now();
  return DAY.test(day) && day >= dayAt(now - DAY_MS) && day <= dayAt(now + DAY_MS);
}

async function hasAura(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const account = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", userId).eq("provider", "aura"))
    .first();
  return account !== null;
}

/** Whether the viewer's pages are counted for Aura too. */
export const goesToAuraServer = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    return identity !== null && hasAura(ctx, getAuthUserIdFromIdentity(identity));
  },
});

/** `by` more pages of a book on the viewer's shelf were read on their `day`; fewer after a correction. */
export const addPagesServer = mutation({
  args: { bookId: v.id("books"), day: v.string(), by: v.number() },
  handler: async (ctx, { bookId, day, by }) => {
    const profile = await getViewerProfile(ctx);
    if (!profile || !(await hasAura(ctx, profile.authUserId))) return;
    const book = await ctx.db.get(bookId);
    if (!book || book.ownerId !== profile._id) throw new ConvexError("That book isn't on your shelves.");
    if (book.hidden) return;
    if (!Number.isInteger(by) || Math.abs(by) > MAX_PAGES_A_DAY || !isAroundToday(day)) {
      throw new ConvexError("That isn't a count of pages.");
    }
    const kept = await ctx.db
      .query("readingDays")
      .withIndex("by_bookId_day", (q) => q.eq("bookId", bookId).eq("day", day))
      .unique();
    const pages = Math.min(MAX_PAGES_A_DAY, Math.max(0, (kept?.pages ?? 0) + by));
    if (kept) await ctx.db.patch(kept._id, { pages });
    else if (pages > 0) await ctx.db.insert("readingDays", { ownerId: profile._id, bookId, day, pages });
  },
});

type AuraReadingDay = { book: Id<"books">; day: string; pages: number };

/** What was read since `from`, or null when no account here has this Aura sign-in. */
export const sinceInternal = internalQuery({
  args: { auraUserId: v.string(), from: v.string() },
  handler: async (ctx, { auraUserId, from }): Promise<AuraReadingDay[] | null> => {
    const account = await ctx.db
      .query("authAccounts")
      .withIndex("providerAndAccountId", (q) => q.eq("provider", "aura").eq("providerAccountId", auraUserId))
      .unique();
    if (!account) return null;
    const profile = await getProfileByAuthUserId(ctx, account.userId);
    if (!profile) return [];
    const rows = await ctx.db
      .query("readingDays")
      .withIndex("by_ownerId_day", (q) => q.eq("ownerId", profile._id).gte("day", from))
      .take(200);
    return rows.map(({ bookId, day, pages }) => ({ book: bookId, day, pages }));
  },
});

export function parsePagesRequest(body: unknown): { auraUserId: string; from: string } | null {
  if (!body || typeof body !== "object") return null;
  const { auraUserId: id, from } = body as Record<string, unknown>;
  if (typeof id !== "string" || id.length === 0 || id.length > 128) return null;
  return typeof from === "string" && DAY.test(from) ? { auraUserId: id, from } : null;
}

/** POST /aura/pages, called only by Aura's server. */
export const auraPages = httpAction(async (ctx, request) => {
  if (!botAuthorized(request)) return new Response("unauthorized", { status: 401 });
  const input = parsePagesRequest(await request.json().catch(() => null));
  if (!input) return Response.json({ error: "invalid" }, { status: 400 });
  const days = await ctx.runQuery(internal.readingDays.sinceInternal, input);
  return Response.json(
    { connected: days !== null, days: days ?? [] },
    { headers: { "cache-control": "no-store" } },
  );
});

/** Every day: what Aura no longer asks for goes. */
export const cleanupInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db
      .query("readingDays")
      .withIndex("by_day", (q) => q.lt("day", dayAt(Date.now() - KEPT_DAYS * DAY_MS)))
      .take(CLEANUP_BATCH);
    await Promise.all(old.map((row) => ctx.db.delete(row._id)));
    if (old.length === CLEANUP_BATCH) await ctx.scheduler.runAfter(0, internal.readingDays.cleanupInternal, {});
  },
});

/** Goes with a book that leaves the shelf, or with the whole account. */
export async function forgetBookPages(ctx: MutationCtx, bookId: Id<"books">) {
  const rows = await ctx.db
    .query("readingDays")
    .withIndex("by_bookId_day", (q) => q.eq("bookId", bookId))
    .collect();
  await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
}
