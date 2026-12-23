/**
 * What a word does in its sentence: "left" is a verb in "he had left the house" and an
 * adjective in "his left hand". Worked out in the browser; the book's text goes nowhere.
 */

/** The text of the paragraph on both sides of a word. */
export type WordPlace = { before: string; after: string };

export type WordRole = {
  /** Kinds of word it can be, as Wiktionary names them. Empty when it isn't clear. */
  kinds: string[];
  isName: boolean;
  /** The verb and the small word that may belong together, such as "get along" in "they got along". */
  phrase: { verb: string; particle: string; sure: boolean } | null;
};

type Term = { pre: string; text: string; post: string; tags: Set<string>; root?: string };

const KINDS: [tag: string, kinds: string[]][] = [
  ["Pronoun", ["Pronoun", "Determiner"]],
  ["Particle", ["Adverb", "Preposition"]],
  ["Verb", ["Verb"]],
  ["Adjective", ["Adjective"]],
  ["Adverb", ["Adverb"]],
  ["Preposition", ["Preposition"]],
  ["Conjunction", ["Conjunction"]],
  ["Determiner", ["Determiner", "Article", "Pronoun"]],
  ["Value", ["Numeral", "Number"]],
  ["Noun", ["Noun"]],
];

/** Small words that also begin a phrase of their own: "went on one trip" is hardly "go on". */
const ALSO_PREPOSITIONS = new Set(["on", "in", "by", "over", "through", "around", "about", "across", "after"]);

const SENTENCE_END = /[.!?…]["”’')\]]*\s+(?=["“‘'(\[]*[\p{Lu}\p{N}])/gu;
const SHORT_FORM = /(?:^|[\s"“‘'(])(?:Mr|Mrs|Ms|Dr|St|Prof|Capt|Col|Gen|Lt|Sgt|Rev|Hon|Jr|Sr|vs|[A-Z])\.$/;

/** Where the sentence around a place in a text starts and ends. */
export function sentenceBounds(text: string, at: number): [start: number, end: number] {
  let start = 0;
  for (const match of text.matchAll(SENTENCE_END)) {
    const stop = match.index + match[0].trimEnd().length;
    if (SHORT_FORM.test(text.slice(0, stop))) continue;
    if (stop > at) return [start, stop];
    start = match.index + match[0].length;
  }
  return [start, text.length];
}

/** Turns the terms of a sentence into the role of the word that starts at `at`. */
export function roleFromTerms(terms: Term[], at: number): WordRole | null {
  let offset = 0;
  let found = -1;
  for (let index = 0; index < terms.length; index += 1) {
    const term = terms[index]!;
    offset += term.pre.length;
    // A short form such as "hadn't" is followed by an empty term for its second half.
    if (term.text && at < offset + term.text.length) {
      found = index;
      break;
    }
    offset += term.text.length + term.post.length;
  }
  const term = terms[found];
  if (!term) return null;
  const named = term.tags.has("ProperNoun") || /^\p{Lu}.*['’]s$/u.test(term.text);
  const kinds = named
    ? ["Proper noun", "Noun"]
    : (!term.tags.has("Verb") && needsVerb(terms, found) ? ["Verb"] : KINDS.find(([tag]) => term.tags.has(tag))?.[1]) ?? [];
  return { kinds, isName: named, phrase: phraseAt(terms, found) };
}

const HELPER = /^(?:do|does|did|will|would|can|could|shall|should|may|might|must)(?:n['’]t|not)?$/i;
const SUBJECT = /^(?:i|you|he|she|it|we|they)$/i;

/** "I didn't mean it", "did you mean it" and "I mean it" all have a verb there, whatever else "mean" can be. */
function needsVerb(terms: Term[], index: number) {
  if (!terms[index]!.tags.has("Adjective") && !terms[index]!.tags.has("Noun")) return false;
  if (terms[index]!.tags.has("Pronoun")) return false;
  const before = terms.slice(Math.max(0, index - 5), index).filter((term) => term.text && term.text.toLowerCase() !== "not");
  const last = before.at(-1);
  if (!last || last.post.trim()) return false;
  return HELPER.test(last.text) || SUBJECT.test(last.text);
}

function phraseAt(terms: Term[], index: number): WordRole["phrase"] {
  const isParticle = terms[index]!.tags.has("Particle");
  const verb = isParticle ? terms[index - 1] : terms[index];
  const particle = isParticle ? terms[index] : terms[index + 1];
  if (!verb?.tags.has("PhrasalVerb") || !particle?.tags.has("Particle")) return null;
  // A comma or a stop between them keeps them apart.
  if (verb.post.trim() || particle.pre.trim()) return null;
  const small = particle.text.toLowerCase();
  const next = terms[(isParticle ? index : index + 1) + 1];
  const timeFollows = Boolean(next && (next.tags.has("Value") || next.tags.has("Date")));
  return {
    verb: (verb.root || verb.text).toLowerCase(),
    particle: small,
    sure: !(timeFollows && ALSO_PREPOSITIONS.has(small)),
  };
}

let grammar: Promise<typeof import("compromise/two").default> | null = null;

/** The role of a word in its sentence, or null when the book isn't in English. */
export async function wordRole(word: string, place: WordPlace, language: string | null): Promise<WordRole | null> {
  if (language !== "en") return null;
  const text = place.before + word + place.after;
  const [start, end] = sentenceBounds(text, place.before.length);
  try {
    // About 120 KB, so it only loads once somebody asks about a word.
    grammar ??= import("compromise/two").then((module) => module.default);
    const doc = (await grammar)(text.slice(start, end));
    doc.compute("root");
    return roleFromTerms((doc as unknown as { docs: Term[][] }).docs.flat(), place.before.length - start);
  } catch {
    grammar = null;
    return null;
  }
}
