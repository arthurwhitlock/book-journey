import assert from "node:assert/strict";
import test from "node:test";

import { LOOK_EVERY_MS, MAX_TRIES, nextEventStep, RETRY_MS } from "../../../../convex/lib/eventStart.ts";

const now = 1_700_000_000_000;

test("an event that hasn't started is looked at again, at its start or every two minutes", () => {
  const at = (startsAt) => nextEventStep({ ok: false, error: "not_started", startsAt }, now, 7);
  assert.deepEqual(at(now + 3_600_000), { state: "waiting", afterMs: LOOK_EVERY_MS, tries: 0 });
  assert.deepEqual(at(now + 30_000), { state: "waiting", afterMs: 30_000, tries: 0 });
  assert.deepEqual(at(now - 5_000), { state: "waiting", afterMs: 1_000, tries: 0 });
});

test("it ends once people were mentioned, or when the event or the bot is out", () => {
  assert.deepEqual(nextEventStep({ ok: true, mentioned: 12 }, now, 0), { state: "done" });
  for (const error of ["over", "disabled", "invalid"]) {
    assert.deepEqual(nextEventStep({ ok: false, error }, now, 0), { state: "over" });
  }
});

test("a problem that may clear up is tried again, but not forever", () => {
  for (const answer of [{ ok: false, error: "cannot_post" }, { ok: false, error: "not_started" }, null]) {
    assert.deepEqual(nextEventStep(answer, now, 0), { state: "waiting", afterMs: RETRY_MS, tries: 1 });
  }
  assert.deepEqual(nextEventStep(null, now, MAX_TRIES - 1), { state: "over" });
});
