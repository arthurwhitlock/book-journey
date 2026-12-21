"use node";

import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action } from "./_generated/server";

/**
 * Free books: puts a Project Gutenberg book on the reader's shelf with its EPUB kept
 * on the server, so it opens on every device and after every refresh. The book is
 * only reported as added once the file is stored. Each book is stored once and
 * shared by everyone who adds it, since it is public domain.
 */

const MAX_BYTES = 40 * 1024 * 1024;
const MAX_REDIRECTS = 4;

function onGutenberg(url: URL) {
  return url.protocol === "https:" && (url.hostname === "gutenberg.org" || url.hostname.endsWith(".gutenberg.org"));
}

async function fetchFromGutenberg(start: URL): Promise<Response | null> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": "BookJourney/1.0 (+https://bookreading.space)", Accept: "application/epub+zip" },
      signal: AbortSignal.timeout(30000),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return null;
      const next = new URL(location, url);
      if (!onGutenberg(next)) return null;
      url = next;
      continue;
    }
    return response.ok ? response : null;
  }
  return null;
}

/** Gutenberg's EPUB 3 with pictures, then its older EPUB. */
async function downloadEpub(gutenbergId: number): Promise<ArrayBuffer> {
  for (const name of [`${gutenbergId}.epub3.images`, `${gutenbergId}.epub.images`]) {
    let response: Response | null = null;
    try {
      response = await fetchFromGutenberg(new URL(`https://www.gutenberg.org/ebooks/${name}`));
    } catch {
      response = null;
    }
    if (!response) continue;
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > MAX_BYTES) throw new ConvexError("This book is too large for the reader.");
    const data = await response.arrayBuffer();
    if (data.byteLength > MAX_BYTES) throw new ConvexError("This book is too large for the reader.");
    const head = new Uint8Array(data.slice(0, 2));
    // An EPUB is a ZIP file, which starts with "PK".
    if (head[0] !== 0x50 || head[1] !== 0x4b) continue;
    return data;
  }
  throw new ConvexError("This book's file couldn't be fetched from Project Gutenberg just now. Try again in a moment.");
}

export const addFreeBookServer = action({
  args: {
    gutenbergId: v.number(),
    title: v.string(),
    authorName: v.optional(v.string()),
    coverUrl: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ bookId: Id<"books"> }> => {
    if (!(await ctx.auth.getUserIdentity())) throw new ConvexError("Sign in to put books on your shelves.");
    if (!Number.isInteger(args.gutenbergId) || args.gutenbergId <= 0 || args.gutenbergId >= 1_000_000) {
      throw new ConvexError("That book couldn't be found.");
    }

    let stored = await ctx.runQuery(internal.freeBookFiles.getStoredInternal, { gutenbergId: args.gutenbergId });
    if (!stored) {
      const data = await downloadEpub(args.gutenbergId);
      const storageId = await ctx.storage.store(new Blob([data], { type: "application/epub+zip" }));
      stored = await ctx.runMutation(internal.freeBookFiles.saveStoredInternal, {
        gutenbergId: args.gutenbergId,
        storageId,
        size: data.byteLength,
      });
    }

    const bookId = await ctx.runMutation(internal.freeBookFiles.addToShelfInternal, {
      title: args.title,
      authorName: args.authorName,
      coverUrl: args.coverUrl,
      storageId: stored.storageId,
      size: stored.size,
    });
    return { bookId };
  },
});
