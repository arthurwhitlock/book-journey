import { ConvexError, v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { getAuthUserIdFromIdentity, getProfileByAuthUserId, requireIdentity } from "./lib/authProfile";
import { getParticipant } from "./lib/permissions";
import { dropRoomBooks, moveWindow, PAGES_AHEAD, roomBookOf, setRoomPart, windowOf } from "./lib/roomBook";
import { deleteSharedBookFile } from "./lib/sharedBook";
import { assertHostOrMod, getActiveSession } from "./reading";

/*
 * The room's book, in and out. The host's device sends it in pieces; what comes out is only
 * what `roomBookWindows` holds for this session now (see lib/roomBook.ts).
 */

const MAX_BOOK_NAME = 200;
/** Same limit as the reader on the device. */
const MAX_BOOK_BYTES = 100 * 1024 * 1024;
const MAX_SECTIONS = 5000;
const MAX_PAGES = 10_000;
const MAX_PIECES = 20_000;
const MAX_PIECE_LETTERS = 900_000;
const MAX_CSS_LETTERS = 400_000;
const MAX_TOC = 2000;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_PAGE_TEXT = 40_000;
/** A file older than this wasn't uploaded for the page it is sent in for, so it is left alone. */
const FRESH_UPLOAD_MS = 60 * 60 * 1000;
/** How many missing pages or pictures the host's device is told about at once. */
const NEEDS_AT_ONCE = 12;

const formatValidator = v.union(v.literal("pdf"), v.literal("epub"));

/** The viewer, when they are in the session; null for everyone else, signed in or not. */
async function viewerInRoom(ctx: QueryCtx, sessionId: Id<"sessions">) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const viewer = await getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
  return viewer ? await getParticipant(ctx, sessionId, viewer._id) : null;
}

/**
 * The pages of the room's book around the part being read, for the people in the session.
 * It takes no page to ask for: which ones come back is decided by the part alone. Null for
 * anyone who isn't in the session, and once it has ended or its book was taken away.
 */
export const getRoomPagesServer = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, { sessionId }) => {
    if (!(await viewerInRoom(ctx, sessionId))) return null;
    const window = await windowOf(ctx, sessionId);
    if (!window) return null;
    const { roomBookId, format, from, to } = window;

    if (format === "pdf") {
      const images = await ctx.db
        .query("roomBookImages")
        .withIndex("by_roomBookId_number", (q) => q.eq("roomBookId", roomBookId).gte("number", from).lte("number", to))
        .collect();
      const pages = await Promise.all(
        images.map(async ({ number, width, height, text, storageId }) => ({
          number,
          width: width ?? 1,
          height: height ?? 1,
          text: text ?? "",
          url: await ctx.storage.getUrl(storageId),
        })),
      );
      return { roomBookId, format, from, to, pages };
    }

    const pieces = await ctx.db
      .query("roomBookPieces")
      .withIndex("by_roomBookId_index", (q) => q.eq("roomBookId", roomBookId).gte("index", from).lte("index", to))
      .collect();
    const pictures = await Promise.all(
      [...new Set(pieces.flatMap((piece) => piece.pictures))].map(async (number) => {
        const image = await imageOf(ctx, roomBookId, number);
        return { number, url: image && (await ctx.storage.getUrl(image.storageId)) };
      }),
    );
    return {
      roomBookId,
      format,
      from,
      to,
      pieces: pieces.map(({ index, section, block, word, html, blocks }) => ({
        index,
        section,
        block,
        word,
        html,
        count: blocks.length,
        headings: blocks.flatMap((entry, offset) => (entry.heading ? [block + offset] : [])),
      })),
      pictures,
    };
  },
});

/** How the room's book looks: its stylesheets, its chapters' names and its length. No text. */
export const getRoomBookLookServer = query({
  args: { sessionId: v.id("sessions"), roomBookId: v.id("roomBooks") },
  handler: async (ctx, { sessionId, roomBookId }) => {
    if (!(await viewerInRoom(ctx, sessionId))) return null;
    const book = await ctx.db.get(roomBookId);
    if (!book || book.sessionId !== sessionId) return null;
    const look = await ctx.db
      .query("roomBookLooks")
      .withIndex("by_roomBookId", (q) => q.eq("roomBookId", roomBookId))
      .first();
    return {
      pageCount: book.pageCount ?? 0,
      sections: book.sections?.length ?? 0,
      css: look?.css ?? [],
      sheets: look?.sheets ?? [],
      toc: look?.toc ?? [],
      language: look?.language,
    };
  },
});

/**
 * A link to the whole file when the room reads a Free book. Those are in the public domain,
 * and the file is the stored copy everyone gets from Free books, never one from a person.
 */
export const getFreeBookUrlServer = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, { sessionId }) => {
    if (!(await viewerInRoom(ctx, sessionId))) return null;
    const session = await ctx.db.get(sessionId);
    const freeBookId = session?.status === "active" ? session.sharedBook?.freeBookId : undefined;
    const free = freeBookId ? await ctx.db.get(freeBookId) : null;
    return free ? await ctx.storage.getUrl(free.storageId) : null;
  },
});

/** Names the room's book. Another book than before means the old part points nowhere. */
async function nameRoomBook(
  ctx: MutationCtx,
  session: Doc<"sessions">,
  book: NonNullable<Doc<"sessions">["sharedBook"]>,
) {
  const now = session.sharedBook;
  const same = now?.name === book.name && now.size === book.size && now.format === book.format;
  const passage = same ? session.passage : undefined;
  await ctx.db.patch(session._id, { sharedBook: book, passage });
  return { ...session, sharedBook: book, passage };
}

const bookArgs = {
  sessionId: v.id("sessions"),
  name: v.string(),
  size: v.number(),
  format: formatValidator,
};

function checkedBook(args: { name: string; size: number; format: "pdf" | "epub" }) {
  const name = args.name.trim().slice(0, MAX_BOOK_NAME);
  const size = Math.round(args.size);
  if (!name) throw new ConvexError("The book needs a name.");
  if (!(size > 0) || size > MAX_BOOK_BYTES) throw new ConvexError("The book size is not valid.");
  return { name, size, format: args.format };
}

/**
 * The host reads a Free book from their shelves: the room opens the stored copy of it.
 * False when that book isn't one, or the open file isn't its copy; it then goes in pieces.
 */
export const shareFreeBookServer = mutation({
  args: { ...bookArgs, libraryBookId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const session = await getActiveSession(ctx, args.sessionId);
    const viewer = await assertHostOrMod(ctx, session);
    const book = checkedBook(args);
    const id = ctx.db.normalizeId("books", args.libraryBookId);
    const row = id ? await ctx.db.get(id) : null;
    const storageId = row?.ownerId === viewer._id ? row.fileStorageId : undefined;
    if (!storageId) return false;
    const free = await ctx.db
      .query("freeBookFiles")
      .withIndex("by_storageId", (q) => q.eq("storageId", storageId))
      .first();
    if (!free || free.size !== book.size || book.format !== "epub") return false;
    await deleteSharedBookFile(ctx, session);
    await nameRoomBook(ctx, session, { ...book, freeBookId: free._id });
    return true;
  },
});

/**
 * The host's device starts sending a book. A PDF is the room's book at once and its pages
 * follow; an EPUB becomes it when all its pieces are there (finishRoomBookServer).
 */
export const startRoomBookServer = mutation({
  args: {
    ...bookArgs,
    pageCount: v.optional(v.number()),
    epub: v.optional(
      v.object({
        sections: v.array(v.number()),
        pictureCount: v.number(),
        css: v.array(v.string()),
        sheets: v.array(v.array(v.number())),
        toc: v.array(
          v.object({ label: v.string(), section: v.number(), block: v.number(), anchor: v.optional(v.string()) }),
        ),
        language: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { sessionId, pageCount, epub, ...args }) => {
    const session = await getActiveSession(ctx, sessionId);
    await assertHostOrMod(ctx, session);
    const book = checkedBook(args);
    const isPdf = book.format === "pdf";
    if (isPdf ? !(pageCount && pageCount > 0 && pageCount <= MAX_PAGES) : !epub) {
      throw new ConvexError("The book couldn't be read.");
    }
    if (
      epub &&
      (epub.sections.length > MAX_SECTIONS ||
        epub.toc.length > MAX_TOC ||
        epub.css.reduce((sum, sheet) => sum + sheet.length, 0) > MAX_CSS_LETTERS)
    ) {
      throw new ConvexError("This book is too long to share.");
    }
    const roomBookId = await ctx.db.insert("roomBooks", {
      sessionId,
      ...book,
      ready: isPdf,
      pageCount: isPdf ? pageCount : undefined,
      sections: epub?.sections,
      pictureCount: epub?.pictureCount,
      sent: [],
      createdAt: Date.now(),
    });
    if (epub) {
      const { css, sheets, toc, language } = epub;
      await ctx.db.insert("roomBookLooks", { roomBookId, css, sheets, toc, language });
      // One that was started before and never got finished is of no use.
      await dropUnfinished(ctx, sessionId, roomBookId);
    } else {
      await openRoomBook(ctx, session, roomBookId);
    }
    return roomBookId;
  },
});

async function dropUnfinished(ctx: MutationCtx, sessionId: Id<"sessions">, except: Id<"roomBooks">) {
  const books = await ctx.db
    .query("roomBooks")
    .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
    .collect();
  for (const book of books) {
    if (book.ready || book._id === except) continue;
    await ctx.db.delete(book._id);
    await ctx.scheduler.runAfter(0, internal.roomBook.deletePieces, { roomBookId: book._id });
  }
}

/** Makes a book that was sent the one the room reads, and takes the one before it away. */
async function openRoomBook(ctx: MutationCtx, session: Doc<"sessions">, roomBookId: Id<"roomBooks">) {
  const book = await ctx.db.get(roomBookId);
  if (!book) throw new ConvexError("The book couldn't be shared. Try again.");
  const old = session.sharedBook?.storageId;
  if (old && (await ctx.db.system.get(old))) await ctx.storage.delete(old);
  await dropRoomBooks(ctx, session._id, roomBookId);
  const { name, size, format } = book;
  const named = await nameRoomBook(ctx, session, { name, size, format, roomBookId });
  if (named.passage) await setRoomPart(ctx, named, named.passage);
  // Until the host picks where reading starts, the room sees how the book begins.
  else await moveWindow(ctx, session._id, book, { section: 0, start: format === "pdf" ? 1 : 0, end: format === "pdf" ? 1 : 0 });
}

/** A book this viewer may send pieces of: they are the host or a moderator of its session. */
async function bookToFill(ctx: MutationCtx, roomBookId: Id<"roomBooks">) {
  const book = await ctx.db.get(roomBookId);
  if (!book) throw new ConvexError("The room doesn't read this book anymore.");
  const session = await getActiveSession(ctx, book.sessionId);
  await assertHostOrMod(ctx, session);
  return { book, session };
}

export const addRoomPiecesServer = mutation({
  args: {
    roomBookId: v.id("roomBooks"),
    pieces: v.array(
      v.object({
        index: v.number(),
        section: v.number(),
        block: v.number(),
        word: v.number(),
        html: v.string(),
        blocks: v.array(
          v.object({
            text: v.string(),
            heading: v.optional(v.boolean()),
            pre: v.optional(v.boolean()),
            group: v.optional(v.number()),
          }),
        ),
        pictures: v.array(v.number()),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { roomBookId, pieces }) => {
    const { book } = await bookToFill(ctx, roomBookId);
    if (book.ready) throw new ConvexError("This book is already in the room.");
    for (const piece of pieces) {
      if (piece.index < 0 || piece.index >= MAX_PIECES || piece.html.length > MAX_PIECE_LETTERS) {
        throw new ConvexError("This book is too long to share.");
      }
      await ctx.db.insert("roomBookPieces", { roomBookId, ...piece });
    }
    return null;
  },
});

export const finishRoomBookServer = mutation({
  args: { roomBookId: v.id("roomBooks") },
  returns: v.null(),
  handler: async (ctx, { roomBookId }) => {
    const { book, session } = await bookToFill(ctx, roomBookId);
    if (book.ready) return null;
    await ctx.db.patch(roomBookId, { ready: true });
    await openRoomBook(ctx, session, roomBookId);
    return null;
  },
});

/**
 * The pages or pictures the room's book still misses, for a device that has the file: the
 * ones near the part first. Null for everyone but the host and moderators.
 */
export const getRoomBookNeedsServer = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, { sessionId }) => {
    const participant = await viewerInRoom(ctx, sessionId);
    if (participant?.role !== "host" && participant?.role !== "moderator") return null;
    const session = await ctx.db.get(sessionId);
    const book = session?.status === "active" ? await roomBookOf(ctx, session) : null;
    if (!book) return null;
    const sent = new Set(book.sent);
    const missing: number[] = [];
    const add = (from: number, to: number) => {
      for (let number = from; number <= to && missing.length < NEEDS_AT_ONCE; number += 1) {
        if (!sent.has(number) && !missing.includes(number)) missing.push(number);
      }
    };
    if (book.format === "pdf") {
      const window = await windowOf(ctx, sessionId);
      const start = session?.passage?.start ?? 1;
      const last = book.pageCount ?? 0;
      if (window) {
        add(start, window.to);
        add(window.from, start);
        add(window.to, Math.min(last, window.to + PAGES_AHEAD));
      }
    } else {
      add(0, (book.pictureCount ?? 0) - 1);
    }
    return { roomBookId: book._id, format: book.format, missing };
  },
});

/** A one-time link to send a page or picture with. */
export const generateRoomImageUploadUrlServer = mutation({
  args: { roomBookId: v.id("roomBooks") },
  returns: v.string(),
  handler: async (ctx, { roomBookId }) => {
    await bookToFill(ctx, roomBookId);
    return await ctx.storage.generateUploadUrl();
  },
});

/** Puts an uploaded page (PDF) or picture (EPUB) in the book. Anything but a picture is thrown away. */
export const addRoomImageServer = mutation({
  args: {
    roomBookId: v.id("roomBooks"),
    number: v.number(),
    storageId: v.id("_storage"),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    text: v.optional(v.string()),
  },
  returns: v.boolean(),
  handler: async (ctx, { roomBookId, number, storageId, width, height, text }) => {
    const file = await ctx.db.system.get(storageId);
    if (!file || file._creationTime < Date.now() - FRESH_UPLOAD_MS) return false;
    // The book was changed or the session ended while this was on its way.
    if (!(await ctx.db.get(roomBookId)) && file.contentType?.startsWith("image/")) {
      await requireIdentity(ctx);
      await ctx.storage.delete(storageId);
      return false;
    }
    const { book } = await bookToFill(ctx, roomBookId);
    const first = book.format === "pdf" ? 1 : 0;
    const count = (book.format === "pdf" ? book.pageCount : book.pictureCount) ?? 0;
    const inBook = Number.isInteger(number) && number >= first && number < first + count;
    const isPicture = Boolean(file.contentType?.startsWith("image/")) && file.size <= MAX_IMAGE_BYTES;
    // Two devices with the book can send the same page; the first one stays.
    if (!inBook || !isPicture || book.sent.includes(number)) {
      await ctx.storage.delete(storageId);
      return false;
    }
    await ctx.db.insert("roomBookImages", {
      roomBookId,
      number,
      storageId,
      width,
      height,
      text: text?.slice(0, MAX_PAGE_TEXT),
    });
    await ctx.db.patch(roomBookId, { sent: [...book.sent, number] });
    return true;
  },
});

async function imageOf(ctx: QueryCtx, roomBookId: Id<"roomBooks">, number: number) {
  return ctx.db
    .query("roomBookImages")
    .withIndex("by_roomBookId_number", (q) => q.eq("roomBookId", roomBookId).eq("number", number))
    .first();
}

const DELETE_AT_ONCE = 100;

/** Deletes what is left of a book that was taken out of its room, a part at a time. */
export const deletePieces = internalMutation({
  args: { roomBookId: v.id("roomBooks") },
  returns: v.null(),
  handler: async (ctx, { roomBookId }) => {
    const images = await ctx.db
      .query("roomBookImages")
      .withIndex("by_roomBookId_number", (q) => q.eq("roomBookId", roomBookId))
      .take(DELETE_AT_ONCE);
    for (const image of images) {
      await ctx.storage.delete(image.storageId);
      await ctx.db.delete(image._id);
    }
    const pieces = await ctx.db
      .query("roomBookPieces")
      .withIndex("by_roomBookId_index", (q) => q.eq("roomBookId", roomBookId))
      .take(DELETE_AT_ONCE);
    for (const piece of pieces) await ctx.db.delete(piece._id);
    const looks = await ctx.db
      .query("roomBookLooks")
      .withIndex("by_roomBookId", (q) => q.eq("roomBookId", roomBookId))
      .collect();
    for (const look of looks) await ctx.db.delete(look._id);
    if (images.length === DELETE_AT_ONCE || pieces.length === DELETE_AT_ONCE) {
      await ctx.scheduler.runAfter(0, internal.roomBook.deletePieces, { roomBookId });
    }
    return null;
  },
});
