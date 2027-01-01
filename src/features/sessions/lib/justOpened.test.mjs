import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { forgetJustOpened, leaveForRoom, readJustOpened, savedJustOpened, takeBookToOpen } from "./justOpened.ts";

beforeEach(() => {
  const kept = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  };
});

test("the room gets its passcode, and only that room", () => {
  leaveForRoom("s1", { passcode: "ABC234", bookId: "b1" });
  assert.deepEqual(readJustOpened(savedJustOpened("s1")), { passcode: "ABC234" });
  assert.equal(readJustOpened(savedJustOpened("s2")), null);
  forgetJustOpened("s1");
  assert.equal(savedJustOpened("s1"), null);
});

test("the book opens by itself once, and never another book", () => {
  leaveForRoom("s1", { bookId: "b1" });
  assert.equal(takeBookToOpen("b2"), false);
  assert.equal(takeBookToOpen("b1"), true);
  assert.equal(takeBookToOpen("b1"), false);
});

test("a room opened for the host's own book forgets an earlier pick", () => {
  leaveForRoom("s1", { bookId: "b1" });
  leaveForRoom("s2", {});
  assert.equal(takeBookToOpen("b1"), false);
});

test("without storage nothing breaks", () => {
  globalThis.sessionStorage = undefined;
  leaveForRoom("s1", { passcode: "ABC234", bookId: "b1" });
  assert.equal(readJustOpened(savedJustOpened("s1")), null);
  assert.equal(takeBookToOpen("b1"), false);
});
