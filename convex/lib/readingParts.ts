/**
 * Splits a chapter into parts of about the same length, one per reader.
 *
 * Paragraphs say nothing about length: in a conversation every line is a paragraph of its
 * own, and some books put a whole chapter into one. So a part is measured in words and
 * always ends where a sentence ends, at a paragraph's end when one is close enough.
 *
 * This file knows nothing of the page (no DOM), so `npm test` can run it as it is. Every
 * device must get the same answer for the same chapter: no layout, no locale, no
 * Intl.Segmenter (its rules differ between browsers).
 */

/** Stands for a <br> in the text handed to `splitWords`. */
export const LINE_BREAK = "\uE000";

export const DEFAULT_PART_WORDS = 100;

export type PartWord = {
  text: string;
  /** Where the word is in the text it was read from. */
  from: number;
  to: number;
  /** An empty line comes before it, so it opens a new paragraph inside the same element. */
  opensParagraph: boolean;
};

export type PartBlock = {
  words: readonly PartWord[];
  heading: boolean;
  /** Changes where a new poem or section begins. */
  group: unknown;
};

/** Where a part ends: after `block`, or after its first `word` words when that is set. */
export type PartEnd = { block: number; word?: number };

// Scripts that don't put spaces between words count letter by letter.
const UNSPACED = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}";
const WORD = new RegExp(`[${UNSPACED}]|[^\\s${LINE_BREAK}${UNSPACED}]+`, "gu");
// Two line breaks in a row, or one followed by an indent made of hard spaces.
const EMPTY_LINE = new RegExp(`${LINE_BREAK}\\s*${LINE_BREAK}|${LINE_BREAK}[\\u00a0\\u2002\\u2003]{2,}`);
const EMPTY_LINE_PREFORMATTED = /\n[^\S\n]*\n/;

export function splitWords(text: string, preformatted = false): PartWord[] {
  const words: PartWord[] = [];
  let last = 0;
  for (const match of text.matchAll(WORD)) {
    const from = match.index ?? 0;
    const gap = text.slice(last, from);
    last = from + match[0].length;
    words.push({
      text: match[0],
      from,
      to: last,
      opensParagraph:
        words.length > 0 && (EMPTY_LINE.test(gap) || (preformatted && EMPTY_LINE_PREFORMATTED.test(gap))),
    });
  }
  return words;
}

const CLOSERS = "\"'”’»›)\\]}*†‡_";
// . ! ? … with closing quotes, brackets or a note number after it.
const SENTENCE_END = new RegExp(`[.!?…。！？](?:[${CLOSERS}」』）]|\\[?\\d{1,3}\\]?)*$`, "u");
const DECIMAL = /\d[.,]\d+\D*$/;
const ONLY_CLOSERS = new RegExp(`^[${CLOSERS}」』）.!?…。！？]+$`, "u");
// Opens in the middle of a sentence: a small letter or a joining mark first.
const SENTENCE_CONTINUES = /^["'“‘«‹(\[—–-]*[\p{Ll},;:]/u;
const HAS_LETTER = /[\p{L}\p{N}]/u;
/** Short forms whose full stop doesn't end the sentence: "Mr. Bennet", "J. Austen", "Dr. Kaya". */
const SHORT_FORM =
  /^["'“‘«‹(\[—–-]*(?:mr|mrs|ms|messrs|mme|mlle|dr|st|prof|rev|hon|capt|col|gen|lieut|lt|sgt|maj|jr|sr|vol|vs|fig|cf|viz|sn|av|doç|bkz|\p{L}|\d+)\.$/iu;

/** The first words after a point, long enough to hold a letter ("— Geliyor", "« Oui"). */
function opening(words: readonly PartWord[], at: number) {
  let text = "";
  for (let i = at; i < words.length && i < at + 3; i += 1) {
    text += words[i]!.text;
    if (HAS_LETTER.test(text)) break;
  }
  return text;
}

function endsSentence(words: readonly PartWord[], at: number) {
  let text = words[at]?.text ?? "";
  // "Oui. »": the closing mark stands alone after the sentence.
  for (let i = at - 1; i >= 0 && ONLY_CLOSERS.test(text); i -= 1) text = words[i]!.text + text;
  return SENTENCE_END.test(text) && !DECIMAL.test(text);
}

/** Whether a new sentence begins with word `at`, somewhere after the first word. */
function opensSentence(words: readonly PartWord[], at: number) {
  const word = words[at];
  if (!word || !endsSentence(words, at - 1) || ONLY_CLOSERS.test(word.text)) return false;
  if (!word.opensParagraph && SHORT_FORM.test(words[at - 1]!.text)) return false;
  return !SENTENCE_CONTINUES.test(opening(words, at));
}

/** The first word from `at` on that begins a sentence, or null when none does. */
export function sentenceStartFrom(words: readonly PartWord[], at: number): number | null {
  if (at <= 0) return 0;
  for (let index = at; index < words.length; index += 1) if (opensSentence(words, index)) return index;
  return null;
}

/** A row of stars or dots between two scenes. */
function isDivider(block: PartBlock) {
  return !block.words.some((word) => HAS_LETTER.test(word.text));
}

type Stop = PartEnd & { words: number; paragraph: boolean; sentence: boolean };

/** A poem or section shorter than this share of a part is read together with the next one. */
const SHORT_RUN = 0.6;
/** How far from the wanted length a paragraph's end may be and still be preferred. */
const PARAGRAPH_REACH = 0.2;
/** Beyond this many parts ahead, what is left no longer changes the length of this one. */
const LOOK_AHEAD_PARTS = 6;
/** Text without full stops (some poems) ends at a verse once a part gets this many times too long. */
const TOO_LONG = 2.5;

/** Every place where the part could end, up to the end of the chapter, poem or section it is in. */
function findStops(blocks: readonly PartBlock[], start: number, startWord: number, target: number) {
  const stops: Stop[] = [];
  let count = 0;
  for (let index = start; index < blocks.length; index += 1) {
    const block = blocks[index]!;
    const words = block.words;
    for (let at = index === start ? startWord : 0; at < words.length; at += 1) {
      count += 1;
      const next = words[at + 1];
      if (!next || block.heading || !opensSentence(words, at + 1)) continue;
      stops.push({ block: index, word: at + 1, words: count, paragraph: next.opensParagraph, sentence: true });
    }

    const following = blocks[index + 1];
    if (!following) {
      stops.push({ block: index, words: count, paragraph: true, sentence: true });
      return { stops, words: count, whole: true };
    }
    // A heading belongs to the text under it, a divider to the text above it.
    if (block.heading || isDivider(following)) continue;
    const opensNew = following.heading || following.group !== block.group;
    const sentence =
      opensNew ||
      isDivider(block) ||
      (endsSentence(words, words.length - 1) && !SENTENCE_CONTINUES.test(opening(following.words, 0)));
    stops.push({ block: index, words: count, paragraph: true, sentence });
    if (opensNew && count >= target * SHORT_RUN) return { stops, words: count, whole: true };
    if (count >= target * LOOK_AHEAD_PARTS && stops.some((stop) => stop.sentence)) break;
  }
  return { stops, words: count, whole: false };
}

/** The stop whose length is closest to `wanted`; half as long is as far off as twice as long. */
function closest(stops: readonly Stop[], wanted: number) {
  let best: Stop | undefined;
  let bestOff = Infinity;
  for (const stop of stops) {
    const off = Math.abs(Math.log(stop.words / wanted));
    if (off < bestOff) {
      best = stop;
      bestOff = off;
    }
  }
  return best;
}

/**
 * Where the part that starts at `start` (after its first `startWord` words) ends.
 * What is left of the chapter is shared out evenly, so the last reader isn't left with a
 * line or two.
 */
export function findPartEnd(
  blocks: readonly PartBlock[],
  start: number,
  startWord: number,
  target: number,
): PartEnd {
  const { stops, words, whole } = findStops(blocks, start, startWord, target);
  const wanted = whole ? words / Math.max(1, Math.round(words / target)) : target;
  const sentences = stops.filter((stop) => stop.sentence);
  const paragraphs = sentences.filter(
    (stop) => stop.paragraph && Math.abs(stop.words - wanted) <= wanted * PARAGRAPH_REACH,
  );
  let end = closest(paragraphs, wanted) ?? closest(sentences, wanted);
  if (!end || end.words > wanted * TOO_LONG) end = closest(stops, wanted) ?? end;
  if (!end) return { block: Math.max(start, blocks.length - 1) };
  return end.word === undefined ? { block: end.block } : { block: end.block, word: end.word };
}
