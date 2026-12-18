"use client";

import type { FocusPassage } from "@/features/reader/lib/passage";
import { findTextBlocks, isClutterSection } from "@/features/reader/lib/passage";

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

const MAX_PARAGRAPHS = 260;
const MIN_CHARS = 1800;

const cache = new Map<string, Promise<BookInsideText>>();

/** Loads once per file link; later openings of the same book are instant. */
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

async function loadEpub(url: string, passage: FocusPassage | null | undefined): Promise<BookInsideText> {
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
        if (found.reduce((sum, p) => sum + p.text.length, 0) > 600) {
          index = i;
          paragraphs = found;
          break;
        }
      }
    }
    // A short chapter runs on into the next one, like a real book.
    let next = index + 1;
    while (index >= 0 && paragraphs.reduce((s, p) => s + p.text.length, 0) < MIN_CHARS && next < index + 4) {
      const more = await sectionParagraphs(book, next);
      if (!more) break;
      paragraphs = paragraphs.concat(more);
      next += 1;
    }
    const where = passage ? "Where the group is reading" : "From the beginning";
    const metadata = (book as unknown as { packaging?: { metadata?: { title?: string } } }).packaging?.metadata;
    const fileTitle = clean(metadata?.title ?? "") || undefined;
    return { paragraphs: paragraphs.filter((p) => p.text).slice(0, MAX_PARAGRAPHS), where, fileTitle };
  } finally {
    book.destroy();
  }
}

type PdfJs = typeof import("pdfjs-dist");
let pdfJsPromise: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  if (!pdfJsPromise) {
    pdfJsPromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      return pdfjs;
    });
  }
  return pdfJsPromise;
}

async function loadPdf(url: string, passage: FocusPassage | null | undefined): Promise<BookInsideText> {
  const [pdfjs, data] = await Promise.all([loadPdfJs(), fetchBytes(url)]);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  try {
    const first = Math.min(Math.max(1, passage?.start ?? 1), doc.numPages);
    const paragraphs: InsideParagraph[] = [];
    let chars = 0;
    for (let number = first; number <= doc.numPages && number < first + 6; number += 1) {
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
      for (const block of text.split(/\n\s*\n/)) {
        const line = clean(block);
        if (line) {
          paragraphs.push({ text: line, current });
          chars += line.length;
        }
      }
      if (chars > MIN_CHARS * 2) break;
    }
    const where = passage ? "Where the group is reading" : "From the first page";
    return { paragraphs: paragraphs.slice(0, MAX_PARAGRAPHS), where };
  } finally {
    void doc.destroy();
  }
}
