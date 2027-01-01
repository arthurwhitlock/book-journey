import { v } from "convex/values";

import { collectPastBooks, collectPickableBooks } from "../src/features/sessions/lib/bookSeed";
import { internal } from "./_generated/api";
import { httpAction, internalQuery } from "./_generated/server";
import { MAX_BOOKS } from "./books";
import { botAuthorized } from "./discordQueue";
import { siteUrl } from "./lib/auraBot";
import { getProfileByAuthUserId } from "./lib/authProfile";

/**
 * My Books for the Aura app, where a book can be put on a to-do. Aura's server asks for
 * it after checking who is signed in to Aura; the same person has to have connected that
 * Aura account to BookJourney.
 */

const MAX_SESSIONS = 200;
/** As many books as the app lists. */
const MAX_LISTED = 100;

type AuraBook = { title: string; author?: string; cover?: string; url: string };

/** The person's books, last used first, or null when no account here has this Aura sign-in. */
export const shelfInternal = internalQuery({
  args: { auraUserId: v.string() },
  handler: async (ctx, { auraUserId }): Promise<AuraBook[] | null> => {
    const account = await ctx.db
      .query("authAccounts")
      .withIndex("providerAndAccountId", (q) => q.eq("provider", "aura").eq("providerAccountId", auraUserId))
      .unique();
    if (!account) return null;
    const profile = await getProfileByAuthUserId(ctx, account.userId);
    if (!profile) return [];

    const [rows, hosted, participations] = await Promise.all([
      ctx.db
        .query("books")
        .withIndex("by_ownerId_updatedAt", (q) => q.eq("ownerId", profile._id))
        .order("desc")
        .take(MAX_BOOKS),
      ctx.db
        .query("sessions")
        .withIndex("by_createdBy_createdAt", (q) => q.eq("createdBy", profile._id))
        .order("desc")
        .take(MAX_SESSIONS),
      ctx.db
        .query("participants")
        .withIndex("by_userId", (q) => q.eq("userId", profile._id))
        .order("desc")
        .take(MAX_SESSIONS),
    ]);
    const joined = await Promise.all(
      participations
        .filter((p) => p.role !== "host")
        .map(async (p) => {
          const session = await ctx.db.get(p.sessionId);
          return session && { ...session, joinedAt: p.joinedAt };
        }),
    );
    const shelf = rows.map((row) => ({ ...row, hidden: row.hidden === true, aka: row.aka ?? [] }));
    const idOf = new Map(rows.map((row) => [row.key, row._id]));
    const books = collectPickableBooks(
      shelf,
      collectPastBooks(hosted, joined.filter((session) => session !== null)),
    );
    return books.slice(0, MAX_LISTED).map((book) => {
      const id = book.onShelf ? idOf.get(book.key) : undefined;
      return {
        title: book.bookTitle,
        author: book.authorName,
        cover: book.bookCoverUrl,
        // A book that is only in a past session has no page of its own yet.
        url: `${siteUrl()}${id ? `/read?book=${encodeURIComponent(id)}` : "/dashboard"}`,
      };
    });
  },
});

export function parseShelfRequest(body: unknown): { auraUserId: string } | null {
  const id = body && typeof body === "object" ? (body as Record<string, unknown>).auraUserId : null;
  return typeof id === "string" && id.length > 0 && id.length <= 128 ? { auraUserId: id } : null;
}

/** POST /aura/shelf, called only by Aura's server. */
export const auraShelf = httpAction(async (ctx, request) => {
  if (!botAuthorized(request)) return new Response("unauthorized", { status: 401 });
  const input = parseShelfRequest(await request.json().catch(() => null));
  if (!input) return Response.json({ error: "invalid" }, { status: 400 });
  const books = await ctx.runQuery(internal.auraShelf.shelfInternal, input);
  return Response.json(
    { connected: books !== null, books: books ?? [] },
    { headers: { "cache-control": "no-store" } },
  );
});
