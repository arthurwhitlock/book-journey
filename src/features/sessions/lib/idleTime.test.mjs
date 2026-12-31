// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import {
  ACTIVE_WRITE_MS,
  SESSION_IDLE_MS,
  SESSION_IDLE_TEXT,
  isActiveWriteDue,
  leftOpenFrom,
} from "../../../../convex/lib/idleTime.ts";

const NOW = 1_800_000_000_000;

test("a session stays while someone was in it within the idle time", () => {
  assert.equal(leftOpenFrom(NOW, NOW), null);
  assert.equal(leftOpenFrom(NOW - SESSION_IDLE_MS + 1, NOW), null);
});

test("a session nobody is in any more ends, as of when the last person was in it", () => {
  assert.equal(leftOpenFrom(NOW - SESSION_IDLE_MS, NOW), NOW - SESSION_IDLE_MS);
  assert.equal(leftOpenFrom(NOW - 5 * SESSION_IDLE_MS, NOW), NOW - 5 * SESSION_IDLE_MS);
});

test("one opened ahead of a Discord event waits for it, and its time counts from the event", () => {
  const opened = NOW - 10 * SESSION_IDLE_MS;
  assert.equal(leftOpenFrom(opened, NOW, NOW + 1), null);
  assert.equal(leftOpenFrom(opened, NOW, NOW - SESSION_IDLE_MS + 1), null);
  assert.equal(leftOpenFrom(opened, NOW, NOW - SESSION_IDLE_MS), NOW - SESSION_IDLE_MS);
});

test("being in a session is written down the first time, then only every few minutes", () => {
  assert.equal(isActiveWriteDue(undefined, NOW), true);
  assert.equal(isActiveWriteDue(NOW - ACTIVE_WRITE_MS + 1, NOW), false);
  assert.equal(isActiveWriteDue(NOW - ACTIVE_WRITE_MS, NOW), true);
  assert.ok(ACTIVE_WRITE_MS * 4 < SESSION_IDLE_MS);
});

test("the time people read is the time that is used", () => {
  assert.equal(SESSION_IDLE_TEXT, `${SESSION_IDLE_MS / 3_600_000} hours`);
});
