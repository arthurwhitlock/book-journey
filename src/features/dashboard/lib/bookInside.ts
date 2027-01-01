"use client";

import type { FocusPassage } from "@/features/reader/lib/passage";
import { findTextBlocks, isClutterSection } from "@/features/reader/lib/passage";
import { openPdf as openPdfData } from "@/features/reader/lib/pdfJs";
import { type RoomPages, roomParagraphs } from "@/features/reader/lib/roomPages";

/**
 * What is written inside a book on the dashboard shelf: the real text of the
 * session's book file, from the chapter (or PDF pages) the group is reading now.
 * Paragraphs in the part being read are marked so the page can show them.
 */
export type InsideParagraph = { text: string; current?: boolean; heading?: boolean };
export type BookInsideText = {
  paragraphs: InsideParagraph[];
  where: string;
  /** The title written in the file itself, when it has one. */
  fileTitle?: string;
  /** Where the file goes on from: a chapter's place in it, or a PDF page number. Null when this is all of it. */
  next: number | null;
};

const TITLE_FILLER = new Set(["the", "a", "an", "and", "of", "novel", "book", "ebook", "volume", "vol"]);

function titleWords(title: string) {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1 && !TITLE_FILLER.has(word));
}

/**
 * Whether the title inside a file could be the book's title. They differ in small ways
 * ("Dracula" and "Dracula: A Novel"), so one shared word is enough; none at all means the
 * file is most likely another book.
 */
export function titlesMatch(fileTitle: string, bookTitle: string): boolean {
  const file = titleWords(fileTitle);
  const book = new Set(titleWords(bookTitle));
  if (file.length === 0 || book.size === 0) return true;
  return file.some((word) => book.has(word));
}

const MIN_CHARS = 1800;
/** PDF pages read together, so the text runs on instead of each one starting a new page. */
const PDF_STEP = 20;

const cache = new Map<string, Promise<BookInsideText>>();

/**
 * The first pages, so the book opens at once; `loadBookRest` goes on from there.
 * Loads once per file link; later openings of the same book are instant.
 */
export function loadBookInside(
  url: string,
  format: "epub" | "pdf",
  passage: FocusPassage | null | undefined,
): Promise<BookInsideText> {
  const key = `${url}#${passage ? `${passage.section}:${passage.start}:${passage.end}` : "-"}`;
  let pending = cache.get(key);
  if (!pending) {
    pending = (format === "pdf" ? loadPdf(url, passage) : loadEpub(url, passage)).catch((error) => {
      cache.delete(key);
      throw error;
    });
    cache.set(key, pending);
  }
  return pending;
}

/** What is written in the pages of a room's book that the viewer can see: the ones around the part. */
export function roomBookInside(pages: RoomPages["pages"], passage: FocusPassage | null | undefined): BookInsideText {
  const paragraphs = roomParagraphs(pages).map(({ section, block, text, heading }) => ({
    text,
    heading,
    current: Boolean(passage && section === passage.section && block >= passage.start && block <= passage.end),
  }));
  return { paragraphs, where: passage ? "Where the group is reading" : "From the beginning", next: null };
}

/** Lets go of a book's text once its file link is no longer used. */
export function forgetBookInside(url: string) {
  files.delete(url);
  for (const key of cache.keys()) if (key.startsWith(`${url}#`)) cache.delete(key);
}

/**
 * The rest of the book after its first pages, a chapter (or a run of PDF pages) at a
 * time, so the page stays smooth while a long book is read. Stop by leaving the loop.
 */
export async function* loadBookRest(
  url: string,
  format: "epub" | "pdf",
  from: number,
  passage: FocusPassage | null | undefined,
): AsyncGenerator<InsideParagraph[]> {
  if (format === "pdf") {
    const doc = await openPdf(url);
    try {
      for (let first = from; first <= doc.numPages; first += PDF_STEP) {
        const part: InsideParagraph[] = [];
        for (let number = first; number < first + PDF_STEP && number <= doc.numPages; number += 1) {
          part.push(...(await pdfPageParagraphs(doc, number, passage)));
        }
        if (part.length) yield part;
      }
    } finally {
      void doc.destroy();
    }
    return;
  }
  const book = await openEpub(url);
  try {
    for (let index = from; ; index += 1) {
      const found = await sectionParagraphs(book, index);
      if (!found) return;
      const part = found.filter((p) => p.text);
      if (part.length) yield part;
    }
  } finally {
    closeEpub(book);
  }
}

function clean(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

const files = new Map<string, Promise<ArrayBuffer>>();

/** The file is fetched once; each reader gets its own copy because they take the buffer over. */
async function fetchBytes(url: string) {
  let pending = files.get(url);
  if (!pending) {
    pending = fetch(url).then((response) => {
      if (!response.ok) throw new Error(`Book file request failed (${response.status})`);
      return response.arrayBuffer();
    });
    pending.catch(() => files.delete(url));
    files.set(url, pending);
  }
  return (await pending).slice(0);
}

type EpubBook = import("epubjs").Book;

async function sectionParagraphs(book: EpubBook, index: number): Promise<InsideParagraph[] | null> {
  const section = book.spine.get(index);
  if (!section) return null;
  const loaded = (await section.load(book.load.bind(book))) as unknown as Element | Document;
  const root =
    (loaded as Document).body ??
    (loaded as Element).querySelector?.("body") ??
    ((loaded as Document).documentElement ?? (loaded as Element));
  // The imprint, colophon and copyright page are about the edition, not the story.
  const clutter = isClutterSection(root.ownerDocument ?? null, section.href) || isClutterSection(root as unknown as Document);
  const blocks = clutter ? [] : findTextBlocks(root as Element);
  section.unload();
  return blocks.map((element) => ({
    text: clean(element.textContent ?? ""),
    heading: /^H[1-6]$/.test(element.tagName.toUpperCase()) || Boolean(element.closest("hgroup, header")),
  }));
}

async function openEpub(url: string): Promise<EpubBook> {
  const [{ default: ePub }, data] = await Promise.all([import("epubjs"), fetchBytes(url)]);
  const book = ePub(data, { openAs: "binary" });
  try {
    await Promise.race([
      book.ready,
      new Promise((_, reject) => {
        book.on("openFailed", () => reject(new Error("This EPUB couldn't be opened")));
        window.setTimeout(() => reject(new Error("Opening the EPUB took too long")), 20000);
      }),
    ]);
    return book;
  } catch (error) {
    book.destroy();
    throw error;
  }
}

/** The text is ready before epub.js has linked the pictures; closing it earlier throws there and leaves their blobs behind. */
function closeEpub(book: EpubBook) {
  void book.opened.then(() => book.destroy());
}

async function loadEpub(url: string, passage: FocusPassage | null | undefined): Promise<BookInsideText> {
  const book = await openEpub(url);
  try {
    // Start at the chapter being read; without one, at the first chapter with real text.
    let index = passage?.section ?? -1;
    let paragraphs: InsideParagraph[] = [];
    if (index >= 0) {
      paragraphs = (await sectionParagraphs(book, index)) ?? [];
      if (passage) {
        paragraphs = paragraphs.map((p, i) => (i >= passage.start && i <= passage.end ? { ...p, current: true } : p));
      }
    } else {
      for (let i = 0; i < 20; i += 1) {
        const found = await sectionParagraphs(book, i);
        if (found === null) break;
        const chars = found.reduce((sum, p) => sum + p.text.length, 0);
        // A book of short parts (poems, letters) has none that long: it starts at the first with any text.
        if (chars > 600 || (chars > 0 && index < 0)) {
          index = i;
          paragraphs = found;
          if (chars > 600) break;
        }
      }
    }
    // A short chapter runs on into the next one, like a real book.
    let next = index + 1;
    let ended = index < 0;
    while (index >= 0 && paragraphs.reduce((s, p) => s + p.text.length, 0) < MIN_CHARS && next < index + 4) {
      const more = await sectionParagraphs(book, next);
      if (!more) {
        ended = true;
        break;
      }
      paragraphs = paragraphs.concat(more);
      next += 1;
    }
    const where = passage ? "Where the group is reading" : "From the beginning";
    const metadata = (book as unknown as { packaging?: { metadata?: { title?: string } } }).packaging?.metadata;
    const fileTitle = clean(metadata?.title ?? "") || undefined;
    return { paragraphs: paragraphs.filter((p) => p.text), where, fileTitle, next: ended ? null : next };
  } finally {
    closeEpub(book);
  }
}

type PdfDoc = import("pdfjs-dist").PDFDocumentProxy;

async function openPdf(url: string): Promise<PdfDoc> {
  return await openPdfData(await fetchBytes(url));
}

async function pdfPageParagraphs(
  doc: PdfDoc,
  number: number,
  passage: FocusPassage | null | undefined,
): Promise<InsideParagraph[]> {
  const page = await doc.getPage(number);
  const content = await page.getTextContent();
  let text = "";
  for (const item of content.items) {
    if (!("str" in item)) continue;
    text += item.str;
    text += item.hasEOL ? "\n" : " ";
  }
  const current = !!passage && number >= passage.start && number <= passage.end;
  // Blank lines split paragraphs; single line breaks inside one are joined.
  return text
    .split(/\n\s*\n/)
    .map(clean)
    .filter(Boolean)
    .map((line) => ({ text: line, current }));
}

async function loadPdf(url: string, passage: FocusPassage | null | undefined): Promise<BookInsideText> {
  const doc = await openPdf(url);
  try {
    const first = Math.min(Math.max(1, passage?.start ?? 1), doc.numPages);
    const paragraphs: InsideParagraph[] = [];
    let chars = 0;
    let next = first;
    while (next <= doc.numPages && next < first + 6 && chars <= MIN_CHARS * 2) {
      const found = await pdfPageParagraphs(doc, next, passage);
      paragraphs.push(...found);
      chars += found.reduce((sum, p) => sum + p.text.length, 0);
      next += 1;
    }
    const where = passage ? "Where the group is reading" : "From the first page";
    return { paragraphs, where, next: next <= doc.numPages ? next : null };
  } finally {
    void doc.destroy();
  }
}
