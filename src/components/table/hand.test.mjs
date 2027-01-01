import assert from "node:assert/strict";
import { test } from "node:test";

import { HANDS, handFor, INKS } from "./hand.ts";

test("a name is always written in the same hand, however it is typed", () => {
  assert.deepEqual(handFor("Mira"), handFor(" mira "));
});

test("every name gets a hand and an ink that exist", () => {
  for (const name of ["", "Nora", "Şükrü", "李雷", "🙂", "Quiet Heron 412"]) {
    const { hand, ink } = handFor(name);
    assert.ok(hand >= 1 && hand <= HANDS, name);
    assert.ok(ink >= 1 && ink <= INKS, name);
  }
});

test("a table of names isn't all in one hand", () => {
  const hands = new Set(["Nora", "Mira", "Theo", "Sam", "Ana", "Leo", "Ines", "Kai"].map((name) => handFor(name).hand));
  assert.ok(hands.size > 1);
});
