// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import {
  addToEnd,
  moveBack,
  nextPart,
  partAt,
  previewPeople,
  previewQueue,
  putInOrder,
  sendToEnd,
  takeOut,
} from "./hostPreview.ts";

const names = (queue) => queue.map((item) => item.name).join(" ");
/** One reader, on top, and places that count up. */
const check = (queue) => {
  assert.deepEqual(queue.map((item) => item.position), queue.map((_, index) => index));
  assert.deepEqual(queue.map((item) => item.status), queue.map((_, index) => (index === 0 ? "reading" : "waiting")));
  return names(queue);
};

test("the turn goes down the list and everyone gets one", () => {
  let queue = previewQueue(0);
  assert.equal(check(queue), "Maya Leo Ida Sam");
  const read = [];
  for (let turn = 0; turn < 4; turn += 1) {
    read.push(queue[0].name);
    queue = sendToEnd(queue, queue[0].userId);
    check(queue);
  }
  assert.deepEqual(read, ["Maya", "Leo", "Ida", "Sam"]);
  assert.equal(names(queue), "Maya Leo Ida Sam");
});

test("the host can skip, move back, reorder, take out and add", () => {
  const queue = previewQueue(0);
  const id = (name) => queue.find((item) => item.name === name).userId;
  assert.equal(check(sendToEnd(queue, id("Leo"))), "Maya Ida Sam Leo");
  assert.equal(check(moveBack(queue, id("Maya"))), "Leo Maya Ida Sam");
  assert.equal(check(moveBack(queue, id("Sam"))), "Maya Leo Ida Sam");
  assert.equal(check(putInOrder(queue, [id("Maya"), id("Sam"), id("Leo"), id("Ida")])), "Maya Sam Leo Ida");
  assert.equal(check(takeOut(queue, id("Maya"))), "Leo Ida Sam");
  const nora = previewPeople(0).find((person) => person.name === "Nora");
  assert.equal(check(addToEnd(queue, nora, 0)), "Maya Leo Ida Sam Nora");
  assert.equal(check(addToEnd(addToEnd(queue, nora, 0), nora, 0)), "Maya Leo Ida Sam Nora");
  assert.deepEqual(sendToEnd([], undefined), []);
});

test("the next part starts where the last one ended", () => {
  assert.deepEqual(partAt({ section: 3, start: 7 }, null), { section: 3, start: 7, end: 7 });
  assert.deepEqual(nextPart({ section: 3, start: 7, end: 9 }, null), { section: 3, start: 10, end: 10 });
  assert.deepEqual(nextPart({ section: 3, start: 7, end: 9, endWord: 40 }, null), {
    section: 3,
    start: 9,
    end: 9,
    startWord: 40,
  });
  assert.deepEqual(partAt({ section: 0, start: 5 }, 2), { section: 0, start: 5, end: 6 });
  assert.deepEqual(nextPart({ section: 0, start: 5, end: 6 }, 2), { section: 0, start: 7, end: 8 });
});
