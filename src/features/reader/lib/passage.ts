import { isBareNumber } from "./chapters";
import { findPartEnd, LINE_BREAK, type PartBlock, type PartWord, sentenceStartFrom, splitWords } from "../../../../convex/lib/readingParts";

/**
 * A "part" of the book that one reader reads in their turn.
 * EPUB: `section` is the spine index, `start`/`end` are paragraph indexes in it (0-based).
 * PDF: `section` is always 0, `start`/`end` are page numbers (1-based).
 * A long paragraph can be shared by several readers. Then `startWord` counts the words of
 * the first paragraph that come before the part, and `endWord` is how many words of the
 * last paragraph it reaches; without them the part takes whole paragraphs.
 */
export type FocusPassage = {
  section: number;
  start: number;
  end: number;
  startWord?: number;
  endWord?: number;
};

export type PassageAnchor = {
  section: number;
  start: number;
  /** The first sentence that begins on the page, which can open inside a paragraph. */
  sentence?: { start: number; startWord?: number };
};

export function samePassage(a: FocusPassage | null | undefined, b: FocusPassage | null | undefined) {
  if (!a || !b) return a === b;
  return (
    a.section === b.section &&
    a.start === b.start &&
    a.end === b.end &&
    (a.startWord ?? 0) === (b.startWord ?? 0) &&
    (a.endWord ?? 0) === (b.endWord ?? 0)
  );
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

/**
 * On the paragraphs of a room's book (roomPages.ts): the file there has only the ones around
 * the part, so they carry the number they have in the whole book.
 */
export const ROOM_BLOCK_ATTR = "data-bj-room-block";

/** The numbered paragraphs of a room's page, in order. A page without any is one itself. */
export function roomBlocks(root: Element): Element[] {
  return root.hasAttribute(ROOM_BLOCK_ATTR) ? [root] : Array.from(root.querySelectorAll(`[${ROOM_BLOCK_ATTR}]`));
}

export function findTextBlocks(root: Element | null | undefined): Element[] {
  if (!root) return [];
  const numbered = roomBlocks(root);
  if (numbered.length > 0) return numbered;
  const candidates = Array.from(root.querySelectorAll(TEXT_BLOCK_SELECTOR)).filter(
    (element) => hasText(element) && !isOrHoldsBoilerplate(element),
  );
  // Some files put the chapter's text straight into the page, with only <br> between paragraphs.
  // A few words without a paragraph are a cover or a picture's name.
  if (candidates.length === 0) {
    return !isOrHoldsBoilerplate(root) && text(root).split(" ").length >= 20 ? [root] : [];
  }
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

/** A heading, or a paragraph that only holds a chapter's number, as some books make them. */
export function isChapterTitle(element: Element) {
  return isHeading(element) || isBareNumber(text(element).replace(/^(chapter|part|book)\s+/i, ""));
}

/** The poem, chapter or other part of the file that a paragraph belongs to. */
function groupOf(element: Element) {
  return element.closest("article, section");
}

function text(element: Element) {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

type ElementText = {
  flat: string;
  /** The text nodes and where each one starts in `flat`. */
  nodes: { node: Text; at: number }[];
  words: PartWord[];
};

const elementTexts = new WeakMap<Element, ElementText>();

/** A paragraph's own text and words, with a mark where the file breaks a line. */
function readElement(element: Element): ElementText {
  const known = elementTexts.get(element);
  if (known) return known;
  let flat = "";
  const nodes: ElementText["nodes"] = [];
  const walk = (parent: Node) => {
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      if (node.nodeType === 3 || node.nodeType === 4) {
        nodes.push({ node: node as Text, at: flat.length });
        flat += node.nodeValue ?? "";
      } else if (node.nodeType === 1) {
        if ((node as Element).localName.toLowerCase() === "br") flat += LINE_BREAK;
        else walk(node);
      }
    }
  };
  walk(element);
  const found = { flat, nodes, words: splitWords(flat, Boolean(element.closest("pre"))) };
  elementTexts.set(element, found);
  return found;
}

/** A paragraph as the server needs it to work out where parts end (convex/lib/roomBook.ts). */
export function partSource(element: Element) {
  const { flat, words } = readElement(element);
  return { text: flat, words, heading: isHeading(element), pre: Boolean(element.closest("pre")), group: groupOf(element) };
}

/** The chapter as `findPartEnd` reads it. */
function toPartBlocks(blocks: readonly Element[]): PartBlock[] {
  return blocks.map((element) => ({
    words: readElement(element).words,
    heading: isHeading(element),
    group: groupOf(element),
  }));
}

const chapterParts = new WeakMap<readonly Element[], PartBlock[]>();

/**
 * The part of about `words` words that starts at `passage`, which only has to say where it
 * starts; null when that is past the end of the chapter. The same start always gives the
 * same end, so every device agrees without asking the others.
 */
export function partFrom(blocks: readonly Element[], passage: FocusPassage, words: number): FocusPassage | null {
  let parts = chapterParts.get(blocks);
  if (!parts) {
    parts = toPartBlocks(blocks);
    chapterParts.set(blocks, parts);
  }
  let start = passage.start;
  let startWord = passage.startWord ?? 0;
  if (startWord > 0 && startWord >= (parts[start]?.words.length ?? 0)) {
    start += 1;
    startWord = 0;
  }
  if (start >= parts.length) return null;
  const end = findPartEnd(parts, start, startWord, words);
  return {
    section: passage.section,
    start,
    end: end.block,
    startWord: startWord || undefined,
    endWord: end.word,
  };
}

/** The words of paragraph `index` that are in the part, or null when all of them or none are. */
export function partialWords(passage: FocusPassage, index: number): { from: number; to?: number } | null {
  const from = index === passage.start ? (passage.startWord ?? 0) : 0;
  const to = index === passage.end ? passage.endWord : undefined;
  return from > 0 || to !== undefined ? { from, to } : null;
}

/** A paragraph's text, with a line break where the file has one. `rangeOfText` counts its letters. */
export function flatText(element: Element) {
  return readElement(element).flat.split(LINE_BREAK).join("\n");
}

/** Which paragraph a point on the page is in, and the letter of its `flatText`. Between two, the later one. */
export function pointInText(blocks: readonly Element[], node: Node, offset: number) {
  const block = blocks.findIndex((element) => element.contains(node));
  if (block < 0) {
    const next = blocks.findIndex((element) => node.compareDocumentPosition(element) & 4 /* following */);
    return { block: next < 0 ? blocks.length : next, letter: 0 };
  }
  const { nodes, flat } = readElement(blocks[block]!);
  const own = nodes.find((item) => item.node === node);
  if (own) return { block, letter: own.at + offset };
  const inside = node.childNodes[offset] ?? node;
  const next = nodes.find((item) => inside.contains(item.node) || inside.compareDocumentPosition(item.node) & 4);
  return { block, letter: next?.at ?? flat.length };
}

/** The first sentence that begins at or after a letter of paragraph `block`, there or in the next one. */
export function sentenceAfter(blocks: readonly Element[], block: number, letter: number) {
  const element = blocks[block];
  if (!element || letter <= 0) return { start: block };
  const { words } = readElement(element);
  const at = words.findIndex((word) => word.from >= letter);
  const startWord = at < 0 ? null : sentenceStartFrom(words, at);
  if (startWord === null && block + 1 < blocks.length) return { start: block + 1 };
  return startWord ? { start: block, startWord } : { start: block };
}

/** The place of letters `from` up to `to` of `flatText` in the page. */
export function rangeOfText(element: Element, from: number, to: number): Range | null {
  const { nodes } = readElement(element);
  const holding = (offset: number) => nodes.findLast(({ at }) => at <= offset);
  const startNode = holding(from);
  const endNode = holding(to - 1);
  if (to <= from || !startNode || !endNode) return null;
  const range = element.ownerDocument.createRange();
  range.setStart(startNode.node, from - startNode.at);
  range.setEnd(endNode.node, to - endNode.at);
  return range;
}

/**
 * The place of a letter in the page, or of the first one after it that shows: a heading can
 * begin with line breaks, and those have no place on the page.
 */
export function rangeOfLetter(element: Element, letter: number): Range | null {
  const word = readElement(element).words.find(({ to }) => to > letter);
  const from = Math.max(letter, word?.from ?? letter);
  return rangeOfText(element, from, from + 1);
}

/** The place of words `from` up to `to` (all that follow when left out) in the page. */
export function rangeOfWords(element: Element, from: number, to?: number): Range | null {
  const { words } = readElement(element);
  const first = words[from];
  const last = words[(to ?? words.length) - 1];
  return first && last ? rangeOfText(element, first.from, last.to) : null;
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

/**
 * A paragraph's text with its own line breaks kept, so a stanza or a song still reads line
 * by line instead of running together. Other white space is folded as a browser would.
 * With `from` and `to`, only those words of it.
 */
export function blockText(element: Element, from = 0, to?: number): string {
  const { flat, words } = readElement(element);
  const start = from > 0 ? (words[from]?.from ?? flat.length) : 0;
  const end = to === undefined ? flat.length : (words[to - 1]?.to ?? flat.length);
  return flat
    .slice(start, end)
    .replace(/\s+/g, " ")
    .split(LINE_BREAK)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}
