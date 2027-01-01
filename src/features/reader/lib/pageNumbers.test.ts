// @vitest-environment jsdom
import { describe, expect, test } from "vitest";

import { letterAt, type MeasuredBook, pagesOf, placeOfLetter } from "./measureBook";
import {
  evenPages,
  firstChapter,
  fullPageLetters,
  marksIn,
  pageAt,
  pageLabelOf,
  printedPages,
  printedPageScale,
  startOfPage,
} from "./pageNumbers";
import { findTextBlocks, flatText } from "./passage";

const TEXT = "word ".repeat(40);

function file(html: string, from = 0) {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const blocks = findTextBlocks(doc.body);
  let at = from;
  const begins = blocks.map((block) => {
    const start = at;
    at += flatText(block).length;
    return start;
  });
  return { doc, blocks, begins, end: at };
}

const mark = (page: string) => `<span class="pagenum"><a id="page_${page}">{${page}}</a></span>`;

describe("a printed book's own page marks", () => {
  test("are read once each, with the letter they stand at, wherever the file puts them", () => {
    const { doc, blocks, begins, end } = file(
      `<p>${TEXT}${mark("2")}${TEXT}</p>${mark("3")}<p>${TEXT}</p><p>${TEXT}</p>${mark("4")}`,
    );
    expect(marksIn(doc, blocks, begins, end)).toEqual([
      { label: "2", at: 200 },
      { label: "3", at: 403 },
      { label: "4", at: end },
    ]);
  });

  test("are told apart from links to pages, footnotes and boxes named after a page", () => {
    const label = (html: string) => {
      const { doc } = file(html);
      return pageLabelOf(doc.body.firstElementChild!);
    };
    expect(label('<span class="pagenum">[Pg 37]</span>')).toBe("37");
    expect(label('<span class="pagenum">{xvi}</span>')).toBe("xvi");
    expect(label('<span role="doc-pagebreak" id="pg12" aria-label="12"></span>')).toBe("12");
    expect(label('<a id="Page_476"></a>')).toBe("476");
    expect(label('<a class="pginternal" href="#page_9">9</a>')).toBeNull();
    expect(label('<div class="page"><p>It is a truth universally acknowledged</p></div>')).toBeNull();
  });

  const marks = (numbers: (number | string)[], every = 1000) =>
    numbers.map((number, index) => ({ label: String(number), at: (index + 1) * every }));

  test("count the book as it was printed: the last number is the total", () => {
    const pages = printedPages(marks(["ix", "x", 2, 3, 4, 5, 6, 7, 8, 9, 10]), [2400], 12_000)!;
    expect(pages.source).toBe("printed");
    expect(pages.last).toBe(10);
    expect(pageAt(pages, 500)).toBeNull();
    expect(pageAt(pages, 1500)?.label).toBe("ix");
    // Page 1 carries no number in print. It starts where the chapter does.
    expect(pageAt(pages, 2399)?.label).toBe("x");
    expect(pageAt(pages, 2400)?.label).toBe("1");
    expect(pageAt(pages, 3000)?.label).toBe("2");
    expect(pageAt(pages, 11_999)?.label).toBe("10");
  });

  test("a number left off where a chapter opens, or beside a picture, is filled in", () => {
    const pages = printedPages(marks([1, 2, 3, 5, 6, 7, 10, 11, 12]), [3300], 10_000)!;
    expect(pageAt(pages, 3299)?.label).toBe("3");
    expect(pageAt(pages, 3300)?.label).toBe("4");
    expect(pageAt(pages, 6400)?.label).toBe("8");
    expect(pageAt(pages, 6700)?.label).toBe("9");
    expect(pages.last).toBe(12);
  });

  test("a stray number doesn't break the count", () => {
    const pages = printedPages(marks([1, 2, 3, 400, 4, 5, 6, 7, 8, 9, 10]), [], 11_000)!;
    expect(pages.last).toBe(10);
    expect(pageAt(pages, 4500)?.label).toBe("3");
  });

  test("a few numbers, or numbers in one chapter only, are not the book's pages", () => {
    expect(printedPages(marks([1, 2, 3]), [], 4000)).toBeNull();
    expect(printedPages(marks([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), [], 100_000)).toBeNull();
    expect(printedPages(marks([1, 1, 1, 2, 1, 1, 2, 3, 1, 1, 1, 1]), [], 13_000)).toBeNull();
  });
});

describe("pages without marks", () => {
  test("a reader's own copy gives exactly its page count, from the first chapter on", () => {
    const pages = evenPages("copy", 1000, 101_000, 200);
    expect(pages.last).toBe(200);
    expect(pageAt(pages, 999)).toBeNull();
    expect(pageAt(pages, 1000)?.label).toBe("1");
    expect(pageAt(pages, 1500)?.label).toBe("2");
    expect(pageAt(pages, 100_999)?.label).toBe("200");
  });

  test("the first chapter is found behind a preface", () => {
    expect(firstChapter(["Cover", "Preface", "List of Illustrations", "Chapter I.", "Chapter II."])).toBe(3);
    expect(firstChapter(["Introduction", "I", "II"])).toBe(1);
    expect(firstChapter(["In the Beginning", "Later"])).toBe(-1);
  });
});

describe("one printed page at a time", () => {
  const pages = printedPages(
    Array.from({ length: 100 }, (_, index) => ({ label: String(index + 1), at: index * 1450 })),
    [],
    145_000,
  )!;

  test("sizes the letters so a full page fits the screen, and never too small to read", () => {
    const letters = fullPageLetters(pages);
    expect(letters).toBe(1450);
    const desktop = printedPageScale(600, 640, letters);
    const phone = printedPageScale(340, 560, letters);
    expect(desktop).toBeGreaterThan(phone);
    expect(phone * 16).toBeGreaterThanOrEqual(11);
    // The text a page holds at that size takes less room than the screen has.
    const size = phone * 16;
    const lines = Math.ceil((letters * size * 0.45) / 340);
    expect(lines * size * 1.5).toBeLessThan(560);
  });
});

test("every page's start leads to its place in the file and back to the same page", () => {
  const begins = [[0], [0, 300, 900, 900], [900, 2500, 2500]];
  const book: MeasuredBook = { begins, length: 2500, body: 0, printed: null, estimate: 1 };
  for (const copy of [1, 7, 50]) {
    const pages = pagesOf(book, copy);
    for (let page = 1; page <= copy; page += 1) {
      const at = startOfPage(pages, page)!;
      const place = placeOfLetter(book, at)!;
      expect(letterAt(book, place)).toBe(at);
      expect(pageAt(pages, at)?.label).toBe(String(page));
    }
  }
  expect(startOfPage(pagesOf(book, 7), 99)).toBe(startOfPage(pagesOf(book, 7), 7));
});
