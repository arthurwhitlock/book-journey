// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { placeCard, unionBox } from "./placeCard.ts";

const view = { width: 1000, height: 800 };
const card = { width: 300, height: 200 };
const box = (left, top, width, height) => ({ left, top, width, height });

test("with nothing to point at, the card sits in the middle", () => {
  assert.deepEqual(placeCard(null, card, view), { left: 350, top: 300 });
});

test("the card goes below, and above when there is no room below", () => {
  assert.deepEqual(placeCard(box(400, 20, 200, 40), card, view), { left: 350, top: 74 });
  assert.deepEqual(placeCard(box(400, 740, 200, 40), card, view), { left: 350, top: 526 });
});

test("a tall thing at the side gets the card next to it", () => {
  assert.deepEqual(placeCard(box(0, 50, 200, 700), card, view), { left: 214, top: 300 });
  assert.deepEqual(placeCard(box(800, 50, 200, 700), card, view), { left: 486, top: 300 });
});

test("the card never leaves the screen", () => {
  assert.equal(placeCard(box(980, 20, 20, 20), card, view).left, 688);
  assert.equal(placeCard(box(0, 20, 20, 20), card, view).left, 12);
  assert.deepEqual(placeCard(box(0, 0, 1000, 800), card, view), { left: 350, top: 588 });
  assert.deepEqual(placeCard(null, { width: 300, height: 900 }, view), { left: 350, top: 12 });
});

test("one box goes around several", () => {
  assert.equal(unionBox([]), null);
  assert.deepEqual(unionBox([box(10, 10, 20, 20), box(50, 5, 10, 10)]), box(10, 5, 50, 25));
});
