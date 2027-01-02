// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import {
  countedPages,
  letterOfPage,
  PAGE_LETTERS,
  pageAt,
  pageName,
  pagesBetween,
  printedPages,
} from "./bookPages.ts";

test("a book without printed numbers has a page for every 1,600 letters", () => {
  const pages = countedPages(PAGE_LETTERS * 10 + 300);
  assert.equal(pages.starts.length, 10);
  assert.equal(pageName(pages, pageAt(pages, 0)), "Page 1 of 10");
  assert.equal(pageName(pages, pageAt(pages, PAGE_LETTERS * 3)), "Page 4 of 10");
  // What is left over belongs to the last page.
  assert.equal(pageName(pages, pageAt(pages, PAGE_LETTERS * 10 + 299)), "Page 10 of 10");
  assert.equal(countedPages(0).starts.length, 1);
});

test("printed numbers are used as they are printed", () => {
  const marks = ["{v}", "{vi}", "{1}", "Page 2", "[3]", "4"].map((label, index) => ({ label, at: 1000 + index * 1500 }));
  const pages = printedPages(10_500, marks);
  assert.equal(pageName(pages, pageAt(pages, 2600)), "Page vi of 4");
  assert.equal(pageName(pages, pageAt(pages, 5600)), "Page 2 of 4");
  // Before the first number there is a page, but nothing is printed on it.
  assert.equal(pageName(pages, pageAt(pages, 20)), "");
  assert.equal(letterOfPage(pages, 2), 5500);
  assert.equal(letterOfPage(pages, 900), 8500);
});

test("a list of a few numbers is not the book's pages", () => {
  assert.equal(printedPages(500_000, [{ at: 0, label: "1" }, { at: 9000, label: "9" }]), null);
  assert.equal(printedPages(500_000, Array.from({ length: 12 }, (_, i) => ({ at: i, label: String(i) }))), null);
  assert.equal(printedPages(0, []), null);
});

test("a screen can hold part of a page or parts of several", () => {
  const pages = countedPages(PAGE_LETTERS * 4);
  assert.deepEqual(pagesBetween(pages, 100, 500), [{ page: 0, letters: PAGE_LETTERS, from: 100, to: 500 }]);
  assert.deepEqual(
    pagesBetween(pages, PAGE_LETTERS - 50, PAGE_LETTERS * 2 + 10).map(({ page, from, to }) => [page, from, to]),
    [
      [0, PAGE_LETTERS - 50, PAGE_LETTERS],
      [1, 0, PAGE_LETTERS],
      [2, 0, 10],
    ],
  );
  assert.deepEqual(pagesBetween(pages, 300, 300), []);
});
