/**
 * Page numbers that stay the same on every screen and at every text size.
 *
 * An EPUB has no pages of its own: how much fits on the screen depends on the screen. So a
 * page here is a stretch of the book's text, counted in letters from its start. Where the
 * file says where its printed pages begin, those are the pages. Otherwise the text is shared
 * out evenly, over as many pages as the reader's own printed copy has, or as many as a
 * paperback of this length would have. The book's file is only read, never changed.
 */

import { pointInText } from "./passage";

/** Where the pages come from. */
export type PageSource = "printed" | "copy" | "estimate";

/** A page's printed name and the letter of the book it starts at. */
export type PageStart = { label: string; at: number };

export type BookPages = {
  source: PageSource;
  /** In reading order. Text before the first one (a title page) has no page number. */
  starts: readonly PageStart[];
  /** The number on the last page. */
  last: number;
};

/** A printed page number as the file has it, and the letter of the book where it stands. */
export type PageMark = PageStart;

/**
 * Letters on a page when nothing says how long the printed book is. At this length
 * "Pride and Prejudice" comes out between its current Oxford and Penguin paperbacks.
 */
export const LETTERS_PER_PAGE = 1700;
export const MAX_COPY_PAGES = 5000;

/** Fewer marks than this are footnotes or links that only look like page numbers. */
const MIN_MARKS = 8;
/** A longer row of missing numbers than this is a hole in the file, not a picture page. */
const MAX_GAP = 4;

const MARKED =
  '[epub\\:type~="pagebreak"], [role="doc-pagebreak"], [class*="pag" i], [class*="folio" i], [id*="pag" i], [id^="pg" i], [name*="pag" i]';
const NUMBER = /^[\s[({]*(?:pg|pag|page|p|s)?[.\s_-]*(\d{1,4}|[ivxlcdm]{1,8})[\s\])}.]*$/i;
const NUMBER_IN_ID = /^(?:page|pag|pg|p)[._-]?(\d{1,4}|[ivxlcdm]{1,8})$/i;

const isArabic = (label: string) => /^\d+$/.test(label);

/** The page number an element stands for, or null when it isn't a page mark. */
export function pageLabelOf(element: Element): string | null {
  // Page numbers that point somewhere, as in a list of contents, don't start a page.
  if (element.matches("a[href]") || element.closest("nav")) return null;
  const text = (element.textContent ?? "").trim();
  const said = text || element.getAttribute("aria-label") || element.getAttribute("title") || "";
  const found = NUMBER.exec(said.trim()) ?? (text ? null : NUMBER_IN_ID.exec(element.id || element.getAttribute("name") || ""));
  return found ? found[1]!.toLowerCase() : null;
}

/**
 * Printed page marks in one of the book's files. `begins` has the letter each paragraph starts
 * at. With `listed`, the book's own list of pages, only the spots it names by their id.
 */
export function marksIn(
  doc: Document,
  blocks: readonly Element[],
  begins: readonly number[],
  end: number,
  listed?: ReadonlyMap<string, string>,
): PageMark[] {
  const marks: PageMark[] = [];
  const add = (element: Element, label: string) => {
    const point = pointInText(blocks, element, 0);
    marks.push({ label, at: point.block < blocks.length ? begins[point.block]! + point.letter : end });
  };
  if (listed) {
    for (const [id, label] of listed) {
      const element = doc.getElementById(id);
      if (element) add(element, label);
    }
    return marks;
  }
  for (const { element, label } of pageMarks(doc)) add(element, label);
  return marks;
}

/** The elements that stand for a printed page number, in reading order. */
export function pageMarks(doc: Document): { element: Element; label: string }[] {
  const marks: { element: Element; label: string }[] = [];
  let holder: Element | null = null;
  for (const element of Array.from(doc.querySelectorAll(MARKED))) {
    // <span class="pagenum"><a id="page_2">{2}</a></span> is one mark.
    if (holder?.contains(element)) continue;
    const label = pageLabelOf(element);
    if (!label) continue;
    holder = element;
    marks.push({ element, label });
  }
  return marks;
}

/**
 * The printed pages of a book, or null when its marks don't add up to a page count. `opens`
 * are the letters where its chapters start.
 */
export function printedPages(marks: readonly PageMark[], opens: readonly number[], length: number): BookPages | null {
  const numbered = marks.filter(({ label }) => isArabic(label));
  const kept = rising(numbered);
  if (kept.length < MIN_MARKS || kept.length < numbered.length * 0.8) return null;
  const first = kept[0]!;
  const final = kept.at(-1)!;
  // The numbers have to run through the book, not through one chapter of it.
  if (final.at - first.at < length * 0.5) return null;

  const starts: PageStart[] = [];
  let previous: PageStart | undefined;
  for (const { label, at } of marks) {
    if (at >= first.at) break;
    if (!isArabic(label) && label !== previous?.label) starts.push((previous = { label, at }));
  }
  // A first page is rarely numbered in print: the numbers begin on its back.
  const opening = Number(first.label) - 1;
  if (opening >= 1 && opening < MAX_GAP) {
    const from = opens.findLast((at) => at < first.at && at >= (previous?.at ?? 0)) ?? previous?.at ?? 0;
    for (let page = 1; page <= opening; page += 1) {
      starts.push({ label: String(page), at: Math.round(from + ((first.at - from) * (page - 1)) / opening) });
    }
  }
  kept.forEach((mark, index) => {
    starts.push({ label: mark.label, at: mark.at });
    const next = kept[index + 1];
    const missing = next ? Number(next.label) - Number(mark.label) - 1 : 0;
    if (!next || missing < 1 || missing >= MAX_GAP) return;
    // Print also leaves the number off where a chapter opens, and on pages with a picture.
    const chapter = missing === 1 ? opens.find((at) => at > mark.at && at < next.at) : undefined;
    for (let page = 1; page <= missing; page += 1) {
      const at = chapter ?? Math.round(mark.at + ((next.at - mark.at) * page) / (missing + 1));
      starts.push({ label: String(Number(mark.label) + page), at });
    }
  });
  return { source: "printed", starts, last: Number(final.label) };
}

/** The longest run of marks whose numbers only go up, so a stray number doesn't break the count. */
function rising(marks: readonly PageMark[]): PageMark[] {
  // tails[n] is the mark with the lowest number that ends a run of n + 1.
  const tails: number[] = [];
  const before: number[] = [];
  marks.forEach(({ label }, index) => {
    const number = Number(label);
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (Number(marks[tails[middle]!]!.label) < number) low = middle + 1;
      else high = middle;
    }
    before[index] = low > 0 ? tails[low - 1]! : -1;
    tails[low] = index;
  });
  const run: PageMark[] = [];
  for (let index = tails.at(-1) ?? -1; index >= 0; index = before[index]!) run.push(marks[index]!);
  return run.reverse();
}

/** How many letters a well filled page of the printing holds; most pages hold no more. */
export function fullPageLetters({ starts }: BookPages): number {
  const sizes = starts
    .slice(1)
    .map(({ at }, index) => at - starts[index]!.at)
    .sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length * 0.9)] ?? LETTERS_PER_PAGE;
}

/**
 * The text size at which a full printed page fills a screen of this size, as a factor of
 * 16 px letters. It assumes the reader's own line height and a book's usual letter width.
 */
export function printedPageScale(width: number, height: number, letters: number): number {
  const LETTER_WIDTH = 0.45;
  const LINE_HEIGHT = 1.5;
  // Short lines at the end of paragraphs leave part of the page empty.
  const FILLED = 0.8;
  const size = Math.sqrt((width * height * FILLED) / (letters * LETTER_WIDTH * LINE_HEIGHT));
  return Math.min(24, Math.max(11, size)) / 16;
}

/** `count` pages of the same length, from the letter where the first chapter starts to the end. */
export function evenPages(source: "copy" | "estimate", from: number, length: number, count: number): BookPages {
  const pages = Math.max(1, Math.round(count));
  const size = Math.max(0, length - from) / pages;
  const starts = Array.from({ length: pages }, (_, index) => ({
    label: String(index + 1),
    at: Math.round(from + size * index),
  }));
  return { source, starts, last: pages };
}

/** A paperback's page count for a text this long. */
export const estimatedPages = (letters: number) => Math.max(1, Math.round(letters / LETTERS_PER_PAGE));

/** The page a letter of the book is on, or null before the first page. */
export function pageAt(pages: BookPages, at: number): PageStart | null {
  let low = 0;
  let high = pages.starts.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (pages.starts[middle]!.at <= at) low = middle + 1;
    else high = middle;
  }
  return pages.starts[low - 1] ?? null;
}

/** The letter where a page starts; a number past the end gives the last page. */
export function startOfPage(pages: BookPages, page: number): number | null {
  const wanted = Math.min(pages.last, Math.max(1, Math.round(page)));
  let best: PageStart | undefined;
  for (const start of pages.starts) {
    if (!isArabic(start.label)) continue;
    if (Number(start.label) > wanted && best) break;
    best = start;
  }
  return best?.at ?? null;
}

const FIRST_CHAPTER = /^(?:(?:chapter|letter|book|part|act|stave|volume)\s+)?(?:1|i|one|the first)\b/i;

/** Which entry of the contents opens the book itself, after its preface; -1 when none says so. */
export function firstChapter(labels: readonly string[]): number {
  return labels.findIndex((label) => FIRST_CHAPTER.test(label.trim()));
}
