/**
 * The pages of a book whose text has no fixed pages on screen (EPUB).
 *
 * How much fits on a screen changes with the text size and the device, so a screen is never
 * a page here. A page is what the printed book had when the file says so, and otherwise the
 * same stretch of text for everybody.
 */

/** About 290 words, what a page of a printed novel holds. */
export const PAGE_LETTERS = 1600;

/** Where a printed page begins, in letters from the start of the book's text. */
export type PageMark = { at: number; label: string };

export type BookPages = {
  /** The letter each page begins at, the first one at 0. */
  starts: number[];
  /** What is printed on each page; null when the pages are only counted. */
  labels: string[] | null;
  /** How long the book's text is. */
  letters: number;
};

/** Letters of one page that are on screen, and how many the page has. */
export type PageSpan = { page: number; letters: number; from: number; to: number };

export function countedPages(letters: number): BookPages {
  const count = Math.max(1, Math.round(letters / PAGE_LETTERS));
  return { starts: Array.from({ length: count }, (_, index) => index * PAGE_LETTERS), labels: null, letters };
}

const isNumber = (label: string) => /^\d+$/.test(label);

/** "{vii}", "[12]" and "Page 12" are all printed page numbers. */
function pageLabel(text: string) {
  return text.replace(/^\s*(page|pg\.?|p\.)\s+/i, "").replace(/[^\p{L}\p{N}.–-]/gu, "");
}

/** The printed book's pages, or null when the file names too few of them to go by. */
export function printedPages(letters: number, marks: readonly PageMark[]): BookPages | null {
  const pages = marks
    .map(({ at, label }) => ({ at, label: pageLabel(label) }))
    .filter(({ label }) => label)
    .sort((a, b) => a.at - b.at);
  const perPage = letters / pages.length;
  if (!pages.some(({ label }) => isNumber(label))) return null;
  if (pages.length < 5 || perPage < 200 || perPage > 8000) return null;
  // What comes before the first number, such as a preface, still has pages.
  const before = pages[0]!.at > 0 ? countedPages(pages[0]!.at).starts : [];
  return {
    starts: [...before, ...pages.map(({ at }) => at)],
    labels: [...before.map(() => ""), ...pages.map(({ label }) => label)],
    letters,
  };
}

/** The page a letter is on. */
export function pageAt(pages: BookPages, letter: number): number {
  return Math.max(0, pages.starts.findLastIndex((start) => start <= letter));
}

/** The number a page goes by, or "" for one without. */
export function pageNumber(pages: BookPages, page: number): string {
  return pages.labels ? (pages.labels[page] ?? "") : String(page + 1);
}

/** The last page that has a number; an index at the back can go by letters. */
export function lastPageNumber(pages: BookPages): number {
  return pages.labels ? Number(pages.labels.findLast(isNumber)) : pages.starts.length;
}

/** "Page 12 of 240" */
export function pageName(pages: BookPages, page: number): string {
  const number = pageNumber(pages, page);
  return number ? `Page ${number} of ${lastPageNumber(pages)}` : "";
}

/** The letter where the page with this number begins, or the closest page when there is none. */
export function letterOfPage(pages: BookPages, number: number): number {
  const last = pages.starts.length - 1;
  if (!pages.labels) return pages.starts[Math.min(last, Math.max(0, Math.round(number) - 1))]!;
  let closest = 0;
  let distance = Infinity;
  pages.labels.forEach((label, page) => {
    const away = isNumber(label) ? Math.abs(Number(label) - number) : Infinity;
    if (away < distance) [closest, distance] = [page, away];
  });
  return pages.starts[closest]!;
}

/** The pages between two letters, each with the part of it that lies there. */
export function pagesBetween(pages: BookPages, from: number, to: number): PageSpan[] {
  const spans: PageSpan[] = [];
  for (let page = pageAt(pages, from); page < pages.starts.length && pages.starts[page]! < to; page += 1) {
    const start = pages.starts[page]!;
    const end = pages.starts[page + 1] ?? pages.letters;
    if (end <= start || Math.min(end, to) <= Math.max(start, from)) continue;
    spans.push({
      page,
      letters: end - start,
      from: Math.max(start, from) - start,
      to: Math.min(end, to) - start,
    });
  }
  return spans;
}
