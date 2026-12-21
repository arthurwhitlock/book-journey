import { v } from "convex/values";

import { internalMutation, internalQuery } from "./_generated/server";
import { addBookForViewer } from "./books";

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
