// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { findPartEnd, LINE_BREAK, sentenceStartFrom, splitWords } from "../../../../convex/lib/readingParts.ts";

const BR = LINE_BREAK;
const p = (text, more = {}) => ({ words: splitWords(text), heading: false, group: null, ...more });
const h = (text) => p(text, { heading: true });

/** All parts of a chapter in turn, each as text. */
function readThrough(blocks, target) {
  const parts = [];
  let start = 0;
  let startWord = 0;
  while (start < blocks.length) {
    const end = findPartEnd(blocks, start, startWord, target);
    const words = [];
    for (let b = start; b <= end.block; b += 1) {
      const from = b === start ? startWord : 0;
      const to = b === end.block ? (end.word ?? undefined) : undefined;
      words.push(...blocks[b].words.slice(from, to).map((word) => word.text));
    }
    assert.ok(words.length > 0, "a part always moves on");
    parts.push(words.join(" "));
    if (end.word === undefined) {
      start = end.block + 1;
      startWord = 0;
    } else {
      start = end.block;
      startWord = end.word;
    }
  }
  assert.equal(
    parts.join(" "),
    blocks.flatMap((block) => block.words.map((word) => word.text)).join(" "),
    "nothing is skipped or read twice",
  );
  return parts;
}

const lengths = (parts) => parts.map((part) => part.split(" ").length);
const ENDS = /[.!?…]["”’)]*$/;
const sentence = (n, end = ".") => `Word${" word".repeat(n - 1)}${end}`;

// The start of Pride and Prejudice: every line of the talk is a paragraph of its own.
const PRIDE = [
  h("Chapter 1"),
  p("It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife."),
  p("However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters."),
  p("“My dear Mr. Bennet,” said his lady to him one day, “have you heard that Netherfield Park is let at last?”"),
  p("Mr. Bennet replied that he had not."),
  p("“But it is,” returned she; “for Mrs. Long has just been here, and she told me all about it.”"),
  p("Mr. Bennet made no answer."),
  p("“Do you not want to know who has taken it?” cried his wife impatiently."),
  p("“You want to tell me, and I have no objection to hearing it.”"),
  p("This was invitation enough."),
  p("“Why, my dear, you must know, Mrs. Long says that Netherfield is taken by a young man of large fortune from the north of England; that he came down on Monday in a chaise and four to see the place, and was so much delighted with it, that he agreed with Mr. Morris immediately; that he is to take possession before Michaelmas, and some of his servants are to be in the house by the end of next week.”"),
  p("“What is his name?”"),
  p("“Bingley.”"),
  p("“Is he married or single?”"),
  p("“Oh! Single, my dear, to be sure! A single man of large fortune; four or five thousand a year. What a fine thing for our girls!”"),
  p("“How so? How can it affect them?”"),
  p("“My dear Mr. Bennet,” replied his wife, “how can you be so tiresome! You must know that I am thinking of his marrying one of them.”"),
  p("“Is that his design in settling here?”"),
  p("“Design! Nonsense, how can you talk so! But it is very likely that he may fall in love with one of them, and therefore you must visit him as soon as he comes.”"),
];

test("talk with one line per paragraph gives even parts", () => {
  const parts = readThrough(PRIDE, 150);
  for (const count of lengths(parts)) assert.ok(count >= 105 && count <= 195, `${lengths(parts)}`);
  for (const part of parts) assert.match(part, ENDS);
});

test("smaller parts still end at a full stop, never after “Mr.”", () => {
  for (const target of [50, 80, 100, 200]) {
    for (const part of readThrough(PRIDE, target)) {
      assert.match(part, ENDS);
      assert.doesNotMatch(part, /Mrs?\.$/);
    }
  }
});

test("a very long paragraph is shared between readers at its sentences", () => {
  const parts = readThrough([p(Array.from({ length: 60 }, (_, i) => sentence(8 + (i % 9))).join(" "))], 150);
  assert.ok(parts.length >= 4);
  for (const count of lengths(parts)) assert.ok(count >= 130 && count <= 170, `${lengths(parts)}`);
});

test("empty lines inside one element count as paragraph ends", () => {
  const text = [sentence(70), sentence(75), sentence(20), sentence(60), sentence(70)].join(`${BR}\n ${BR}`);
  assert.deepEqual(lengths(readThrough([p(text)], 150)), [145, 150]);
  assert.equal(splitWords(`One.${BR}\u00a0\u00a0\u00a0Two.`)[1].opensParagraph, true);
  assert.equal(splitWords(`One,${BR}two.`)[1].opensParagraph, false);
});

test("the end of a paragraph is preferred when it is close", () => {
  const blocks = [p(`${sentence(100)} ${sentence(40)}`), p(`${sentence(8)} ${sentence(300)}`), p(sentence(900))];
  assert.deepEqual(findPartEnd(blocks, 0, 0, 150), { block: 0 });
});

test("the last reader of a chapter isn't left with one line", () => {
  const chapter = Array.from({ length: 16 }, () => p(sentence(10)));
  assert.deepEqual(lengths(readThrough(chapter, 150)), [160]);
  const longer = Array.from({ length: 34 }, () => p(sentence(10)));
  for (const count of lengths(readThrough(longer, 150))) assert.ok(count >= 150 && count <= 190);
});

test("a part doesn't run into the next chapter, and a heading stays with its text", () => {
  const blocks = [p(sentence(130)), h("Chapter 2"), p(sentence(150)), p(sentence(10))];
  assert.deepEqual(findPartEnd(blocks, 0, 0, 150), { block: 0 });
  assert.deepEqual(findPartEnd(blocks, 1, 0, 150), { block: 3 });
});

test("short poems are read together", () => {
  const poems = Array.from({ length: 12 }, (_, i) => [h(`Poem ${i}`), p(sentence(30), { group: i })]).flat();
  for (const count of lengths(readThrough(poems, 150))) assert.ok(count >= 90 && count <= 200, `${count}`);
});

test("a sentence that runs over stanzas isn't cut", () => {
  const blocks = [p(sentence(70, ",")), p(`and ${sentence(70, ";")}`), p(`then ${sentence(40)}`), p(sentence(300))];
  assert.deepEqual(findPartEnd(blocks, 0, 0, 150), { block: 2 });
});

test("poems without full stops still end", () => {
  const parts = readThrough(Array.from({ length: 40 }, () => p("no full stops in this verse at all")), 150);
  assert.ok(parts.length >= 1);
  const [first] = lengths(readThrough(Array.from({ length: 400 }, () => p("no full stops in this verse")), 150));
  assert.ok(first <= 200, `${first}`);
});

test("speech tags, numbers and note marks", () => {
  const cut = (text) => readThrough([p(text)], 3);
  assert.deepEqual(cut("“Who is it?” cried his wife. He slept on."), ["“Who is it?” cried his wife.", "He slept on."]);
  assert.deepEqual(cut("It cost 3.50 in town. Nobody paid it."), ["It cost 3.50 in town.", "Nobody paid it."]);
  assert.deepEqual(cut("He went home.[12] She stayed there."), ["He went home.[12]", "She stayed there."]);
  assert.deepEqual(cut("« Oui, je viens. » Il est parti."), ["« Oui, je viens. »", "Il est parti."]);
  assert.deepEqual(cut("— Geliyor musun? dedi Ayşe. İyi olur."), ["— Geliyor musun? dedi Ayşe.", "İyi olur."]);
});

test("text without spaces is measured in letters", () => {
  const parts = readThrough([p("我們今天去看書吧。".repeat(80))], 150);
  assert.ok(parts.length >= 4);
  for (const part of parts) assert.match(part, /。$/);
});

test("a page that opens inside a sentence starts at the next one", () => {
  const from = (text, at) => {
    const words = splitWords(text);
    const start = sentenceStartFrom(words, at);
    return start === null ? null : words[start].text;
  };
  const text = "He met Mr. Holmes there. “Come in,” he said. Then they left.";
  assert.equal(from(text, 0), "He");
  assert.equal(from(text, 1), "“Come");
  assert.equal(from(text, 5), "“Come");
  assert.equal(from(text, 6), "Then");
  assert.equal(from(text, 10), null);
});
