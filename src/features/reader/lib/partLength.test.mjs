// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULT_PASSAGE_WORDS, getPassageWords } from "../../../../convex/lib/passage.ts";
import { DEFAULT_PART_WORDS } from "../../../../convex/lib/readingParts.ts";

test("a turn is about 100 words unless the host chose a length", () => {
  assert.equal(DEFAULT_PASSAGE_WORDS, 100);
  assert.equal(DEFAULT_PART_WORDS, DEFAULT_PASSAGE_WORDS, "the server and the reader agree");
  assert.equal(getPassageWords({}), 100);
  assert.equal(getPassageWords({ passageWords: 150 }), 150);
});
