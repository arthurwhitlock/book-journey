import { ConvexError, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { getAuthUserIdFromIdentity, getProfileByAuthUserId, upsertViewerProfile } from "./lib/authProfile";
import { forgetBookPages } from "./readingDays";

export const MAX_BOOKS = 300;
const MAX_TITLE = 200;
const MAX_AUTHOR = 120;
const MAX_URL = 2000;
const MAX_SYNOPSIS = 2000;

function clean(value: string | undefined, max: number) {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

export function bookKey(title: string, authorName?: string) {
  return `${title.trim().toLowerCase()}|${(authorName ?? "").trim().toLowerCase()}`;
}

const fileValidator = v.object({
  name: v.string(),
  size: v.number(),
  format: v.union(v.literal("epub"), v.literal("pdf")),
});

/** Everything on the viewer's own shelves, newest first, hidden rows included. */
export const listMyBooksServer = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const profile = await getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
    if (!profile) return [];
    const rows = await ctx.db
      .query("books")
      .withIndex("by_ownerId_updatedAt", (q) => q.eq("ownerId", profile._id))
      .order("desc")
      .take(MAX_BOOKS);
    return rows.map((row) => ({
      id: row._id,
      key: row.key,
      title: row.title,
      authorName: row.authorName,
      coverUrl: row.coverUrl,
      synopsis: row.synopsis,
      file: row.file,
      /** The file is kept on the server, so any device can open it. */
      hasServerFile: Boolean(row.fileStorageId),
      hidden: row.hidden === true,
      aka: row.aka ?? [],
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  },
});

type AddBookArgs = {
  title: string;
  authorName?: string;
  coverUrl?: string;
  synopsis?: string;
  file?: { name: string; size: number; format: "epub" | "pdf" };
  /** A file kept on the server for this book (Free books only). */
  fileStorageId?: Id<"_storage">;
};

/** Adds or updates a book on the signed-in viewer's shelves and returns its id. */
export async function addBookForViewer(ctx: MutationCtx, args: AddBookArgs): Promise<Id<"books">> {
  const profile = await upsertViewerProfile(ctx);
  const title = clean(args.title, MAX_TITLE);
  if (!title) throw new ConvexError("A book needs a title.");
  const authorName = clean(args.authorName, MAX_AUTHOR);
  const coverUrl = clean(args.coverUrl, MAX_URL);
  if (coverUrl && !/^https?:\/\//i.test(coverUrl)) throw new ConvexError("The cover must be a web address.");
  const synopsis = clean(args.synopsis, MAX_SYNOPSIS);
  const file = args.file
    ? { name: args.file.name.slice(0, 200), size: Math.max(0, args.file.size), format: args.file.format }
    : undefined;
  const key = bookKey(title, authorName);
  const now = Date.now();

  const existing = await ctx.db
    .query("books")
    .withIndex("by_ownerId_key", (q) => q.eq("ownerId", profile._id).eq("key", key))
    .first();
  if (existing) {
    await ctx.db.patch(existing._id, {
      title,
      authorName,
      coverUrl: coverUrl ?? existing.coverUrl,
      synopsis: synopsis ?? existing.synopsis,
      file: file ?? existing.file,
      fileStorageId: args.fileStorageId ?? existing.fileStorageId,
      hidden: false,
      updatedAt: now,
    });
    return existing._id;
  }

  const count = (
    await ctx.db
      .query("books")
      .withIndex("by_ownerId_updatedAt", (q) => q.eq("ownerId", profile._id))
      .take(MAX_BOOKS)
  ).length;
  if (count >= MAX_BOOKS) throw new ConvexError("Your shelves are full. Take a book off first.");

  return await ctx.db.insert("books", {
    ownerId: profile._id,
    key,
    title,
    authorName,
    coverUrl,
    synopsis,
    file,
    fileStorageId: args.fileStorageId,
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Puts a book on the viewer's shelves, or updates the one with the same title and
 * author (and brings it back if it was taken off).
 */
export const addBookServer = mutation({
  args: {
    title: v.string(),
    authorName: v.optional(v.string()),
    coverUrl: v.optional(v.string()),
    synopsis: v.optional(v.string()),
    file: v.optional(fileValidator),
  },
  handler: async (ctx, args) => await addBookForViewer(ctx, args),
});

/** A link to the book's file kept on the server, for the owner only; null when it has none. */
export const getBookFileUrlServer = query({
  args: { bookId: v.id("books") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const profile = await getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
    const book = await ctx.db.get(args.bookId);
    if (!profile || !book || book.ownerId !== profile._id || book.hidden || !book.fileStorageId) return null;
    return await ctx.storage.getUrl(book.fileStorageId);
  },
});

/** Notes that a file for this book was added on a device (the file stays there). */
export const setBookFileServer = mutation({
  args: { bookId: v.id("books"), file: v.optional(fileValidator) },
  handler: async (ctx, args) => {
    const profile = await upsertViewerProfile(ctx);
    const book = await ctx.db.get(args.bookId);
    if (!book || book.ownerId !== profile._id) throw new Error("That book isn't on your shelves.");
    await ctx.db.patch(book._id, { file: args.file, updatedAt: Date.now() });
  },
});

const MAX_AKA = 10;

/**
 * Changes a book's details on the viewer's shelves: title, author, cover and
 * synopsis. When the title or author changes, the old pair is kept in `aka`, so
 * sessions read under the old name stay with the book.
 */
export const updateBookServer = mutation({
  args: {
    bookId: v.id("books"),
    title: v.string(),
    authorName: v.optional(v.string()),
    coverUrl: v.optional(v.string()),
    synopsis: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const profile = await upsertViewerProfile(ctx);
    const book = await ctx.db.get(args.bookId);
    if (!book || book.ownerId !== profile._id || book.hidden) throw new ConvexError("That book isn't on your shelves.");
    const title = clean(args.title, MAX_TITLE);
    if (!title) throw new ConvexError("A book needs a title.");
    const authorName = clean(args.authorName, MAX_AUTHOR);
    const coverUrl = clean(args.coverUrl, MAX_URL);
    if (coverUrl && !/^https?:\/\//i.test(coverUrl)) throw new ConvexError("The cover must be a web address.");
    const synopsis = clean(args.synopsis, MAX_SYNOPSIS);
    const key = bookKey(title, authorName);

    let aka = book.aka ?? [];
    if (key !== book.key) {
      const other = await ctx.db
        .query("books")
        .withIndex("by_ownerId_key", (q) => q.eq("ownerId", profile._id).eq("key", key))
        .first();
      if (other && other._id !== book._id) {
        if (!other.hidden) throw new ConvexError("You already have a book with this title and author.");
        // A book taken off earlier under this name: the edited one takes its place.
        aka = [...aka, ...(other.aka ?? [])];
        await forgetBookPages(ctx, other._id);
        await ctx.db.delete(other._id);
      }
      aka = [book.key, ...aka.filter((k) => k !== book.key)];
    }
    aka = [...new Set(aka.filter((k) => k !== key))].slice(0, MAX_AKA);

    await ctx.db.patch(book._id, {
      key,
      title,
      authorName,
      coverUrl,
      synopsis,
      aka: aka.length ? aka : undefined,
      updatedAt: Date.now(),
    });
    return { id: book._id, key };
  },
});

/**
 * Takes a book off the viewer's shelves. A book that only came from a past session
 * gets a hidden row, so it stays off.
 */
export const removeBookServer = mutation({
  args: { title: v.string(), authorName: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const profile = await upsertViewerProfile(ctx);
    const title = clean(args.title, MAX_TITLE);
    if (!title) return;
    const authorName = clean(args.authorName, MAX_AUTHOR);
    const key = bookKey(title, authorName);
    const now = Date.now();
    const existing = await ctx.db
      .query("books")
      .withIndex("by_ownerId_key", (q) => q.eq("ownerId", profile._id).eq("key", key))
      .first();
    if (existing) {
      await forgetBookPages(ctx, existing._id);
      // A Free books file is a shared copy, so it stays stored for the others who have it.
      await ctx.db.patch(existing._id, { hidden: true, file: undefined, fileStorageId: undefined, updatedAt: now });
      return;
    }
    await ctx.db.insert("books", { ownerId: profile._id, key, title, authorName, hidden: true, createdAt: now, updatedAt: now });
  },
});
