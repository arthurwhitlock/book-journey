// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { afterSessionText, streakHeadline, streakLines } from "./streakText.ts";

const standing = (more) => ({
  count: 3, lost: 0, best: 7, shields: 0, maxShields: 2, missed: 0, toNextShield: 2, ...more,
});
const after = (more) => ({
  ...standing({}), read: true, shieldsUsed: 0, shieldEarned: false, newBest: false, endedStreak: 0, ...more,
});

test("a running streak says how far the next shield is", () => {
  assert.equal(streakHeadline(standing({})), "3 sessions in a row");
  assert.deepEqual(streakLines(standing({})), ["Read in 2 more sessions in a row to earn a shield."]);
  assert.deepEqual(streakLines(standing({ count: 4, toNextShield: 1 })), ["Read in 1 more session to earn a shield."]);
});

test("a first session isn't called a streak", () => {
  assert.equal(streakHeadline(standing({ count: 1 })), "1 session so far");
});

test("full shields say so, with the reader's own limit", () => {
  assert.deepEqual(streakLines(standing({ count: 20, shields: 4, maxShields: 4, toNextShield: null })), [
    "You hold 4 shields, the most you can have.",
  ]);
});

test("a covered miss with no shield left asks them to read next time", () => {
  assert.deepEqual(streakLines(standing({ count: 6, missed: 1, shields: 0, toNextShield: 4 })), [
    "A shield is covering the session you missed.",
    "Read a turn in the next session to keep your streak.",
  ]);
});

test("an ended streak says what ended and how to start again", () => {
  const ended = standing({ count: 0, lost: 4, missed: 1, toNextShield: 5 });
  assert.equal(streakHeadline(ended), "Your streak of 4 sessions ended");
  assert.deepEqual(streakLines(ended), ["Read a turn in the next session to start again."]);
});

test("the note after a session tells a new best, a used shield and an earned one", () => {
  const text = afterSessionText(after({ count: 10, best: 10, newBest: true, shieldsUsed: 1, shieldEarned: true, shields: 1, toNextShield: 5 }));
  assert.equal(text.title, "10 sessions in a row, your best yet");
  assert.deepEqual(text.lines, [
    "A shield covered the session you missed, so your streak kept going.",
    "You earned a streak shield. It covers one session you miss.",
    "Read in 5 more sessions in a row to earn a shield.",
  ]);
});

test("a reader who starts over learns which streak ended", () => {
  const text = afterSessionText(after({ count: 1, endedStreak: 4, toNextShield: 4 }));
  assert.equal(text.title, "1 session so far");
  assert.equal(text.lines[0], "Your earlier streak of 4 sessions ended after sessions you missed.");
});

test("someone who didn't read learns whether a shield held", () => {
  const held = afterSessionText(after({ read: false, count: 5, missed: 1, toNextShield: 5 }));
  assert.equal(held.title, "Your streak still stands: 5 sessions in a row");
  assert.equal(held.lines[0], "You didn't read a turn this time.");
  const lost = afterSessionText(after({ read: false, count: 0, lost: 3, missed: 1, toNextShield: 5 }));
  assert.equal(lost.title, "Your streak of 3 sessions ended");
});
