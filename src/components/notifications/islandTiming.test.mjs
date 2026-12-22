import assert from "node:assert/strict";
import test from "node:test";

import { holdMs, idsToDrop } from "./islandTiming.ts";

const LONG =
  "This Discord account already has its own BookJourney profile, so you're signed in to that one. Your other account was left as it was.";

test("a short message stays four seconds, a long one long enough to read", () => {
  assert.equal(holdMs("Passcode copied", false), 4_000);
  assert.ok(holdMs(LONG, false) > 8_000 && holdMs(LONG, false) <= 9_000);
});

test("a message makes room sooner when another waits, but can still be read", () => {
  assert.equal(holdMs("Ada joined", true), 1_800);
  assert.ok(holdMs("Allow the microphone for this site to read aloud.", true) > 3_000);
  assert.equal(holdMs(LONG, true), 4_000);
});

test("the length a caller asks for is kept, and one that stays open stays", () => {
  assert.equal(holdMs("Saved", false, 2_500), 2_500);
  assert.equal(holdMs("Saved", true, 1_000), 1_000);
  assert.equal(holdMs("Working", true, Infinity), Infinity);
});

test("the same words twice are shown once", () => {
  assert.deepEqual(
    idsToDrop([
      { id: 1, title: "Pick an EPUB or a PDF." },
      { id: 2, title: "Pick an EPUB or a PDF." },
      { id: 3, title: "New access request", description: "Ada wants to join." },
      { id: 4, title: "New access request", description: "Lin wants to join." },
    ]),
    [2],
  );
});

test("when many wait, the newest three stay and the one on screen is left alone", () => {
  const six = [1, 2, 3, 4, 5, 6].map((id) => ({ id, title: `Reader ${id} joined the session` }));
  assert.deepEqual(idsToDrop(six), [2, 3]);
  assert.deepEqual(idsToDrop(six.slice(0, 4)), []);
  assert.deepEqual(idsToDrop([]), []);
});
