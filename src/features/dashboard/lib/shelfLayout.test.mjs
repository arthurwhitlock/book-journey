// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { ADD_ITEM, CASE_W, placeBooks, shelfItemOf, splitShelves } from "./shelfLayout.ts";

const keys = (count) => Array.from({ length: count }, (_, i) => `book ${i * 7919}`);
const shelve = (count) => placeBooks([ADD_ITEM, ...keys(count).map(shelfItemOf)]);

test("every book shows its cover while there is room", () => {
  for (const count of [0, 1, 15, 39]) {
    const places = [...shelve(count).values()];
    assert.equal(places.length, count + 1);
    assert.ok(places.every((place) => place.facing), `${count} books`);
  }
});

test("with more books the last ones turn their spines out, and none is lost", () => {
  for (const count of [40, 60, 100, 140]) {
    const places = [...shelve(count).values()];
    assert.equal(places.length, count + 1);
    const firstSpine = places.findIndex((place) => !place.facing);
    assert.ok(firstSpine >= 8);
    assert.ok(places.slice(firstSpine).every((place) => !place.facing));
  }
  assert.ok([...shelve(300).values()].slice(0, 8).every((place) => place.facing));
});

test("books stay on their shelf and don't overlap", () => {
  for (const count of [15, 60, 300]) {
    const rows = new Map();
    for (const place of shelve(count).values()) {
      const half = (place.facing ? place.width : place.thickness) / 2;
      const row = `${place.shelf}${place.row}`;
      assert.ok(place.x - half >= (rows.get(row) ?? -CASE_W / 2));
      assert.ok(place.x + half <= CASE_W / 2);
      rows.set(row, place.x + half);
    }
  }
});

test("the list splits the books the same way", () => {
  const books = keys(20).map((key) => ({ key }));
  const { mine, more } = splitShelves(books);
  assert.equal(mine.length, 15);
  assert.deepEqual([...mine, ...more], books);
});
