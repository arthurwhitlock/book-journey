// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { countedPages, PAGE_LETTERS, pagesBetween } from "./bookPages.ts";
import { dayFrom, dayOf, neededMs, PageWatch, pagesRead, unsentPages, withSent } from "./readPages.ts";

const pages = countedPages(PAGE_LETTERS * 30);

/** Turns through the letters `from`..`to`, `screen` letters at a time, `ms` on each screen. */
function turnThrough(watch, from, to, screen, ms) {
  const done = [];
  for (let at = from; at < to; at += screen) {
    const spans = pagesBetween(pages, at, Math.min(to, at + screen));
    for (let passed = 0; passed < ms; passed += 1000) done.push(...watch.pass(spans, Math.min(1000, ms - passed)));
  }
  return done;
}

test("a full page needs about half a minute", () => {
  assert.ok(neededMs(PAGE_LETTERS) > 30_000 && neededMs(PAGE_LETTERS) < 36_000);
});

test("the same reading gives the same pages on a big screen and with large letters", () => {
  const seconds = 50; // for a page
  for (const screen of [2100, 1600, 700, 130]) {
    const read = new Set();
    turnThrough(new PageWatch(read), 0, PAGE_LETTERS * 5, screen, (screen / PAGE_LETTERS) * seconds * 1000);
    assert.deepEqual([...read], [0, 1, 2, 3, 4], `screens of ${screen} letters`);
  }
});

test("flipping through doesn't count, nor does waiting on one piece of a page first", () => {
  const read = new Set();
  const watch = new PageWatch(read);
  turnThrough(watch, 0, PAGE_LETTERS * 10, 400, 900);
  assert.equal(read.size, 0);
  turnThrough(watch, PAGE_LETTERS * 12, PAGE_LETTERS * 12 + 400, 400, 600_000);
  turnThrough(watch, PAGE_LETTERS * 12 + 400, PAGE_LETTERS * 13, 400, 500);
  assert.equal(read.size, 0);
});

test("pages jumped over don't count, and a page counts once", () => {
  const read = new Set();
  const watch = new PageWatch(read);
  turnThrough(watch, 0, PAGE_LETTERS, 800, 25_000);
  turnThrough(watch, PAGE_LETTERS * 20, PAGE_LETTERS * 21, 800, 25_000);
  assert.deepEqual([...read], [0, 20]);
  assert.deepEqual(turnThrough(watch, 0, PAGE_LETTERS, 800, 25_000), []);
});

test("a cover is not a page read, the last lines of a chapter are", () => {
  const read = new Set();
  const watch = new PageWatch(read);
  const few = { letters: 60, from: 0, to: 60 };
  watch.pass([{ page: 0, ...few }], 15_000);
  assert.equal(read.size, 0);
  watch.pass([{ page: 1, letters: 1500, from: 0, to: 1500 }], 40_000);
  watch.pass([{ page: 2, ...few }], 4000);
  assert.deepEqual([...read], [1, 2]);
});

test("a scanned page goes by time alone", () => {
  const read = new Set();
  const watch = new PageWatch(read);
  watch.pass([{ page: 4, letters: 0, from: 0, to: 0 }], 12_000);
  assert.equal(read.size, 0);
  watch.pass([{ page: 4, letters: 0, from: 0, to: 0 }], 9_000);
  assert.deepEqual([...read], [4]);
});

test("the count belongs to one day and can be put right by hand", () => {
  const today = dayOf(new Date(2027, 0, 2, 23, 59));
  assert.equal(today, "2027-01-02");
  const kept = JSON.stringify({ day: today, pages: [3, 4, 5], change: -1 });
  assert.equal(pagesRead(dayFrom(kept, today)), 2);
  assert.equal(pagesRead(dayFrom(kept, "2027-01-03")), 0);
  assert.equal(pagesRead({ day: today, pages: [1], change: -4 }), 0);
  for (const broken of [null, "", "{", "null", '{"day":"2027-01-02","pages":"x"}']) {
    assert.deepEqual(dayFrom(broken, today), { day: today, pages: [], change: 0, sent: 0 });
  }
});

test("Aura is told each page once, also after a correction or a reload", () => {
  const today = "2027-01-02";
  let kept = JSON.stringify({ day: today, pages: [4, 5, 6], change: 1 });
  assert.equal(unsentPages(dayFrom(kept, today)), 4);
  kept = JSON.stringify(withSent(kept, today, 4));
  assert.equal(unsentPages(dayFrom(kept, today)), 0);
  assert.equal(unsentPages({ ...dayFrom(kept, today), change: 0 }), -1);
  // Midnight came while the number was on its way.
  assert.equal(withSent(kept, "2027-01-03", 4), null);
});
