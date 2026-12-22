import { v } from "convex/values";

import { internalMutation, internalQuery, query } from "./_generated/server";
import { addBookForViewer, MAX_BOOKS } from "./books";
import { getAuthUserIdFromIdentity, getProfileByAuthUserId } from "./lib/authProfile";

/**
 * What Free books needs to know about the viewer's shelves, to show which books are
 * already there. A book added from Free books is known by its Gutenberg number, which
 * it keeps when it is renamed and in both catalogs; the title and author pairs find
 * the ones added by hand.
 */
export const listShelfForFreeBooksServer = query({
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
    return await Promise.all(
      rows
        .filter((row) => !row.hidden)
        .map(async (row) => {
          const { fileStorageId } = row;
          const stored = fileStorageId
            ? await ctx.db
                .query("freeBookFiles")
                .withIndex("by_storageId", (q) => q.eq("storageId", fileStorageId))
                .first()
            : null;
          return {
            id: row._id,
            keys: [row.key, ...(row.aka ?? [])],
            gutenbergId: stored?.gutenbergId,
            title: row.title,
            authorName: row.authorName,
            coverUrl: row.coverUrl,
            /** It has a file, on the server or on one of the reader's devices. */
            hasFile: Boolean(fileStorageId || row.file),
          };
        }),
    );
  },
});

/** The stored copy of one Gutenberg book, when there is one and its file is still there. */
export const getStoredInternal = internalQuery({
  args: { gutenbergId: v.number() },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("freeBookFiles")
      .withIndex("by_gutenbergId", (q) => q.eq("gutenbergId", args.gutenbergId))
      .first();
    if (!row) return null;
    const file = await ctx.db.system.get(row.storageId);
    return file ? { storageId: row.storageId, size: row.size } : null;
  },
});

/**
 * Notes a newly stored copy. When two readers added the same book at once, the first
 * copy wins and the second is deleted, so each book is stored once.
 */
export const saveStoredInternal = internalMutation({
  args: { gutenbergId: v.number(), storageId: v.id("_storage"), size: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("freeBookFiles")
      .withIndex("by_gutenbergId", (q) => q.eq("gutenbergId", args.gutenbergId))
      .collect();
    for (const row of rows) {
      if (row.storageId === args.storageId) continue;
      if (await ctx.db.system.get(row.storageId)) {
        await ctx.storage.delete(args.storageId);
        return { storageId: row.storageId, size: row.size };
      }
      // Its file is gone; this row is of no use.
      await ctx.db.delete(row._id);
    }
    await ctx.db.insert("freeBookFiles", {
      gutenbergId: args.gutenbergId,
      storageId: args.storageId,
      size: args.size,
      createdAt: Date.now(),
    });
    return { storageId: args.storageId, size: args.size };
  },
});

/** Puts the book on the signed-in reader's shelves with its stored file. */
export const addToShelfInternal = internalMutation({
  args: {
    title: v.string(),
    authorName: v.optional(v.string()),
    coverUrl: v.optional(v.string()),
    storageId: v.id("_storage"),
    size: v.number(),
  },
  handler: async (ctx, args) => {
    const name = `${args.title.trim().slice(0, 120)}.epub`;
    return await addBookForViewer(ctx, {
      title: args.title,
      authorName: args.authorName,
      coverUrl: args.coverUrl,
      file: { name, size: args.size, format: "epub" },
      fileStorageId: args.storageId,
    });
  },
});
