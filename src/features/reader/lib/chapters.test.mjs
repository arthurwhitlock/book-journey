// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { chapterName, chapterScore, findChapterIndex, isBareNumber, stepChapter } from "./chapters.ts";

const BOOK = [
  { label: "Part One", href: "a.html" },
  { label: "Chapter 1", href: "a.html" },
  { label: "Chapter 2", href: "b.html#two" },
  { label: "Chapter 3", href: "b.html#three" },
];

test("the chapter on screen is found by its spot, then by its file", () => {
  assert.equal(findChapterIndex(BOOK, "b.html#three"), 3);
  assert.equal(findChapterIndex(BOOK, "b.html#elsewhere"), 2);
  assert.equal(findChapterIndex(BOOK, "a.html"), 1);
  assert.equal(findChapterIndex(BOOK, "z.html"), -1);
  assert.equal(findChapterIndex(BOOK, undefined), -1);
});

test("next and previous always open another spot", () => {
  assert.equal(stepChapter(BOOK, -1, 1), 0);
  assert.equal(stepChapter(BOOK, 1, 1), 2);
  assert.equal(stepChapter(BOOK, 2, -1), 1);
  assert.equal(stepChapter(BOOK, 1, -1), -1);
  assert.equal(stepChapter(BOOK, 3, 1), -1);
  assert.equal(stepChapter(BOOK, -1, -1), -1);
});

test("search finds a chapter by number or by words, without case and accents", () => {
  assert.equal(chapterScore("Down the Rabbit-Hole", 4, "4"), 1);
  assert.equal(chapterScore("Down the Rabbit-Hole", 4, "14"), 0);
  assert.ok(chapterScore("Down the Rabbit-Hole", 4, "rabbit") > 0);
  assert.ok(chapterScore("IŞIK", 2, "ışık") > 0);
  assert.ok(chapterScore("İstanbul", 2, "istan") > 0);
  assert.ok(chapterScore("Chapter 4", 9, "4") < chapterScore("Tea", 4, "4"));
  assert.equal(chapterScore("Tea", 1, " "), 1);
});

test("a chapter that is only a number is named as a chapter", () => {
  assert.equal(chapterName("28"), "Chapter 28");
  assert.equal(chapterName(" XII. "), "Chapter XII");
  assert.equal(chapterName("Chapter 3"), "Chapter 3");
  assert.equal(chapterName("Mix"), "Mix");
  assert.equal(chapterName("1984"), "1984");
  assert.equal(isBareNumber("28 Days"), false);
  assert.equal(chapterName(""), "");
});

test("a picture's words in front of a chapter's number are left out of its name", () => {
  assert.equal(chapterName("delighted to see their dear friend again. CHAPTER XVII."), "CHAPTER XVII");
  assert.equal(chapterName("XVII."), "Chapter XVII");
  assert.equal(chapterName("The Long Chapter One"), "The Long Chapter One");
  assert.equal(chapterName("Chapter 3. The Pool of Tears"), "Chapter 3. The Pool of Tears");
});
