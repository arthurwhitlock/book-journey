"use client";

import type { ConvexReactClient } from "convex/react";
import type { PDFDocumentProxy } from "pdfjs-dist";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { BookPiece } from "./cutBook";
import { openPdf } from "./pdfJs";
import { openEpub, pictureFile, readEpubForRoom } from "./readForRoom";
import type { StoredBook } from "./readerStorage";

/*
 * The host's side of a room's book: this device has the file, and sends the room what it
 * needs of it. The file itself is never uploaded.
 */

/** About how much one call carries. */
const LETTERS_AT_ONCE = 300_000;
const PIECES_AT_ONCE = 40;
/** The longer side of a page's picture, enough to read it zoomed in. */
const PAGE_PIXELS = 1800;
const PAGE_QUALITY = 0.8;

const LIBRARY_KEY = "library:";

function inBatches(pieces: readonly BookPiece[]) {
  const batches: (BookPiece & { index: number })[][] = [[]];
  let letters = 0;
  pieces.forEach((piece, index) => {
    const size = piece.html.length + piece.blocks.reduce((sum, block) => sum + block.text.length, 0);
    const batch = batches.at(-1)!;
    if (batch.length > 0 && (batch.length >= PIECES_AT_ONCE || letters + size > LETTERS_AT_ONCE)) {
      batches.push([{ ...piece, index }]);
      letters = size;
    } else {
      batch.push({ ...piece, index });
      letters += size;
    }
  });
  return batches.filter((batch) => batch.length > 0);
}

/**
 * Makes the open book the one the room reads. A Free book is opened from the copy everyone
 * has; any other goes in pieces. A PDF's pages and an EPUB's pictures follow on their own
 * (RoomBookSupply), the ones near the part first.
 */
export async function shareWithRoom(convex: ConvexReactClient, sessionId: Id<"sessions">, book: StoredBook) {
  const { name, size, format } = book;
  const named = { sessionId, name, size, format };
  if (book.key.startsWith(LIBRARY_KEY)) {
    const libraryBookId = book.key.slice(LIBRARY_KEY.length);
    if (await convex.mutation(api.roomBook.shareFreeBookServer, { ...named, libraryBookId })) return;
  }
  if (format === "pdf") {
    const doc = await openPdf(book.data);
    const pageCount = doc.numPages;
    void doc.destroy();
    await convex.mutation(api.roomBook.startRoomBookServer, { ...named, pageCount });
    return;
  }
  const epub = await openEpub(book.data);
  try {
    const { pieces, pictures, ...look } = await readEpubForRoom(epub);
    if (pieces.length === 0) throw new Error("nothing to read");
    const roomBookId = await convex.mutation(api.roomBook.startRoomBookServer, {
      ...named,
      epub: { ...look, pictureCount: pictures.length },
    });
    for (const batch of inBatches(pieces)) {
      await convex.mutation(api.roomBook.addRoomPiecesServer, { roomBookId, pieces: batch });
    }
    await convex.mutation(api.roomBook.finishRoomBookServer, { roomBookId });
  } finally {
    epub.destroy();
  }
}

type Needs = { roomBookId: Id<"roomBooks">; missing: readonly number[] };
type Picture = { blob: Blob; width?: number; height?: number; text?: string };

const RETRY_MS = 4000;
const MAX_TRIES = 3;

/** Sends the room the pages or pictures it still misses, one after another, while it is open. */
export class RoomBookSupply {
  private needs: Needs | null = null;
  private running = false;
  private closed = false;
  private readonly tries = new Map<number, number>();
  private source: Promise<(number: number) => Promise<Picture | null>> | null = null;
  private release: () => void = () => {};

  constructor(
    private readonly convex: ConvexReactClient,
    private readonly book: StoredBook,
  ) {}

  close() {
    this.closed = true;
    this.release();
  }

  /** The server's list changed: something was sent, or the room reads on. */
  update(needs: Needs | null) {
    if (needs?.roomBookId !== this.needs?.roomBookId) this.tries.clear();
    this.needs = needs;
    void this.run();
  }

  private next() {
    return this.needs?.missing.find((number) => (this.tries.get(number) ?? 0) < MAX_TRIES);
  }

  private async run() {
    if (this.running) return;
    this.running = true;
    for (let number = this.next(); number !== undefined && !this.closed; number = this.next()) {
      const roomBookId = this.needs!.roomBookId;
      try {
        await this.send(roomBookId, number);
        // The server's new list may take a moment; don't send this one twice.
        this.tries.set(number, MAX_TRIES);
      } catch {
        this.tries.set(number, (this.tries.get(number) ?? 0) + 1);
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
    this.running = false;
  }

  private async send(roomBookId: Id<"roomBooks">, number: number) {
    this.source ??= this.open();
    const picture = await (await this.source)(number);
    if (!picture || this.closed) return;
    const { blob, ...page } = picture;
    const url = await this.convex.mutation(api.roomBook.generateRoomImageUploadUrlServer, { roomBookId });
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
    if (!response.ok) throw new Error("upload failed");
    const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
    await this.convex.mutation(api.roomBook.addRoomImageServer, { roomBookId, number, storageId, ...page });
  }

  private async open() {
    if (this.book.format === "pdf") {
      const doc = await openPdf(this.book.data);
      this.release = () => void doc.destroy();
      if (this.closed) this.release();
      return (number: number) => pagePicture(doc, number);
    }
    const epub = await openEpub(this.book.data);
    this.release = () => epub.destroy();
    if (this.closed) this.release();
    const { pictures } = await readEpubForRoom(epub);
    return async (number: number) => {
      const blob = pictures[number] ? await pictureFile(epub, pictures[number]) : null;
      return blob ? { blob } : null;
    };
  }
}

async function pagePicture(doc: PDFDocumentProxy, number: number): Promise<Picture> {
  const page = await doc.getPage(number);
  const { width, height } = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: PAGE_PIXELS / Math.max(width, height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  // Drawn as for printing: on screen pdf.js waits for the tab to be in view, and a host who
  // shares their screen from another window would leave the room without pages.
  await page.render({ canvas, viewport, intent: "print" }).promise;
  const { items } = await page.getTextContent();
  const text = items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("");
  const blob = (await toBlob(canvas, "image/webp")) ?? (await toBlob(canvas, "image/jpeg"));
  canvas.width = 0;
  canvas.height = 0;
  page.cleanup();
  if (!blob) throw new Error("page not drawn");
  return { blob, width, height, text };
}

/** Null when the browser can't write this kind of picture; it then makes a PNG, which is far bigger. */
function toBlob(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob?.type === type ? blob : null), type, PAGE_QUALITY);
  });
}
