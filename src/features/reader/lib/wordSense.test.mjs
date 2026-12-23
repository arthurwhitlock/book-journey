// Run with `npm test` (Node 22.18 or newer).
import assert from "node:assert/strict";
import test from "node:test";

import { sentenceBounds, wordRole } from "./wordRole.ts";
import { cluesFrom, hintScore, rankSenses, stem } from "./wordSense.ts";

/** The word between stars, with the text around it. */
function marked(text) {
  const [before, word, after] = text.split("*");
  return { word, place: { before, after } };
}
async function roleIn(text, language = "en") {
  const { word, place } = marked(text);
  return wordRole(word, place, language);
}
const sense = (partOfSpeech, definition, entry = 0, order = 0, more = {}) => ({
  partOfSpeech,
  definition,
  examples: [],
  entry,
  order,
  ...more,
});

test("one spelling is told apart by its place in the sentence", async () => {
  assert.deepEqual((await roleIn("He had *left* the house.")).kinds, ["Verb"]);
  assert.deepEqual((await roleIn("He held it in his *left* hand.")).kinds, ["Adjective"]);
  assert.deepEqual((await roleIn("I didn’t *mean* to hurt you.")).kinds, ["Verb"]);
  assert.deepEqual((await roleIn("She gave him a *mean* look.")).kinds, ["Adjective"]);
  assert.equal(await roleIn("Er ging nach *Haus*.", "de"), null);
});

test("a verb and its small word are found from either side", async () => {
  const phrase = { verb: "get", particle: "along", sure: true };
  assert.deepEqual((await roleIn("That day they began to *get* along, when he had confessed.")).phrase, phrase);
  assert.deepEqual((await roleIn("That day they began to get *along*, when he had confessed.")).phrase, phrase);
  assert.equal((await roleIn("It failed to *go* on one Saturday night.")).phrase.sure, false);
  assert.equal((await roleIn("He sat on the *bank* of the river.")).phrase, null);
});

test("names are known as names", async () => {
  assert.equal((await roleIn("Then *Gatsby* smiled.")).isName, true);
  assert.equal((await roleIn("*Dickie’s* smiles were rare.")).isName, true);
  assert.equal((await roleIn("*Only* gradually did I become aware.")).isName, false);
});

test("a sentence ends at its stop, not at Mr. or a comma", () => {
  const text = "He left. Mr. Gatsby, sick, stayed in bed. “Is he ill?” she asked.";
  const [start, end] = sentenceBounds(text, text.indexOf("sick"));
  assert.equal(text.slice(start, end), "Mr. Gatsby, sick, stayed in bed.");
  assert.deepEqual(sentenceBounds("no stop here", 3), [0, 12]);
});

test("the meaning that shares words with the sentence comes first", () => {
  const money = sense("Noun", "An institution where one can place and borrow money.");
  const river = sense("Noun", "An edge of river, lake, or other watercourse.", 1);
  const roll = sense("Verb", "To roll or incline laterally.");
  const pick = (text) => {
    const { word, place } = marked(text);
    return rankSenses([money, roll, river], ["Noun"], cluesFrom(place.before, place.after, [word]))[0];
  };
  assert.equal(pick("He sat on the *bank* of the river."), river);
  assert.equal(pick("She went to the *bank* for some money."), money);
  assert.equal(pick("He saw the *bank*."), money);
});

test("the kind of word counts more than shared words, and odd forms come last", () => {
  const side = sense("Adjective", "The side of the house toward the west.");
  const depart = sense("Verb", "To depart.", 0, 3);
  const { place } = marked("He had *left* the house.");
  const clues = cluesFrom(place.before, place.after, ["left"]);
  assert.equal(rankSenses([side, depart], ["Verb"], clues)[0], depart);
  const odd = sense("Noun", "Obsolete form of dicky.", 0, 0, { unusual: true });
  const plain = sense("Noun", "A small bird.", 0, 2);
  assert.equal(rankSenses([odd, plain], ["Noun"], new Map())[0], plain);
});

test("a hint in the dictionary points at one of two words", () => {
  assert.ok(hintScore("A drop of clear, salty liquid produced from the eyes.", "liquid from the eyes") > 1);
  assert.equal(hintScore("A hole or break caused by tearing.", "liquid from the eyes"), 0);
  assert.equal(stem("clothing"), stem("clothes"));
  assert.equal(stem("eyes"), stem("eye"));
});
