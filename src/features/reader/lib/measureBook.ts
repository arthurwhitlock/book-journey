import type { Book } from "epubjs";

import { chapterFile } from "./chapters";
import {
  type BookPages,
  estimatedPages,
  evenPages,
  firstChapter,
  marksIn,
  type PageMark,
  printedPages,
} from "./pageNumbers";
import { flatText } from "./passage";

/** An EPUB's text measured in letters, which are the same on every screen. */
export type MeasuredBook = {
  /** For each of its files: the letter each paragraph starts at, and then the letter the file ends at. */
  begins: readonly (readonly number[])[];
  length: number;
  /** The letter the first chapter starts at, after a title page and a preface. */
  body: number;
  /** The pages of the printing the file was made from, when it says where they start. */
  printed: BookPages | null;
  /** Pages a paperback of this length would have. */
  estimate: number;
};

/** What the settings say about a book's pages. */
export type PagesInfo = { printed: number | null; estimate: number };

type Entry = { label: string; href: string };
type Listed = { href?: string; page?: number };

/** The book's own list of printed pages, as [file name, id in it, number]. */
function listedPages(book: Book): Map<string, Map<string, string>> {
  const files = new Map<string, Map<string, string>>();
  const items = (book.pageList as unknown as { pageList?: Listed[] } | undefined)?.pageList ?? [];
  for (const { href, page } of items) {
    const [file = "", id] = (href ?? "").split("#");
    if (!id || !page || !Number.isInteger(page)) continue;
    const name = file.split("/").at(-1)!;
    const ids = files.get(name) ?? new Map<string, string>();
    ids.set(decodeURIComponent(id), String(page));
    files.set(name, ids);
  }
  return files;
}

/** The documents own their paragraphs, so this only reads; `blocksOf` gives a file's paragraphs. */
export async function measureBook(
  book: Book,
  entries: readonly Entry[],
  blocksOf: (section: number) => Promise<readonly Element[]>,
  stopped: () => boolean,
): Promise<MeasuredBook | null> {
  const files = (book.spine as unknown as { spineItems?: { href: string }[] }).spineItems ?? [];
  const lists = listedPages(book);
  const begins: number[][] = [];
  const found: PageMark[] = [];
  const listed: PageMark[] = [];
  const opens = new Map<Entry, number>();
  let letters = 0;
  for (let section = 0; section < files.length; section += 1) {
    const blocks = await blocksOf(section);
    if (stopped()) return null;
    const starts = blocks.map((block) => {
      const at = letters;
      letters += flatText(block).length;
      return at;
    });
    begins.push([...starts, letters]);
    const doc = blocks[0]?.ownerDocument;
    if (!doc) continue;
    const at = (element: Element) => {
      const next = blocks.findIndex((block) => block.contains(element) || element.contains(block) || Boolean(element.compareDocumentPosition(block) & 4));
      return next < 0 ? letters : starts[next]!;
    };
    found.push(...marksIn(doc, blocks, starts, letters));
    const name = files[section]!.href.split("/").at(-1)!;
    const ids = lists.get(name);
    if (ids) listed.push(...marksIn(doc, blocks, starts, letters, ids));
    for (const entry of entries) {
      if (chapterFile(entry.href).split("/").at(-1) !== name) continue;
      const id = entry.href.split("#")[1];
      const heading = id ? doc.getElementById(decodeURIComponent(id)) : null;
      opens.set(entry, heading ? at(heading) : (starts[0] ?? letters));
    }
  }
  const opening = entries[firstChapter(entries.map(({ label }) => label))];
  const body = (opening && opens.get(opening)) ?? 0;
  const chapters = [...opens.values()].sort((a, b) => a - b);
  return {
    begins,
    length: letters,
    // A "Chapter 1" far into the file is the second book of a set.
    body: body < letters / 2 ? body : 0,
    printed: printedPages(listed, chapters, letters) ?? printedPages(found, chapters, letters),
    estimate: estimatedPages(letters - (body < letters / 2 ? body : 0)),
  };
}

/** The pages to count by: the reader's own copy, else the printing in the file, else an estimate. */
export function pagesOf(book: MeasuredBook, copyPages: number | null): BookPages {
  if (copyPages) return evenPages("copy", book.body, book.length, copyPages);
  return book.printed ?? evenPages("estimate", book.body, book.length, book.estimate);
}

/** The file, paragraph and letter in it that a letter of the book is at. */
export function placeOfLetter({ begins }: MeasuredBook, at: number) {
  for (let section = 0; section < begins.length; section += 1) {
    const starts = begins[section]!;
    if (starts.length < 2 || at >= starts.at(-1)!) continue;
    const block = starts.findLastIndex((start, index) => index < starts.length - 1 && start <= at);
    return block < 0 ? { section, block: 0, letter: 0 } : { section, block, letter: at - starts[block]! };
  }
  return null;
}

/** The letter of the book at a letter of one paragraph. */
export function letterAt({ begins }: MeasuredBook, { section, block, letter }: { section: number; block: number; letter: number }) {
  const starts = begins[section];
  if (!starts) return 0;
  return block < starts.length - 1 ? starts[block]! + letter : starts.at(-1)!;
}
