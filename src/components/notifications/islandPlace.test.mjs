import assert from "node:assert/strict";
import test from "node:test";

import { placeIsland } from "./islandPlace.ts";

const screen = { width: 1000, height: 800 };
const box = (left, top, right, bottom) => ({ left, top, right, bottom });

test("the island sits at the top when the middle is free", () => {
  const bar = [box(10, 10, 300, 50), box(800, 10, 990, 50)];
  assert.equal(placeIsland(bar, { width: 300, height: 40 }, screen), 12);
});

test("it goes under buttons in the middle, and under the next row too", () => {
  const bar = [box(10, 10, 420, 50), box(450, 10, 700, 50)];
  assert.equal(placeIsland(bar, { width: 300, height: 40 }, screen), 58);
  assert.equal(placeIsland([...bar, box(500, 60, 640, 92)], { width: 300, height: 40 }, screen), 100);
});

test("with no free place it covers the least", () => {
  const full = [box(0, 0, 1000, 200), box(600, 208, 660, 400)];
  assert.equal(placeIsland(full, { width: 300, height: 40 }, screen), 208);
});
