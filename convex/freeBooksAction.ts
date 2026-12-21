"use node";

import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { action } from "./_generated/server";
import { siteUrl } from "./lib/auraBot";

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

/** Checks one answer and returns the EPUB's bytes, or why it isn't usable. */
async function readEpub(response: Response): Promise<ArrayBuffer | string> {
  const declared = Number(response.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES) throw new ConvexError("This book is too large for the reader.");
  const data = await response.arrayBuffer();
  if (data.byteLength > MAX_BYTES) throw new ConvexError("This book is too large for the reader.");
  const head = new Uint8Array(data.slice(0, 2));
  // An EPUB is a ZIP file, which starts with "PK".
  if (head[0] !== 0x50 || head[1] !== 0x4b) return `not an EPUB (${data.byteLength} bytes)`;
  return data;
}

function describe(error: unknown) {
  const err = error as Error & { cause?: { code?: string; message?: string } };
  return `${err?.message ?? String(error)}${err?.cause ? ` (${err.cause.code ?? ""} ${err.cause.message ?? ""})` : ""}`;
}

/**
 * The book's EPUB: first through the site's own Gutenberg route, which is cached
 * and known to reach Gutenberg, then straight from Gutenberg (EPUB 3 with
 * pictures, then the older EPUB). Each failure is logged with its reason.
 */
async function downloadEpub(gutenbergId: number): Promise<ArrayBuffer> {
  const viaSite = `${siteUrl()}/api/free-books/epub/${gutenbergId}`;
  try {
    const response = await fetch(viaSite, {
      headers: { Accept: "application/epub+zip" },
      signal: AbortSignal.timeout(45000),
    });
    if (response.status === 413) throw new ConvexError("This book is too large for the reader.");
    if (response.ok) {
      const result = await readEpub(response);
      if (typeof result !== "string") return result;
      console.warn(`[free-books] ${gutenbergId} via site: ${result}`);
    } else {
      console.warn(`[free-books] ${gutenbergId} via site: HTTP ${response.status}`);
    }
  } catch (error) {
    if (error instanceof ConvexError) throw error;
    console.warn(`[free-books] ${gutenbergId} via site: ${describe(error)}`);
  }

  for (const name of [`${gutenbergId}.epub3.images`, `${gutenbergId}.epub.images`]) {
    try {
      const response = await fetchFromGutenberg(new URL(`https://www.gutenberg.org/ebooks/${name}`));
      if (!response) {
        console.warn(`[free-books] ${name}: no usable answer from Gutenberg`);
        continue;
      }
      const result = await readEpub(response);
      if (typeof result !== "string") return result;
      console.warn(`[free-books] ${name}: ${result}`);
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      console.warn(`[free-books] ${name}: ${describe(error)}`);
    }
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
