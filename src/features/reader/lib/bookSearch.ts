/** Finding words in a book's text. Works on plain strings, so EPUB and PDF share it. */

/** Where a found word starts and ends in a paragraph's text. */
export type Spot = readonly [from: number, to: number];

// Built at runtime: the project targets ES2017, which has no \p{} in regex literals.
const LETTER = new RegExp("[\\p{L}\\p{N}]", "u");
const MARKS = new RegExp("\\p{M}", "gu");
const EDGES = new RegExp("^[^\\p{L}\\p{N}]+|[^\\p{L}\\p{N}]+$", "gu");
/** Scripts that put no spaces between words, so a word can start anywhere. */
const UNSPACED = new RegExp(
  "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}]",
  "u",
);

/** Letters a reader doesn't see or type: soft hyphens and zero-width marks. */
const UNSEEN = /[\u00ad\u200b-\u200d\u2060\ufeff]/;

function foldLetter(letter: string) {
  if (UNSEEN.test(letter)) return "";
  if (/\s/.test(letter)) return " ";
  if (/[‘’ʼ′]/.test(letter)) return "'";
  if (/[‐‑]/.test(letter)) return "-";
  return letter.normalize("NFD").replace(MARKS, "").toLowerCase().replace(/ı/g, "i");
}

/** The text without case and accents, and where each of its letters stands in the original. */
function fold(text: string) {
  let folded = "";
  const at: number[] = [];
  for (let index = 0; index < text.length; ) {
    const code = text.codePointAt(index)!;
    const letter = String.fromCodePoint(code);
    // Most of a book is plain ASCII, which needs none of the slow steps.
    const plain = code > 32 && code < 127 ? letter.toLowerCase() : foldLetter(letter);
    for (let part = 0; part < plain.length; part += 1) at.push(index);
    folded += plain;
    index += letter.length;
  }
  at.push(text.length);
  return { folded, at };
}

/** What was typed, ready to search for, or null while it is too short to mean anything. */
export function searchWords(typed: string): string | null {
  const words = typed.replace(/\s+/g, " ").replace(EDGES, "");
  return words.length >= 2 || UNSPACED.test(words) ? words : null;
}

/**
 * Every place in `text` where `words` start a word: "glance" also finds "glanced", and
 * "cafe" finds "café". The spot reaches to the end of the word it found.
 */
export function findSpots(text: string, words: string): Spot[] {
  const wanted = fold(words).folded.trim();
  if (!wanted) return [];
  const { folded, at } = fold(text);
  const pattern = new RegExp(
    wanted
      .split(/ +/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(" +"),
    "g",
  );
  const spaced = !UNSPACED.test(wanted);
  const spots: Spot[] = [];
  for (let match = pattern.exec(folded); match; match = pattern.exec(folded)) {
    if (spaced && match.index > 0 && LETTER.test(folded[match.index - 1]!)) {
      pattern.lastIndex = match.index + 1;
      continue;
    }
    let end = match.index + match[0].length;
    if (spaced) while (end < folded.length && LETTER.test(folded[end]!)) end += 1;
    spots.push([at[match.index]!, at[end]!]);
    pattern.lastIndex = Math.max(end, match.index + 1);
  }
  return spots;
}

const BEFORE = 48;
const AFTER = 90;

const tidy = (text: string) => text.replace(/\s+/g, " ");

/** A found word with some of the text around it, cut between words. */
export function snippetAt(text: string, [from, to]: Spot) {
  let start = 0;
  if (from > BEFORE) {
    const space = text.slice(from - BEFORE, from).search(/\s/);
    start = space < 0 ? from - BEFORE : from - BEFORE + space + 1;
  }
  let end = text.length;
  if (text.length - to > AFTER) {
    const cut = text.slice(to, to + AFTER);
    const space = cut.search(/\s\S*$/);
    end = to + (space > 0 ? space : AFTER);
  }
  return {
    before: (start > 0 ? "…" : "") + tidy(text.slice(start, from)).replace(/^ /, ""),
    match: tidy(text.slice(from, to)),
    after: tidy(text.slice(to, end)).replace(/ $/, "") + (end < text.length ? "…" : ""),
  };
}

/** The page on screen: where it starts and ends, and how much one page holds, all in one measure. */
export type PageSpan = { from: number; to: number; size: number };

const distance = (at: number, { from, to }: PageSpan) => (at < from ? from - at : at >= to ? at - to + 1 : 0);

/** How many pages `at` is from the page on screen: 0 on it, below 0 before it. */
export function pagesAway(at: number, page: PageSpan): number {
  const pages = Math.ceil(distance(at, page) / page.size);
  return at < page.from ? -pages : pages;
}

/**
 * Which of the places at `ats` (in reading order) to list when there are more than `limit`:
 * those around the page on screen. `near` has the closest of them, the closest first,
 * counted from the first one listed.
 */
export function placesAround(ats: readonly number[], page: PageSpan, limit: number, nearest = 5) {
  const near = ats
    .map((at, index) => ({ index, far: distance(at, page) }))
    .sort((a, b) => a.far - b.far || a.index - b.index)
    .slice(0, nearest)
    .map(({ index }) => index);
  const first = Math.max(0, Math.min((near[0] ?? 0) - Math.floor(limit / 2), ats.length - limit));
  return { first, near: near.map((index) => index - first) };
}
