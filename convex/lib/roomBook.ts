import { ConvexError } from "convex/values";

import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getPassageSize, getPassageWords, isMeasuredInWords } from "./passage";
import { findPartEnd, type PartBlock, splitWords } from "./readingParts";

/*
 * A room reads a book together without anyone getting its file. The host's device cuts the
 * book up: an EPUB into pieces of a few paragraphs, a PDF into pictures of its pages. People
 * in the room are only given the ones around the part being read (the window), and what is
 * outside it isn't on their device at all. The server has no list of pieces to ask for.
 */

/** How many pieces of an EPUB (about 400 words each) the room sees before and after the part. */
export const PIECES_AROUND = 2;
/** The same for pages of a PDF. */
export const PAGES_AROUND = 2;
/** How many pages past the window the host's device sends ahead, so the room isn't kept waiting. */
export const PAGES_AHEAD = 30;

/** Longest stretch a part is looked for in, in parts; `findPartEnd` looks six parts ahead. */
const LOOK_AHEAD_PARTS = 7;

type Ctx = QueryCtx | MutationCtx;
type Passage = NonNullable<Doc<"sessions">["passage"]>;
/** Where a part starts. */
export type Place = { section: number; start: number; startWord?: number };
/** A part without the time it was set. */
export type Part = Place & { end: number; endWord?: number };
type Window = { from: number; to: number };

export async function roomBookOf(ctx: Ctx, session: Pick<Doc<"sessions">, "sharedBook">) {
  const id = session.sharedBook?.roomBookId;
  return id ? await ctx.db.get(id) : null;
}

export async function windowOf(ctx: Ctx, sessionId: Id<"sessions">) {
  return ctx.db
    .query("roomBookWindows")
    .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
    .first();
}

/** The piece that holds a word of a paragraph: the last one that begins at or before it. */
async function pieceAt(ctx: Ctx, roomBookId: Id<"roomBooks">, { section, start, startWord = 0 }: Place) {
  const before = ctx.db
    .query("roomBookPieces")
    .withIndex("by_roomBookId_section_block_word", (q) =>
      q.eq("roomBookId", roomBookId).eq("section", section).lte("block", start),
    )
    .order("desc");
  // A long paragraph is cut too; then several pieces begin in it, each at another word.
  for await (const piece of before) if (piece.block < start || piece.word <= startWord) return piece;
  return null;
}

/** What the room sees around a part. */
export async function windowAround(ctx: Ctx, book: Doc<"roomBooks">, part: Part): Promise<Window> {
  if (book.format === "pdf") {
    const last = Math.max(1, book.pageCount ?? 1);
    const inBook = (page: number) => Math.min(last, Math.max(1, page));
    return { from: inBook(part.start - PAGES_AROUND), to: inBook(part.end + PAGES_AROUND) };
  }
  const first = await pieceAt(ctx, book._id, part);
  const final = await pieceAt(ctx, book._id, {
    section: part.section,
    start: part.end,
    startWord: part.endWord === undefined ? Number.MAX_SAFE_INTEGER : Math.max(0, part.endWord - 1),
  });
  const at = first?.index ?? 0;
  return {
    from: Math.max(0, at - PIECES_AROUND),
    to: Math.max(at, final?.index ?? at) + PIECES_AROUND,
  };
}

/** True when a place is among what the room could see around another one. */
async function isNear(ctx: Ctx, book: Doc<"roomBooks">, around: Place, place: Place) {
  const { from, to } = await windowAround(ctx, book, { ...around, end: around.start });
  if (book.format === "pdf") return place.start >= from && place.start <= to;
  const piece = await pieceAt(ctx, book._id, place);
  return piece !== null && piece.index >= from && piece.index <= to;
}

/** Shows the room what is around the part; written only when that changed. */
export async function moveWindow(ctx: MutationCtx, sessionId: Id<"sessions">, book: Doc<"roomBooks">, part: Part) {
  const next = { roomBookId: book._id, format: book.format, ...(await windowAround(ctx, book, part)) };
  const current = await windowOf(ctx, sessionId);
  if (!current) await ctx.db.insert("roomBookWindows", { sessionId, ...next });
  else if (current.roomBookId !== next.roomBookId || current.from !== next.from || current.to !== next.to) {
    await ctx.db.patch(current._id, next);
  }
}

/** Thrown when `findPartEnd` asks for a paragraph that hasn't been read from the database yet. */
const NOT_READ = Symbol("not read");

/**
 * Where the part that starts at `place` ends. Devices with the book work this out the same
 * way from their file (`partFrom`); the server does it for a room where nobody else can.
 * Null when `place` is past the end of its file.
 */
async function partInSection(ctx: Ctx, book: Doc<"roomBooks">, place: Place, words: number): Promise<Part | null> {
  const count = book.sections?.[place.section] ?? 0;
  if (place.start >= count) return null;
  const first = await pieceAt(ctx, book._id, { section: place.section, start: place.start });
  if (!first) return null;

  const texts = new Map<number, Doc<"roomBookPieces">["blocks"][number]>();
  const pieces = ctx.db
    .query("roomBookPieces")
    .withIndex("by_roomBookId_index", (q) => q.eq("roomBookId", book._id).gte("index", first.index))
    [Symbol.asyncIterator]();

  let upTo = 0;
  let wordsRead = 0;
  let wanted = words * LOOK_AHEAD_PARTS + (place.startWord ?? 0);
  for (;;) {
    // Read on until there is enough, and the last paragraph is there whole.
    let atEnd = false;
    for (;;) {
      const { value: piece, done } = await pieces.next();
      if (done || piece.section !== place.section) {
        atEnd = true;
        break;
      }
      piece.blocks.forEach((block, offset) => {
        const index = piece.block + offset;
        const begun = offset === 0 && piece.word > 0 ? texts.get(index) : undefined;
        texts.set(index, begun ? { ...begun, text: begun.text + block.text } : block);
        if (index >= place.start) wordsRead += splitWords(block.text, block.pre).length;
      });
      // The paragraph that was read last may go on in the next piece.
      upTo = piece.block + piece.blocks.length - 1;
      if (wordsRead >= wanted && upTo > place.start) break;
    }
    const known = atEnd ? count : upTo;
    const blocks: PartBlock[] = Array.from({ length: known }, (_, index) => {
      const block = texts.get(index);
      return {
        words: block ? splitWords(block.text, block.pre) : [],
        heading: Boolean(block?.heading),
        group: block?.group ?? null,
      };
    });
    if (!atEnd) {
      blocks.length = known + 1;
      Object.defineProperty(blocks, known, {
        get() {
          throw NOT_READ;
        },
      });
    }
    let { start } = place;
    let startWord = place.startWord ?? 0;
    if (startWord > 0 && startWord >= blocks[start]!.words.length) {
      start += 1;
      startWord = 0;
    }
    if (atEnd && start >= count) return null;
    try {
      const end = findPartEnd(blocks, start, startWord, words);
      return { section: place.section, start, end: end.block, startWord: startWord || undefined, endWord: end.word };
    } catch (error) {
      if (error !== NOT_READ) throw error;
      wanted = wordsRead + words * LOOK_AHEAD_PARTS;
    }
  }
}

/** The part that starts at `place`. One past the end of a chapter moves into the next. */
async function partAt(ctx: Ctx, session: Doc<"sessions">, book: Doc<"roomBooks">, place: Place): Promise<Part> {
  if (book.format === "pdf") {
    const last = Math.max(1, book.pageCount ?? 1);
    const start = Math.min(last, Math.max(1, place.start));
    return { section: 0, start, end: Math.min(last, start + getPassageSize(session) - 1) };
  }
  const sections = book.sections ?? [];
  let from = place;
  while (from.section < sections.length) {
    const part = await partInSection(ctx, book, from, getPassageWords(session));
    if (part) return part;
    from = { section: from.section + 1, start: Math.max(0, from.start - sections[from.section]!) };
  }
  // Past the end of the book: stay on its last paragraph.
  for (let section = sections.length - 1; section >= 0; section -= 1) {
    const last = sections[section]! - 1;
    if (last >= 0) return { section, start: last, end: last };
  }
  return { section: 0, start: 0, end: 0 };
}

/**
 * Moves the part of a room whose book is in pieces, and with it what the room sees.
 * Returns false when the book isn't in pieces; then devices that have it set the part.
 * `by: "reader"` is someone on their own turn: they can only move it around where it began.
 */
export async function setRoomPart(
  ctx: MutationCtx,
  session: Doc<"sessions">,
  place: Place,
  by: "room" | "reader" = "room",
): Promise<boolean> {
  const book = await roomBookOf(ctx, session);
  if (!book) return false;
  let turnFrom: Passage["turnFrom"];
  if (by === "reader") {
    const now = session.passage ?? { section: 0, start: book.format === "pdf" ? 1 : 0 };
    turnFrom = session.passage?.turnFrom ?? {
      section: now.section,
      start: now.start,
      ...("startWord" in now && now.startWord ? { startWord: now.startWord } : {}),
    };
    if (!(await isNear(ctx, book, turnFrom, place))) {
      throw new ConvexError("That is too far from your part. Ask the host to move the reading there.");
    }
  }
  const part = await partAt(ctx, session, book, place);
  const { passage } = session;
  const same =
    passage !== undefined &&
    passage.section === part.section &&
    passage.start === part.start &&
    passage.end === part.end &&
    (passage.startWord ?? 0) === (part.startWord ?? 0) &&
    passage.endWord === part.endWord;
  if (!same) {
    await ctx.db.patch(session._id, {
      passage: {
        section: part.section,
        start: part.start,
        end: part.end,
        ...(part.startWord ? { startWord: part.startWord } : {}),
        ...(part.endWord !== undefined ? { endWord: part.endWord } : {}),
        ...(turnFrom ? { turnFrom } : {}),
        updatedAt: Date.now(),
      },
    });
  }
  await moveWindow(ctx, session._id, book, part);
  return true;
}

/**
 * Moves the part forward when a reader finishes their turn. Where nobody in the room can
 * open the book from here, the server only counts forward: for an EPUB it knows where the
 * next part starts, and readers' devices, which have their own copy, work out where it ends
 * (or that it starts in the next chapter) and write that back.
 */
export async function stepPassageAfterTurn(ctx: MutationCtx, session: Doc<"sessions">) {
  const { passage } = session;
  if (!passage) return;
  // A turn that ended inside a long paragraph: the next reader goes on from that sentence.
  const inside = isMeasuredInWords(session) && passage.endWord;
  const next = inside ? { start: passage.end, startWord: passage.endWord } : { start: passage.end + 1 };
  if (await setRoomPart(ctx, session, { section: passage.section, ...next })) return;
  const end = isMeasuredInWords(session) ? next.start : next.start + getPassageSize(session) - 1;
  await ctx.db.patch(session._id, {
    passage: { section: passage.section, ...next, end, updatedAt: Date.now() },
  });
}

/** Takes the room's books away: nobody can see them from now on, and then they are deleted. */
export async function dropRoomBooks(ctx: MutationCtx, sessionId: Id<"sessions">, except?: Id<"roomBooks">) {
  const window = await windowOf(ctx, sessionId);
  if (window && window.roomBookId !== except) await ctx.db.delete(window._id);
  const books = await ctx.db
    .query("roomBooks")
    .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
    .collect();
  for (const book of books) {
    if (book._id === except) continue;
    await ctx.db.delete(book._id);
    await ctx.scheduler.runAfter(0, internal.roomBook.deletePieces, { roomBookId: book._id });
  }
}
