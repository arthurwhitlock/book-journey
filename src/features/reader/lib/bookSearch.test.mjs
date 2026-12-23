// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { findSpots, pagesAway, placesAround, searchWords, snippetAt } from "./bookSearch.ts";

const found = (text, words) => findSpots(text, words).map(([from, to]) => text.slice(from, to));

test("a word is found at the start of words, whatever its ending or case", () => {
  assert.deepEqual(found("Glance up. She glanced at him, a glance.", "glance"), ["Glance", "glanced", "glance"]);
  assert.deepEqual(found("The cat sat near the wildcat.", "cat"), ["cat"]);
  assert.deepEqual(found("nothing here", "glance"), []);
});

test("accents, curly quotes and soft hyphens don't get in the way", () => {
  assert.deepEqual(found("At the café, the CAFÉ.", "cafe"), ["café", "CAFÉ"]);
  assert.deepEqual(found("He didn’t go.", "didn't"), ["didn’t"]);
  assert.deepEqual(found("an ex\u00adtra\u00adordinary gift", "extraordinary"), ["ex\u00adtra\u00adordinary"]);
  assert.deepEqual(found("İstanbul ve ılık şekil", "istanbul"), ["İstanbul"]);
  assert.deepEqual(found("İstanbul ve ılık şekil", "sekil"), ["şekil"]);
});

test("several words are found across a line break", () => {
  assert.deepEqual(found("Hello, old\n  sport, said the old man.", "old sport"), ["old\n  sport"]);
});

test("what was typed is a word, not a pattern", () => {
  assert.deepEqual(found("a.b and axb", "a.b"), ["a.b"]);
  assert.deepEqual(found("(what) [ever]", "what"), ["what"]);
});

test("languages without spaces between words match anywhere", () => {
  assert.deepEqual(found("我喜欢读书", "读书"), ["读书"]);
});

test("the search waits for two letters", () => {
  assert.equal(searchWords(" a "), null);
  assert.equal(searchWords("  “old   sport,” "), "old sport");
  assert.equal(searchWords("书"), "书");
  assert.equal(searchWords("—"), null);
});

test("a snippet is cut between words and says where it was cut", () => {
  const text = `${"before ".repeat(20)}glance ${"after ".repeat(30)}`.trim();
  const { before, match, after } = snippetAt(text, findSpots(text, "glance")[0]);
  assert.equal(match, "glance");
  assert.match(before, /^…(before )+$/);
  assert.match(after, /^( after)+…$/);
  assert.deepEqual(snippetAt("A glance.", [2, 8]), { before: "A ", match: "glance", after: "." });
});

test("how far a place is from the page on screen", () => {
  const page = { from: 1000, to: 2000, size: 1000 };
  assert.deepEqual(
    [1000, 1999, 2000, 2999, 3000, 999, 0].map((at) => pagesAway(at, page)),
    [0, 0, 1, 1, 2, -1, -1],
  );
  // Two pages of a PDF side by side, counted in pages.
  const spread = { from: 6, to: 8, size: 1 };
  assert.deepEqual([4, 5, 6, 7, 8, 9].map((at) => pagesAway(at, spread)), [-2, -1, 0, 0, 1, 2]);
});

test("the closest places come first, and the listed ones are around the page", () => {
  const page = { from: 500, to: 600, size: 100 };
  assert.deepEqual(placesAround([10, 480, 520, 590, 900], page, 200, 3), { first: 0, near: [2, 3, 1] });

  const everywhere = Array.from({ length: 1000 }, (_, index) => index * 10);
  const { first, near } = placesAround(everywhere, { from: 5000, to: 5010, size: 100 }, 200);
  assert.equal(first, 400);
  assert.deepEqual(near.map((index) => everywhere[first + index]), [5000, 5010, 4990, 5020, 4980]);
  // At either end of the book the list still has as many as it can.
  assert.equal(placesAround(everywhere, { from: 0, to: 10, size: 100 }, 200).first, 0);
  assert.equal(placesAround(everywhere, { from: 9990, to: 9999, size: 100 }, 200).first, 800);
  assert.deepEqual(placesAround([], page, 200), { first: 0, near: [] });
});
