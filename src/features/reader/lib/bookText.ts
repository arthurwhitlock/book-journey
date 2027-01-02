import type { Book } from "epubjs";

import { type BookPages, countedPages, type PageMark, printedPages } from "./bookPages";
import { findTextBlocks, flatText, isClutterSection, pointInText } from "./passage";

/** A place in the book's text: a file of it, a paragraph there, and a letter of that. */
export type TextPoint = { section: number; block: number; letter: number };

/** The whole book's text in letters, the same on every screen and at every text size. */
export type BookText = {
  /** For each file, the letter each of its paragraphs begins at, and where the file ends. */
  begins: number[][];
  pages: BookPages;
};

type SpineItem = { index: number; href: string; linear: boolean; url: string };
type Packaging = { navPath?: string; ncxPath?: string };

const PAGE_BREAKS = '[role~="doc-pagebreak"], [*|type~="pagebreak"]';

/** True for a line of a table of contents: most of it is links. Nobody reads that as a page. */
function isLinkLine(block: Element, letters: number) {
  const linked = Array.from(block.querySelectorAll("a[href]")).reduce(
    (sum, link) => sum + (link.textContent ?? "").trim().length,
    0,
  );
  return linked > letters * 0.6;
}

/** `href` of a file in `folder`, as a path the book's own list of files can be searched for. */
function filePath(href: string, base = "") {
  try {
    const url = new URL(href, `http://book/${base}`);
    return { file: decodeURIComponent(url.pathname), id: decodeURIComponent(url.hash.slice(1)) };
  } catch {
    return null;
  }
}

/** The printed page numbers a file lists: an EPUB 3 page list, or the one of an older file. */
async function listedPages(book: Book) {
  const { navPath, ncxPath } = (book.packaging ?? {}) as Packaging;
  for (const path of [navPath, ncxPath]) {
    if (!path) continue;
    const doc = (await book.load(path).catch(() => null)) as Document | null;
    if (!doc?.querySelectorAll) continue;
    const links = Array.from(doc.querySelectorAll('nav[*|type~="page-list"] a[href], nav[role~="doc-pagelist"] a[href]'));
    const targets = Array.from(doc.querySelectorAll("pageList pageTarget"));
    const pages = [
      ...links.map((link) => ({ label: link.textContent ?? "", href: link.getAttribute("href") })),
      ...targets.map((target) => ({
        label: target.querySelector("navLabel text")?.textContent ?? "",
        href: target.querySelector("content")?.getAttribute("src"),
      })),
    ].flatMap(({ label, href }) => {
      const place = href ? filePath(href, path) : null;
      return place ? [{ label, ...place }] : [];
    });
    if (pages.length > 0) return pages;
  }
  return [];
}

/** Reads the whole book once and works out its pages. Null when `stopped` says so on the way. */
export async function readBookText(book: Book, stopped: () => boolean): Promise<BookText | null> {
  const files = (book.spine as unknown as { spineItems: SpineItem[] }).spineItems ?? [];
  const listed = await listedPages(book);
  const begins: number[][] = [];
  const marks: PageMark[] = [];
  const breaks: PageMark[] = [];
  let letters = 0;
  for (const file of files) {
    // Not `section.load`: that keeps every chapter in memory, and a chapter being drawn.
    const doc = (await book.load(file.url).catch(() => null)) as Document | null;
    if (stopped()) return null;
    const body = doc?.querySelector?.("body");
    const blocks = !doc || !body || !file.linear || isClutterSection(doc, file.href) ? [] : findTextBlocks(body);
    const starts = blocks.map((block) => {
      const begin = letters;
      const { length } = flatText(block);
      if (!isLinkLine(block, length)) letters += length;
      return begin;
    });
    begins.push([...starts, letters]);
    if (!doc || blocks.length === 0) continue;

    const letterOf = (element: Element) => {
      const { block, letter } = pointInText(blocks, element, 0);
      return Math.min((starts[block] ?? letters) + letter, starts[block + 1] ?? letters);
    };
    const path = filePath(file.href)?.file;
    for (const { label, file: target, id } of listed) {
      if (target !== path) continue;
      const element = id ? doc.getElementById(id) : body;
      if (element) marks.push({ label, at: letterOf(element!) });
    }
    if (listed.length > 0) continue;
    for (const element of Array.from(doc.querySelectorAll(PAGE_BREAKS))) {
      const label = element.getAttribute("aria-label") ?? element.getAttribute("title") ?? element.textContent ?? "";
      breaks.push({ label, at: letterOf(element) });
    }
  }
  const printed = printedPages(letters, listed.length > 0 ? marks : breaks);
  return { begins, pages: printed ?? countedPages(letters) };
}

/** Letters from the start of the book to a point in it. */
export function letterAt({ begins }: BookText, { section, block, letter }: TextPoint): number {
  const starts = begins[section];
  if (!starts) return 0;
  const begin = starts[block];
  return begin === undefined ? starts.at(-1)! : Math.min(begin + letter, starts[block + 1] ?? begin);
}

/** The point that lies `letter` letters into the book. */
export function pointAt({ begins, pages }: BookText, letter: number): TextPoint {
  const at = Math.min(Math.max(0, letter), Math.max(0, pages.letters - 1));
  const section = Math.max(0, begins.findIndex((starts) => starts.at(-1)! > at));
  const starts = begins[section] ?? [0];
  const block = Math.max(0, starts.findLastIndex((start, index) => start <= at && index < starts.length - 1));
  return { section, block, letter: at - (starts[block] ?? 0) };
}
