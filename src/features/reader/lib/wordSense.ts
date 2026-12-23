/** Picks which of a word's meanings fits the sentence it was read in. */

export type RankedSense = {
  partOfSpeech: string;
  definition: string;
  examples: string[];
  /** Which of the word's histories it belongs to: a river's bank and a money bank are two words. */
  entry: number;
  /** Its place in that entry. Dictionaries put common meanings first. */
  order: number;
  /** Old or odd spellings and forms, which are hardly ever what a book means. */
  unusual?: boolean;
  /** Extra weight, when the dictionary itself says which meaning a form belongs to. */
  hint?: number;
};

const COMMON = new Set(
  ("a about above after again against all almost also always am an and another any anything are around as at away back be " +
    "became because become been before began being below between both but by came can come could did do does doing done down " +
    "each either else etc even ever every few for from gave get give go goes going gone got had has have having he her here " +
    "hers him himself his how i if in instead into is it its itself just kind know less let like made make many may me might " +
    "more most much must my never no nor not nothing now of off often on once one ones only or other others our out over own " +
    "particular particularly people perhaps person put quite rather really said same say see seem seemed shall she should " +
    "since so some someone something sometimes still such take than that the their them then there these they thing things " +
    "this those though through thus to together too took under until up upon us use used using usually very was way we well " +
    "went were what when where whether which while who whom whose why will with within without would yes yet you your").split(" "),
);

/** One spelling for the forms of a word: "drinks", "drinking" and "drink". */
export function stem(word: string) {
  let base = word.toLowerCase().replace(/['’]s$/, "");
  for (const ending of ["ingly", "edly", "ing", "ies", "ied", "ed", "es", "ly", "s"]) {
    if (base.length - ending.length >= 3 && base.endsWith(ending)) {
      base = base.slice(0, -ending.length);
      if (ending === "ies" || ending === "ied") base += "y";
      break;
    }
  }
  return base.replace(/e$/, "").replace(/([^aeiouls])\1$/, "$1");
}

function contentStems(text: string, skip?: ReadonlySet<string>) {
  const stems: string[] = [];
  for (const [word] of text.matchAll(/[\p{L}\p{M}'’]+/gu)) {
    if (word.length < 3 || COMMON.has(word.toLowerCase())) continue;
    const base = stem(word);
    if (!skip?.has(base)) stems.push(base);
  }
  return stems;
}

/** How near a word has to be to count in full. */
const NEAR = 6;

/** The words of a sentence that can tell meanings apart, with how much each says. */
export function cluesFrom(before: string, after: string, words: string[]) {
  const skip = new Set(words.map(stem));
  const clues = new Map<string, number>();
  const add = (stems: string[]) =>
    stems.forEach((base, index) => clues.set(base, Math.max(clues.get(base) ?? 0, index < NEAR ? 1 : 0.5)));
  add(contentStems(before, skip).reverse());
  add(contentStems(after, skip));
  return clues;
}

/** How much a meaning and its examples have in common with the sentence. */
export function cluesShared(sense: Pick<RankedSense, "definition" | "examples">, clues: ReadonlyMap<string, number>) {
  const defined = new Set(contentStems(sense.definition));
  const shown = new Set(sense.examples.flatMap((example) => contentStems(example)));
  let shared = 0;
  for (const [clue, weight] of clues) {
    if (defined.has(clue)) shared += weight * 0.8;
    else if (shown.has(clue)) shared += weight * 0.5;
  }
  return Math.min(shared, 1.8);
}

export function senseScore(sense: RankedSense, kinds: string[], clues: ReadonlyMap<string, number>) {
  const kind = kinds.indexOf(sense.partOfSpeech);
  let score = kind === 0 ? 4 : kind > 0 ? 3 : 0;
  score -= Math.min(sense.order * 0.3, 1.8) + Math.min(sense.entry * 0.5, 1);
  if (sense.unusual) score -= 2;
  return score + (sense.hint ?? 0) + cluesShared(sense, clues);
}

/** The meanings, best fit first. */
export function rankSenses<T extends RankedSense>(senses: T[], kinds: string[], clues: ReadonlyMap<string, number>): T[] {
  return senses
    .map((sense, index) => ({ sense, index, score: senseScore(sense, kinds, clues) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((item) => item.sense);
}

/**
 * How well a meaning fits a short hint, such as "liquid from the eyes" in "plural of tear
 * (“liquid from the eyes”)". The hint's first word says the most.
 */
export function hintScore(definition: string, hint: string) {
  const defined = new Set(contentStems(definition));
  const score = contentStems(hint).reduce((sum, word, index) => sum + (defined.has(word) ? (index === 0 ? 1 : 0.25) : 0), 0);
  return Math.min(score, 1.5);
}
