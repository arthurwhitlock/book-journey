/**
 * A "part" of the book that one reader reads in their turn.
 * EPUB: `section` is the spine index, `start`/`end` are paragraph indexes in it (0-based).
 * PDF: `section` is always 0, `start`/`end` are page numbers (1-based).
 */
export type FocusPassage = {
  section: number;
  start: number;
  end: number;
};

export type PassageAnchor = { section: number; start: number };

export function samePassage(a: FocusPassage | null | undefined, b: FocusPassage | null | undefined) {
  if (!a || !b) return a === b;
  return a.section === b.section && a.start === b.start && a.end === b.end;
}

/**
 * Elements that hold the text of one paragraph. Every device must find the same
 * list for the same file, so this works on the plain markup (no styles, no layout).
 */
const TEXT_BLOCK_SELECTOR =
  "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, dt, dd, figcaption, td, div, section";

function hasText(element: Element) {
  return (element.textContent ?? "").trim().length > 0;
}

/**
 * Project Gutenberg's own header and licence, which its files put around the book.
 * Newer files mark them; older ones only have the "*** START OF ..." and
 * "*** END OF ..." lines, so the text outside those lines is left out too.
 */
export const BOILERPLATE_SELECTOR =
  "#pg-header, #pg-footer, #pg-machine-header, #pg-start-separator, #pg-end-separator, .pg-boilerplate";
const GUTENBERG_START = /^\*{3}\s*START OF (THE|THIS) PROJECT GUTENBERG/i;
const GUTENBERG_END = /^\*{3}\s*END OF (THE|THIS) PROJECT GUTENBERG/i;

function isOrHoldsBoilerplate(element: Element) {
  return Boolean(element.closest(BOILERPLATE_SELECTOR) || element.querySelector(BOILERPLATE_SELECTOR));
}

export function findTextBlocks(root: Element | null | undefined): Element[] {
  if (!root) return [];
  const candidates = Array.from(root.querySelectorAll(TEXT_BLOCK_SELECTOR)).filter(
    (element) => hasText(element) && !isOrHoldsBoilerplate(element),
  );
  const candidateSet = new Set(candidates);
  // Keep the innermost text holders only, so a <div> around paragraphs isn't counted twice.
  const blocks = candidates.filter((element) => {
    for (const child of Array.from(element.querySelectorAll(TEXT_BLOCK_SELECTOR))) {
      if (candidateSet.has(child)) return false;
    }
    return true;
  });
  const start = blocks.findIndex((element) => GUTENBERG_START.test(text(element)));
  const endAt = blocks.findIndex((element) => GUTENBERG_END.test(text(element)));
  if (start < 0 && endAt < 0) return blocks;
  return blocks.slice(start < 0 ? 0 : start + 1, endAt < 0 ? blocks.length : endAt);
}

/** A heading, or a line that belongs to one (a chapter's number and its title). */
function isHeading(element: Element) {
  return /^h[1-6]$/i.test(element.localName) || Boolean(element.closest("hgroup, header"));
}

/** The poem, chapter or other part of the file that a paragraph belongs to. */
function groupOf(element: Element) {
  return element.closest("article, section");
}

// Ends a sentence: . ! ? … with closing quotes, brackets or a note number after it.
const SENTENCE_END = /[.!?…]["'”’»)\]\d\s]*$/u;
// Opens in the middle of a sentence: a small letter or a joining mark first.
const SENTENCE_CONTINUES = /^["'“‘«(\[]*[\p{Ll},;:]/u;

function text(element: Element) {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** Most extra paragraphs a part grows by to finish its sentence. */
const MAX_EXTRA_BLOCKS = 12;

/**
 * Where a part should end so it doesn't stop in the middle of a sentence or on a heading.
 * Poems often break one sentence over several stanzas, and a song inside a chapter is
 * followed by the rest of the sentence that led up to it. The part grows paragraph by
 * paragraph until a sentence ends, never past the poem or chapter it is in.
 */
export function sentenceEnd(blocks: readonly Element[], start: number, end: number): number {
  let last = Math.min(Math.max(end, start), blocks.length - 1);
  if (last < 0) return end;
  const limit = Math.min(blocks.length - 1, last + MAX_EXTRA_BLOCKS);
  while (last < limit) {
    const current = blocks[last]!;
    const next = blocks[last + 1]!;
    if (groupOf(next) !== groupOf(current) && !isHeading(current)) break;
    if (isHeading(next) && !isHeading(current)) break;
    const finished = SENTENCE_END.test(text(current)) && !SENTENCE_CONTINUES.test(text(next));
    if (finished && !isHeading(current)) break;
    last += 1;
  }
  return last;
}

const CLUTTER_TYPES = /\b(imprint|colophon|copyright-page|halftitlepage)\b/;
const CLUTTER_FILES = /(^|\/)(imprint|colophon|uncopyright|copyright)\.x?html?$/i;

/**
 * Pages about the edition rather than the book: the imprint, the colophon, the copyright
 * page. Standard Ebooks and many other publishers mark them; readers skip them.
 */
export function isClutterSection(doc: Document | null | undefined, href?: string): boolean {
  if (href && CLUTTER_FILES.test(href.split("#")[0] ?? "")) return true;
  if (!doc) return false;
  const body = doc.body ?? doc.querySelector("body");
  if (!body) return false;
  const marked = [body, ...Array.from(body.children).slice(0, 2)];
  if (marked.some((element) => CLUTTER_TYPES.test(element.getAttribute("epub:type") ?? ""))) return true;
  // A page that holds nothing but Project Gutenberg's header or licence.
  return Boolean(body.querySelector(BOILERPLATE_SELECTOR)) && findTextBlocks(body).length === 0;
}

const LINE_BREAK = "\uE000";

/**
 * A paragraph's text with its own line breaks kept, so a stanza or a song still reads line
 * by line instead of running together. Other white space is folded as a browser would.
 */
export function blockText(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll("br").forEach((br) => br.replaceWith(copy.ownerDocument.createTextNode(LINE_BREAK)));
  return (copy.textContent ?? "")
    .replace(/\s+/g, " ")
    .split(LINE_BREAK)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}
