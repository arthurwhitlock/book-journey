"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Book, Contents, Rendition } from "epubjs";

import { BOOK_LAYOUT_CSS, fitChapter, PAGE_END_ATTR, PAGE_MARKS, PAGE_START_ATTR, stylesheetReader, TEXT_SCALE_VAR } from "../lib/bookLayout";
import { findSpots, pagesAway, placesAround, snippetAt, type Spot } from "../lib/bookSearch";
import { chapterFile, chapterName, chapterOnPage, chaptersOfBlocks } from "../lib/chapters";
import { EpubPlace, type RelocatedLocation } from "../lib/epubPlace";
import { letterAt, measureBook, type MeasuredBook, pagesOf, placeOfLetter } from "../lib/measureBook";
import { type BookPages, pageAt, type PageStart, paragraphsOnPages, printedPageScale, startOfPage } from "../lib/pageNumbers";
import {
  blockText,
  findTextBlocks,
  flatText,
  isChapterTitle,
  type FocusPassage,
  isClutterSection,
  partFrom,
  partialWords,
  pointInText,
  rangeOfText,
  rangeOfWords,
  samePassage,
  sentenceAfter,
} from "../lib/passage";
import {
  type HighlightInk,
  type HighlightStrength,
  highlightFill,
  loadPosition,
  READER_THEME_COLORS,
  type PageLayout,
  type ReaderTheme,
  savePosition,
  SPREAD_MIN_WIDTH,
} from "../lib/readerStorage";
import { DEFAULT_PART_WORDS } from "../../../../convex/lib/readingParts";
import { playReaderSound } from "../lib/readerSounds";
import { listenForWords, placeIn, sameRange, screenRect, sentenceAround, wordFrom } from "../lib/wordSelection";
import { type FoundPlace, type FoundPlaces, MAX_FOUND_PLACES, type ReaderViewProps } from "./types";

type TocItem = { label: string; href: string; subitems?: TocItem[] };

const BLOCK_ATTR = "data-bj-block";
const DIM_ATTR = "data-bj-dim";
const FOCUS_ATTR = "data-bj-focus";
/** A paragraph that is only partly in the part. */
const SHARED_ATTR = "data-bj-shared";
const STYLE_ID = "bj-focus-style";
/** On a chapter's <html> while the host picks where reading starts. */
const PICKING_CLASS = "bj-picking";
/** Chapters that already listen for a pick and for the word menu. */
const listening = new WeakSet<Document>();
/** How often Safari's selection is looked at; it sends no events from the book's frame. */
const SELECTION_POLL_MS = 300;

const OPEN_TIMEOUT_MS = 30000;
/** How often a new size waits for the first page to be there, 150 ms each time. */
const FIRST_PAGE_WAITS = 40;
/** How many empty pages in a row a turn skips over. */
const MAX_BLANK_SKIPS = 3;

/** epub.js shows two pages only when the frame is at least this wide. */
function spreadSetting(layout: PageLayout): "none" | "auto" {
  return layout === "spread" ? "auto" : "none";
}

// Resolves to the promise's value, or to "timeout" when it takes longer than `ms`.
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | "timeout"> {
  let timer: number | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    timer = window.setTimeout(() => resolve("timeout"), ms);
  });
  return Promise.race([promise, timedOut]).finally(() => window.clearTimeout(timer));
}

type ChapterSource = { output: string; properties?: string[] };
type SpineSection = { linear: boolean; href?: string; load: (request: unknown) => Promise<unknown> };

/**
 * Takes the imprint, the colophon and the like out of the page-by-page flow, so turning
 * pages goes from the title page straight into the book. They stay in the file; only
 * epub.js's "next page" and the parts pass over them.
 */
async function hideClutter(book: Book) {
  const items = (book.spine as unknown as { spineItems?: SpineSection[] }).spineItems ?? [];
  const checks = items.map(async (section, index) => {
    if (!section.linear) return;
    if (isClutterSection(null, section.href)) {
      section.linear = false;
      return;
    }
    // Such pages sit at the front or the back; don't read every chapter to find them.
    if (index > 6 && index < items.length - 6) return;
    try {
      const doc = (await section.load(book.load.bind(book))) as Element | Document | null;
      const owner = doc && "ownerDocument" in doc && doc.ownerDocument ? doc.ownerDocument : (doc as Document | null);
      if (isClutterSection(owner)) section.linear = false;
    } catch {
      // A chapter that doesn't load stays where it is.
    }
  });
  await withTimeout(Promise.all(checks), 5000);
}

/**
 * True when the page on screen shows a picture. epub.js describes a page by its words, so on a
 * page that holds only a picture its two ends point at the words around it instead.
 */
function pageHasPicture(contents: Contents, { start, end }: RelocatedLocation): boolean {
  const { document: doc, window: win } = contents;
  const pictures = Array.from(doc.querySelectorAll("img, svg, image, video"));
  if (pictures.length === 0) return false;
  const { direction, writingMode } = win.getComputedStyle(doc.body ?? doc.documentElement);
  // Pages that run another way are counted from another side; keep every one of them.
  if (!start.displayed || direction === "rtl" || writingMode.startsWith("vertical")) return true;
  const { page, total } = start.displayed;
  const lastPage = end?.index === start.index ? (end?.displayed?.page ?? page) : total;
  // The frame is as wide as all the chapter's pages side by side.
  const pageWidth = win.innerWidth / total;
  return pictures.some((picture) => {
    const box = picture.getBoundingClientRect();
    const onPage = box.right > (page - 1) * pageWidth + 1 && box.left < lastPage * pageWidth - 1;
    return onPage && box.width > 1 && box.height > 1;
  });
}

/** True when the page on screen holds no words and no picture, such as the blank page after a chapter. */
function pageIsBlank(rendition: Rendition, location: RelocatedLocation): boolean {
  try {
    if (!location.end?.cfi) return false;
    const list = rendition.getContents() as unknown as Contents[];
    const contents = (Array.isArray(list) ? list : [list]).find(
      (item) => item?.sectionIndex === location.start.index,
    );
    const doc = contents?.document;
    if (!contents || !doc) return false;
    const from = rendition.getRange(location.start.cfi);
    const to = rendition.getRange(location.end.cfi);
    if (!from || !to) return false;
    const range = doc.createRange();
    range.setStart(from.startContainer, from.startOffset);
    range.setEnd(to.endContainer, to.endOffset);
    // A printed page number alone is nothing to read.
    const words = range.cloneContents();
    words.querySelectorAll(PAGE_MARKS).forEach((mark) => mark.remove());
    const onlyMark = range.commonAncestorContainer.parentElement?.closest(PAGE_MARKS);
    if (!onlyMark && (words.textContent ?? "").trim().length > 0) return false;
    return !pageHasPicture(contents, location);
  } catch {
    return false;
  }
}

/** Name of the CSS highlight that marks words already read aloud. */
const READ_ALOUD_HIGHLIGHT = "bj-read-aloud";

/** The words of a shared paragraph that are in the part, and those that aren't. */
const PART_HIGHLIGHT = "bj-part";
const PART_OUTSIDE_HIGHLIGHT = "bj-part-outside";

/** The word the reader searched for, at the place they went to. */
const FOUND_HIGHLIGHT = "bj-found";

/** With less text than this a book is made of pictures, and letters don't say where you are in it. */
const MIN_LETTERS = 1000;

/** About what a page holds, for a file too short to tell. */
const USUAL_PAGE_LETTERS = 1500;

type HighlightWindow = Window & {
  CSS?: { highlights?: Map<string, unknown> };
  Highlight?: new (...ranges: Range[]) => unknown;
};

/** The words on the page on screen, each with its range in the chapter's document, in reading order. */
function wordsOnPage(rendition: Rendition, location: RelocatedLocation): { ranges: Range[]; words: string[]; win: HighlightWindow } | null {
  try {
    if (!location?.start?.cfi || !location.end?.cfi) return null;
    const list = rendition.getContents() as unknown as Contents[];
    const contents = (Array.isArray(list) ? list : [list]).find((item) => item?.sectionIndex === location.start.index);
    const doc = contents?.document;
    if (!doc || !contents) return null;
    const from = rendition.getRange(location.start.cfi);
    const to = rendition.getRange(location.end.cfi);
    if (!from || !to) return null;
    const page = doc.createRange();
    page.setStart(from.startContainer, from.startOffset);
    page.setEnd(to.endContainer, to.endOffset);
    const root = page.commonAncestorContainer;
    const walker = doc.createTreeWalker(root.nodeType === 3 ? root.parentNode ?? root : root, NodeFilter.SHOW_TEXT);
    const ranges: Range[] = [];
    const words: string[] = [];
    const pattern = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!page.intersectsNode(node)) continue;
      const parent = node.parentElement;
      if (parent && parent.closest("script, style, rt")) continue;
      const text = node.textContent ?? "";
      for (const match of text.matchAll(pattern)) {
        const start = match.index ?? 0;
        if (!page.isPointInRange(node, start)) continue;
        const range = doc.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + match[0].length);
        ranges.push(range);
        words.push(match[0]);
        if (words.length >= 2000) break;
      }
    }
    return { ranges, words, win: contents.window as HighlightWindow };
  } catch {
    return null;
  }
}

function flattenToc(items: TocItem[], depth = 0): (TocItem & { depth: number })[] {
  return items.flatMap((item) => [{ ...item, depth }, ...flattenToc(item.subitems ?? [], depth + 1)]);
}

const PAGE_STYLE_KEY = "bj-theme";

/** Each printed page opens a new screen. The number itself stands at the foot of the page. */
const PRINTED_PAGES_CSS = `
[${PAGE_START_ATTR}] {
  display: block !important; position: static !important; break-before: column !important;
  height: 0 !important; margin: 0 !important; padding: 0 !important; border: 0 !important;
  font-size: 0 !important; line-height: 0 !important; text-indent: 0 !important; overflow: hidden !important;
}
[${PAGE_START_ATTR}="before"] { display: inline !important; break-before: auto !important; }
[${PAGE_END_ATTR}] { break-after: column !important; }
body { line-height: 1.5 !important; }
`;

/** What the text size is a factor of, in px. */
const BASE_LETTER = 16 * 1.12;

const BOOK_FONT = "Georgia, 'Iowan Old Style', 'Times New Roman', serif";

let bookLetterWidth: number | undefined;
/** How wide the letters of the book's font run on this device, as a part of their size. */
function letterWidth() {
  if (bookLetterWidth) return bookLetterWidth;
  const SAMPLE = "It is a truth universally acknowledged, that a single man in possession of a good fortune";
  const pen = document.createElement("canvas").getContext("2d");
  if (!pen) return undefined;
  pen.font = `100px ${BOOK_FONT}`;
  bookLetterWidth = pen.measureText(SAMPLE).width / SAMPLE.length / 100 || undefined;
  return bookLetterWidth;
}

/**
 * The page colours and text size as one stylesheet. Each chapter gets a single style element that is
 * replaced on every change. epub.js themes add one sheet per theme and never remove the
 * old one, so switching back and forth left an earlier theme in charge.
 */
function pageCss(theme: ReaderTheme, scale: number, printed: boolean) {
  const colors = READER_THEME_COLORS[theme];
  const selection = theme === "contrast" ? "#ffff00" : "#b4c6ff";
  return `
:root { ${TEXT_SCALE_VAR}: ${scale}; }
${BOOK_LAYOUT_CSS}
html, body { background: ${colors.background} !important; color: ${colors.foreground} !important; }
#pg-header, #pg-footer, #pg-machine-header, #pg-start-separator, #pg-end-separator, .pg-boilerplate { display: none !important; }
body {
  font-size: ${Math.round(scale * 112)}% !important;
  line-height: 1.65 !important;
  font-family: ${BOOK_FONT};
  padding: 0 0.5em !important;
}
p, li, blockquote, span, div, h1, h2, h3, h4, h5, h6, td, th, dt, dd, figcaption, small, em, strong, b, i {
  color: ${colors.foreground} !important;
  background-color: transparent !important;
}
/* Lines fill each page to the end. Keeping two together left an empty line there, which the
   highlight of a part that goes on to the next page colored in. */
p, li, blockquote, div { orphans: 1 !important; widows: 1 !important; }
a, a * { color: ${colors.link} !important; }
::selection { background: ${selection}; color: #000; }
${printed ? PRINTED_PAGES_CSS : ""}`;
}

function applyPageCss(contents: Contents, theme: ReaderTheme, scale: number, printed: boolean) {
  contents.addStylesheetCss(pageCss(theme, scale, printed), PAGE_STYLE_KEY);
}

/**
 * The same stylesheet inside a chapter's own source. epub.js works out where a spot is
 * before it lets us style the chapter, so a style added later moved every page.
 */
function withPageCss(chapter: string, theme: ReaderTheme, scale: number, printed: boolean) {
  const style = `<style id="epubjs-inserted-css-${PAGE_STYLE_KEY}">${pageCss(theme, scale, printed)}</style>`;
  return chapter.replace(/<\/(?:\w+:)?head>/i, (end) => style + end);
}

/**
 * Text outside the current part is drawn as a soft haze with text-shadow and a
 * transparent color. Unlike `filter: blur()`, that adds no GPU layer per paragraph.
 */
function focusCss(
  theme: ReaderTheme,
  reducedMotion: boolean,
  highlight: HighlightInk,
  strength: HighlightStrength,
  extraMarks: boolean,
) {
  const haze =
    theme === "contrast"
      ? "rgba(255,255,255,0.6)"
      : theme === "night"
        ? "rgba(236,233,226,0.5)"
        : "rgba(29,27,22,0.42)";
  const mark = highlightFill(highlight, strength, theme);
  const { background: paper, foreground: ink } = READER_THEME_COLORS[theme];
  // What color says, said again without it: a line beside the part, and the page's own ink.
  const marks = extraMarks
    ? `
[${FOCUS_ATTR}] { box-shadow: 0 0 0 0.3em ${mark}, -0.25em 0 0 0.3em ${ink} !important; }
[${SHARED_ATTR}] { box-shadow: -0.3em 0 0 0 ${paper}, -0.55em 0 0 0 ${ink} !important; }
a[href], a[href] * { text-decoration: underline !important; }
::highlight(${READ_ALOUD_HIGHLIGHT}) { background-color: transparent; text-decoration: underline 0.16em ${ink}; }
::highlight(${FOUND_HIGHLIGHT}) { background-color: ${ink}; color: ${paper}; text-shadow: none; }
`
    : "";
  const transition = reducedMotion
    ? "none"
    : "color 220ms ease, text-shadow 220ms ease, background-color 220ms ease";
  return `
[${BLOCK_ATTR}] { transition: ${transition}; }
[${DIM_ATTR}], [${DIM_ATTR}] * {
  color: transparent !important;
  text-shadow: 0 0 0.55em ${haze} !important;
  -webkit-user-select: none !important;
  user-select: none !important;
}
[${DIM_ATTR}] img, [${DIM_ATTR}] svg, [${DIM_ATTR}] image { opacity: 0.2 !important; }
html.${PICKING_CLASS} [${BLOCK_ATTR}] { cursor: pointer !important; border-radius: 0.2em; }
html.${PICKING_CLASS} [${DIM_ATTR}], html.${PICKING_CLASS} [${DIM_ATTR}] * {
  color: inherit !important;
  text-shadow: none !important;
}
html.${PICKING_CLASS} [${BLOCK_ATTR}]:hover {
  background-color: rgba(255, 210, 74, 0.3) !important;
  box-shadow: 0 0 0 0.3em rgba(255, 210, 74, 0.3), 0 0 0 calc(0.3em + 2px) #e0a800 !important;
}
[${FOCUS_ATTR}] {
  background-color: ${mark} !important;
  box-shadow: 0 0 0 0.3em ${mark} !important;
  border-radius: 0.15em;
}
::highlight(${PART_HIGHLIGHT}) { background-color: ${mark}; }
::highlight(${PART_OUTSIDE_HIGHLIGHT}) { color: transparent; text-shadow: 0 0 0.55em ${haze}; }
::highlight(${READ_ALOUD_HIGHLIGHT}) { background-color: rgba(52, 211, 153, 0.38); }
::highlight(${FOUND_HIGHLIGHT}) { background-color: #ff9a3d; color: #1d1b16; text-shadow: none; }
${marks}`;
}

function rootOf(doc: Document | null | undefined) {
  if (!doc) return null;
  return doc.body ?? doc.querySelector("body") ?? doc.documentElement;
}

const blockCache = new WeakMap<Document, Element[]>();

/** Paragraphs of a rendered chapter, numbered once per document. */
function blocksOf(doc: Document): Element[] {
  const cached = blockCache.get(doc);
  if (cached) return cached;
  const blocks = findTextBlocks(rootOf(doc));
  blocks.forEach((element, index) => element.setAttribute(BLOCK_ATTR, String(index)));
  blockCache.set(doc, blocks);
  return blocks;
}

/**
 * Where a paragraph's text starts, or a later word of it. epub.js looks for the paragraph
 * itself in a wrong way and logs an error.
 */
function startOf(contents: Contents, block: Element, word = 0) {
  const from = word > 0 ? rangeOfWords(block, word) : null;
  if (from) {
    from.collapse(true);
    return contents.cfiFromRange(from);
  }
  const text = contents.document.createTreeWalker(block, NodeFilter.SHOW_TEXT).nextNode();
  if (!text) return contents.cfiFromNode(block);
  const range = contents.document.createRange();
  range.setStart(text, 0);
  range.collapse(true);
  return contents.cfiFromRange(range);
}

/** The room inside the frame that holds the book, without its padding. */
function innerSize(host: HTMLElement) {
  const style = window.getComputedStyle(host);
  return {
    width: Math.floor(host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)),
    height: Math.floor(host.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)),
  };
}

export function EpubView({
  data,
  bookKey,
  theme,
  scale,
  presenting,
  reducedMotion,
  onStatus,
  onError,
  controlRef,
  focus,
  partWords = DEFAULT_PART_WORDS,
  blurOutside = false,
  highlight = "yellow",
  highlightStrength = "medium",
  extraMarks = false,
  layout = "single",
  pageAnimation = true,
  jumpToken,
  onFocusNormalized,
  onWordSelected,
  onChapters,
  copyPages = null,
  printedPages = false,
  onPages,
  onFocusText,
  picking = false,
  onPick,
  onPickCancel,
  onPageInteract,
  roomPages,
  onEdge,
}: ReaderViewProps) {
  // A room's book: the file has only the pages around the part, and where the part ends was
  // worked out by the server, which has the rest of the chapter.
  const inRoom = Boolean(roomPages);
  const hostRef = useRef<HTMLDivElement>(null);
  const renditionRef = useRef<Rendition | null>(null);
  /** True once epub.js has said which page is on screen, so it can come back to it. */
  const shownRef = useRef(false);
  const bookRef = useRef<Book | null>(null);
  const [isReady, setIsReady] = useState(false);
  const onStatusRef = useRef(onStatus);
  const onErrorRef = useRef(onError);
  const onFocusNormalizedRef = useRef(onFocusNormalized);
  const onWordSelectedRef = useRef(onWordSelected);
  const onChaptersRef = useRef(onChapters);
  const onPagesRef = useRef(onPages);
  // The book's text in letters, and the pages it is counted in. Both are empty until it is read.
  const measuredRef = useRef<MeasuredBook | null>(null);
  const pagesRef = useRef<BookPages | null>(null);
  const copyPagesRef = useRef(copyPages);
  /** The page asked for last, while the spot it starts at is still on the screen. */
  const wantedPageRef = useRef<PageStart | null>(null);
  /** The printed numbers at the foot of the page, left and right. */
  const [folio, setFolio] = useState<{ left: string; right: string | null } | null>(null);
  /** The chapter picked last, while its heading is still on the page. */
  const wantedChapterRef = useRef<string | null>(null);
  const onFocusTextRef = useRef(onFocusText);
  const onPageInteractRef = useRef(onPageInteract);
  const onEdgeRef = useRef(onEdge);
  useEffect(() => {
    onPageInteractRef.current = onPageInteract;
    onEdgeRef.current = onEdge;
  }, [onPageInteract, onEdge]);
  // The words last handed up, so one selection doesn't open its menu twice.
  const reportedRef = useRef<Range | null>(null);
  const pickRef = useRef({ picking, onPick, onPickCancel });
  useEffect(() => {
    pickRef.current = { picking, onPick, onPickCancel };
  }, [picking, onPick, onPickCancel]);
  const themeRef = useRef(theme);
  const scaleRef = useRef(scale);
  const printedRef = useRef(printedPages);
  /** True while screens start where printed pages do: asked for, and the file knows them. */
  const printing = () => printedRef.current && pagesRef.current?.source === "printed";
  const shapesRef = useRef<{ pages: BookPages; shapes: number[][] } | null>(null);
  /** The paragraphs on each printed page, worked out once for a book. */
  const shapesOf = (pages: BookPages) => {
    if (shapesRef.current?.pages !== pages) {
      const paragraphs = (measuredRef.current?.begins ?? []).flatMap((starts) => starts.slice(0, -1));
      shapesRef.current = { pages, shapes: paragraphsOnPages(pages, paragraphs) };
    }
    return shapesRef.current.shapes;
  };
  /** The reader's text size, or in printed pages that size times the one at which a page fits. */
  const textScale = () => {
    const pages = pagesRef.current;
    if (!pages || !printing()) return scaleRef.current;
    const { width, height } = sizeRef.current;
    // epub.js leaves a twelfth of the width empty, at the sides or between two pages.
    const pageWidth = (layoutRef.current === "spread" && width >= SPREAD_MIN_WIDTH ? width / 2 : width) - width / 12;
    return scaleRef.current * printedPageScale(pageWidth, height, shapesOf(pages), letterWidth()) * (16 / BASE_LETTER);
  };
  const layoutRef = useRef(layout);
  const motionRef = useRef({ pageAnimation, reducedMotion });
  const turningRef = useRef(false);
  // The last page turn, so an empty page it lands on can be passed over.
  const lastTurnRef = useRef<{ direction: -1 | 1; at: number; skips: number } | null>(null);
  const languageRef = useRef<string | undefined>(undefined);
  const blockListsRef = useRef(new Map<number, Element[]>());
  // Keeps the reader's place while the page is laid out again.
  const placeRef = useRef<EpubPlace | null>(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  // Read aloud: the words on the page on screen and where they are.
  const pageWordsRef = useRef<{ ranges: Range[]; win: HighlightWindow } | null>(null);

  // The part after moving it past chapter ends; this is what the page shows.
  const [resolvedFocus, setResolvedFocus] = useState<FocusPassage | null>(null);
  // Which requested part resolvedFocus was worked out from. Resolving is async, so for a
  // moment after the part moves resolvedFocus still holds the old one.
  const [resolvedFromKey, setResolvedFromKey] = useState<string | null>(null);
  const focusStateRef = useRef({ focus: null as FocusPassage | null, blur: false, css: "" });
  // A jump into a file that still has to be drawn, and how to find the spot in it.
  const pendingJumpRef = useRef<{ section: number; spot: (contents: Contents) => string | null } | null>(null);
  // Word search: the place gone to, and where the reader was before the first one.
  const foundRef = useRef<{ place: FoundPlace; words: string } | null>(null);
  const beforeSearchRef = useRef<string | null>(null);
  const tocRef = useRef<TocItem[]>([]);
  const lastJumpTokenRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    onStatusRef.current = onStatus;
    onErrorRef.current = onError;
    onFocusNormalizedRef.current = onFocusNormalized;
    onWordSelectedRef.current = onWordSelected;
    onChaptersRef.current = onChapters;
    onPagesRef.current = onPages;
    onFocusTextRef.current = onFocusText;
  }, [onStatus, onError, onFocusNormalized, onWordSelected, onChapters, onPages, onFocusText]);

  /** Hands up the word in a range, with its sentence and where it is on screen. */
  function reportWord(range: Range) {
    if (sameRange(reportedRef.current, range)) return;
    const word = wordFrom(range.toString());
    if (!word) return;
    reportedRef.current = range.cloneRange();
    const node = range.startContainer;
    const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
    const block = element?.closest(`[${BLOCK_ATTR}]`) ?? element;
    const place = block ? placeIn(block, range, word) : { before: "", after: "" };
    onWordSelectedRef.current?.({
      word,
      context: sentenceAround(word, place),
      place,
      language: languageRef.current,
      rect: screenRect(range),
    });
  }

  function dismissWord() {
    reportedRef.current = null;
    onWordSelectedRef.current?.(null);
  }

  function reportSelection(doc: Document | null | undefined) {
    if (pickRef.current.picking) return;
    const selection = doc?.getSelection();
    if (selection && selection.rangeCount > 0 && !selection.isCollapsed) reportWord(selection.getRangeAt(0));
  }

  function applyFocus(contents: Contents) {
    const doc = contents.document;
    if (!doc) return;
    const { focus: active, blur: blurred, css } = focusStateRef.current;

    let style = doc.getElementById(STYLE_ID);
    if (!style) {
      style = doc.createElement("style");
      style.id = STYLE_ID;
      (doc.head ?? doc.documentElement).appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;

    doc.documentElement.classList.toggle(PICKING_CLASS, pickRef.current.picking);
    if (!listening.has(doc)) {
      listening.add(doc);
      // Capture first, so a pick isn't also a word lookup or a link.
      doc.addEventListener(
        "click",
        (event) => {
          if (!pickRef.current.picking) return;
          const target = event.target as Element | null;
          const block = target?.closest?.(`[${BLOCK_ATTR}]`);
          event.preventDefault();
          event.stopPropagation();
          if (!block) return;
          const start = Number(block.getAttribute(BLOCK_ATTR));
          if (Number.isFinite(start)) pickRef.current.onPick?.({ section: contents.sectionIndex, start });
        },
        true,
      );
      doc.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        if (pickRef.current.picking) pickRef.current.onPickCancel?.();
        else dismissWord();
      });
      listenForWords(doc, {
        onPress: () => {
          // A press anywhere in the book closes the last word's menu.
          dismissWord();
          // Clicks inside the book frame don't reach the parent page, so popovers outside
          // the frame (such as the page settings) need to hear about them here.
          return onPageInteractRef.current?.();
        },
        accepts: (target) =>
          Boolean(onWordSelectedRef.current) && !pickRef.current.picking && !target.closest(`[${DIM_ATTR}]`),
        onWord: reportWord,
      });
    }

    const section = contents.sectionIndex;
    const win = contents.window as HighlightWindow;
    // Browsers without CSS highlights mark a shared paragraph whole.
    const highlights = win.Highlight ? win.CSS?.highlights : undefined;
    const inside: Range[] = [];
    const outside: Range[] = [];
    const found = foundRef.current?.place;
    blocksOf(doc).forEach((element, index) => {
      const inFocus =
        Boolean(active) && active!.section === section && index >= active!.start && index <= active!.end;
      // Somebody who looked for a word wants to read around it.
      const blur = blurred && !(found?.section === section && found.block === index);
      // A blurred chapter title only looks like a smudge, and it gives nothing away.
      const dim = Boolean(active) && blur && !inFocus && !isChapterTitle(element);
      const shared = inFocus && highlights ? partialWords(active!, index) : null;
      if (shared) {
        const { from, to } = shared;
        const range = rangeOfWords(element, from, to);
        if (range) inside.push(range);
        if (blur) {
          const before = from > 0 ? rangeOfWords(element, 0, from) : null;
          const after = to !== undefined ? rangeOfWords(element, to) : null;
          if (before) outside.push(before);
          if (after) outside.push(after);
        }
      }
      if (inFocus && !shared) element.setAttribute(FOCUS_ATTR, "");
      else element.removeAttribute(FOCUS_ATTR);
      element.toggleAttribute(SHARED_ATTR, Boolean(shared));
      if (dim) element.setAttribute(DIM_ATTR, "");
      else element.removeAttribute(DIM_ATTR);
    });
    if (!highlights || !win.Highlight) return;
    for (const [name, ranges] of [
      [PART_HIGHLIGHT, inside],
      [PART_OUTSIDE_HIGHLIGHT, pickRef.current.picking ? [] : outside],
    ] as const) {
      if (ranges.length > 0) highlights.set(name, new win.Highlight(...ranges));
      else highlights.delete(name);
    }
    // Set again each time: the highlight that was added last is drawn on top.
    highlights.delete(FOUND_HIGHLIGHT);
    const word = found?.section === section ? foundRange(contents) : null;
    if (word) highlights.set(FOUND_HIGHLIGHT, new win.Highlight(word));
  }

  /** The found word in a drawn file, looked up again: the file on disk has other nodes. */
  function foundRange(contents: Contents): Range | null {
    const found = foundRef.current;
    const block = found ? blocksOf(contents.document)[found.place.block] : undefined;
    if (!found || !block) return null;
    const spot = findSpots(flatText(block), found.words)[found.place.nth];
    return spot ? rangeOfText(block, spot[0], spot[1]) : null;
  }

  /** Turns to a spot in one of the book's files, which is drawn first when it isn't on screen. */
  function jumpTo(section: number, spot: (contents: Contents) => string | null) {
    const list = renditionRef.current?.getContents() as unknown as Contents[] | undefined;
    const shown = (Array.isArray(list) ? list : [list]).find((contents) => contents?.sectionIndex === section);
    const cfi = shown ? spot(shown) : null;
    pendingJumpRef.current = null;
    if (cfi) {
      void placeRef.current?.goTo(cfi);
      return;
    }
    const href = bookRef.current?.spine.get(section)?.href;
    if (!href) return;
    pendingJumpRef.current = { section, spot };
    void placeRef.current?.goTo(href);
  }

  /** Turns to a letter of the book, counted from its start. */
  function jumpToLetter(at: number) {
    const place = measuredRef.current ? placeOfLetter(measuredRef.current, at) : null;
    if (!place) return;
    jumpTo(place.section, (contents) => {
      const block = blocksOf(contents.document)[place.block];
      const spot = block ? rangeOfText(block, place.letter, place.letter + 1) : null;
      if (!block || !spot) return block ? startOf(contents, block) : null;
      spot.collapse(true);
      return contents.cfiFromRange(spot);
    });
  }

  function clearFound() {
    foundRef.current = null;
    beforeSearchRef.current = null;
    applyFocusEverywhere();
  }

  function applyFocusEverywhere() {
    const rendition = renditionRef.current;
    if (!rendition) return;
    const list = rendition.getContents() as unknown as Contents[];
    (Array.isArray(list) ? list : [list]).forEach((contents) => {
      if (contents) applyFocus(contents);
    });
  }

  /**
   * Turn a page (or two in two-page mode). With the animation on, the page slides
   * out, epub.js moves on, and the new page slides in from the other side.
   */
  function turn(direction: -1 | 1) {
    const rendition = renditionRef.current;
    const host = hostRef.current;
    if (!rendition) return;
    const location = rendition.location as unknown as RelocatedLocation | undefined;
    if ((direction === 1 && location?.atEnd) || (direction === -1 && location?.atStart)) {
      onEdgeRef.current?.();
      return;
    }
    playReaderSound("turn");
    wantedPageRef.current = null;
    const move = () => {
      placeRef.current?.turned();
      lastTurnRef.current = { direction, at: Date.now(), skips: 0 };
      return direction === 1 ? rendition.next() : rendition.prev();
    };
    const { pageAnimation: animate, reducedMotion: reduce } = motionRef.current;
    if (!animate || reduce || !host || typeof host.animate !== "function" || turningRef.current) {
      void move();
      return;
    }
    turningRef.current = true;
    const easing = "cubic-bezier(0.22, 1, 0.36, 1)";
    const out = host.animate(
      [
        { opacity: 1, transform: "translateX(0)" },
        { opacity: 0, transform: `translateX(${direction * -40}px)` },
      ],
      { duration: 130, easing: "ease-in", fill: "forwards" },
    );
    void out.finished
      .catch(() => {})
      .then(() => Promise.resolve(move()).catch(() => {}))
      .then(() => {
        out.cancel();
        if (!hostRef.current) return;
        return hostRef.current.animate(
          [
            { opacity: 0, transform: `translateX(${direction * 40}px)` },
            { opacity: 1, transform: "translateX(0)" },
          ],
          { duration: 220, easing },
        ).finished;
      })
      .catch(() => {})
      .finally(() => {
        turningRef.current = false;
      });
  }

  useEffect(() => {
    motionRef.current = { pageAnimation, reducedMotion };
  }, [pageAnimation, reducedMotion]);

  // Safari gives this page no events from inside the book's frame, because the frame may not
  // run scripts (WebKit bug 218086). A click on a word can't be heard there, so selecting one
  // asks about it instead: look at the selection now and then.
  useEffect(() => {
    if (!isReady || !navigator.vendor.startsWith("Apple")) return;
    let last: { range: Range; seen: number } | null = null;
    let pressedAt = 0;
    const onPress = () => {
      pressedAt = Date.now();
    };
    window.addEventListener("pointerdown", onPress, true);
    const timer = window.setInterval(() => {
      const rendition = renditionRef.current;
      if (!rendition || document.hidden) return;
      const list = rendition.getContents() as unknown as Contents[];
      let range: Range | null = null;
      for (const contents of Array.isArray(list) ? list : [list]) {
        const selection = contents?.document?.getSelection();
        if (selection && selection.rangeCount > 0 && !selection.isCollapsed) range = selection.getRangeAt(0);
      }
      if (!range) {
        // A tap on the menu can clear the selection too; only a tap in the book closes the menu.
        if (last && Date.now() - pressedAt > 1000) dismissWord();
        last = null;
        return;
      }
      // Wait until the selection stops moving.
      if (last && sameRange(last.range, range)) {
        last.seen += 1;
        if (last.seen === 1) reportSelection(range.startContainer.ownerDocument);
      } else {
        last = { range: range.cloneRange(), seen: 0 };
      }
    }, SELECTION_POLL_MS);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.clearInterval(timer);
    };
    // reportSelection and dismissWord only read refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady]);

  // Switch between one page and two; keep the reader on the same spot.
  useEffect(() => {
    if (layoutRef.current === layout) return;
    layoutRef.current = layout;
    const rendition = renditionRef.current;
    if (!rendition) return;
    const spread = () => rendition.spread(spreadSetting(layout), SPREAD_MIN_WIDTH);
    if (!isReady) {
      spread();
      return;
    }
    placeRef.current?.layOutAgain((place) => {
      spread();
      if (printing()) styleDrawn(true);
      return rendition.display(place);
    });
    // printing and styleDrawn only read refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, isReady]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let book: Book | null = null;
    let rendition: Rendition | null = null;
    let toc: (TocItem & { depth: number })[] = [];
    blockListsRef.current = new Map();
    tocRef.current = [];
    measuredRef.current = null;
    pagesRef.current = null;
    wantedPageRef.current = null;
    setFolio(null);
    onPagesRef.current?.(null);

    void (async () => {
      try {
        const { default: ePub, EpubCFI } = await import("epubjs");
        if (cancelled) return;

        book = ePub(data.slice(0), { openAs: "binary" });
        bookRef.current = book;

        // epub.js reports a broken file only through this event; its promises never settle.
        let openFailed = false;
        book.on("openFailed", () => {
          openFailed = true;
          if (!cancelled) {
            onErrorRef.current("This EPUB couldn't be opened. The file may be damaged or DRM protected.");
          }
        });
        // A size in pixels: with "100%" epub.js also lays the page out by itself on every
        // window resize, at the same time as the observer below.
        const size = innerSize(host);
        const sized = size.width > 0 && size.height > 0;
        if (sized) sizeRef.current = size;
        rendition = book.renderTo(host, {
          width: sized ? size.width : "100%",
          height: sized ? size.height : "100%",
          flow: "paginated",
          spread: spreadSetting(layoutRef.current),
          minSpreadWidth: SPREAD_MIN_WIDTH,
          // Book files can carry scripts; never run them.
          allowScriptedContent: false,
        });
        renditionRef.current = rendition;
        const saved = inRoom ? null : loadPosition(bookKey);
        const place = new EpubPlace(rendition, new EpubCFI(), saved);
        placeRef.current = place;

        // Number the paragraphs of every chapter as it is drawn, and mark the current part.
        rendition.hooks.content.register((contents: Contents) => {
          applyPageCss(contents, themeRef.current, textScale(), printing());
          applyFocus(contents);
          const pending = pendingJumpRef.current;
          if (pending && pending.section === contents.sectionIndex) {
            pendingJumpRef.current = null;
            const cfi = pending.spot(contents);
            if (cfi) window.setTimeout(() => void placeRef.current?.goTo(cfi), 0);
          }
        });

        rendition.on("relocated", (location: RelocatedLocation) => {
          shownRef.current = true;
          // A turn that lands on an empty page (the back of a chapter's last page) goes on.
          const lastTurn = lastTurnRef.current;
          if (
            lastTurn &&
            Date.now() - lastTurn.at < 2500 &&
            lastTurn.skips < MAX_BLANK_SKIPS &&
            !(lastTurn.direction === 1 ? location.atEnd : location.atStart) &&
            rendition &&
            pageIsBlank(rendition, location)
          ) {
            lastTurn.skips += 1;
            lastTurn.at = Date.now();
            place.turned();
            void (lastTurn.direction === 1 ? rendition.next() : rendition.prev());
            return;
          }
          // The page changed, so the words marked as read aloud belong to the old page.
          pageWordsRef.current?.win.CSS?.highlights?.delete(READ_ALOUD_HIGHLIGHT);
          pageWordsRef.current = null;
          dismissWord();
          const spot = place.reported(location);
          if (!inRoom) savePosition(bookKey, spot);
          const chapter =
            book && rendition
              ? chapterOnPage(book, rendition, location, toc, wantedChapterRef.current)
              : undefined;
          if (chapter?.href !== wantedChapterRef.current) wantedChapterRef.current = null;
          const parts = [chapterName(chapter?.label ?? "") || "Reading"];
          const spots = measuredRef.current ? spotsOn(location) : null;
          if (measuredRef.current && spots) {
            const measured = measuredRef.current;
            const pages = pagesRef.current;
            const from = letterAt(measured, spots.start);
            const to = Math.max(from, letterAt(measured, spots.end));
            // On the way to a page epub.js also reports the ones before it.
            const wanted = wantedPageRef.current;
            const page = !pages ? null : wanted && wanted.at >= from && wanted.at <= to ? wanted : pageAt(pages, from);
            const facing = pages ? pageAt(pages, Math.max(from, to - 1)) : null;
            // epub.js shows two pages only when they fit.
            const two = layoutRef.current === "spread" && sizeRef.current.width >= SPREAD_MIN_WIDTH;
            const number = Number(page?.label);
            // A wide screen holds more than one printed page.
            const until = Number(facing?.label);
            const several = number > 0 && until > number;
            setFolio(
              page || facing
                ? {
                    left: several && !two ? `${number}–${until}` : (page?.label ?? ""),
                    right: two ? (facing?.label ?? "") : null,
                  }
                : null,
            );
            if (pages && page) {
              parts.push(
                !number ? `Page ${page.label}` : `${several ? `Pages ${number}–${until}` : `Page ${number}`} of ${pages.last}`,
              );
            }
            onStatusRef.current({
              label: parts.join(" · "),
              page: number || undefined,
              pageCount: pages?.last,
              progress: location.atEnd ? 1 : from / measured.length,
              chapterHref: chapter?.href,
            });
            return;
          }
          const percentage = book?.locations?.length()
            ? book.locations.percentageFromCfi(location.start.cfi)
            : undefined;
          if (typeof percentage === "number") parts.push(`${Math.round(percentage * 100)}%`);
          onStatusRef.current({
            label: parts.join(" · "),
            progress: percentage,
            chapterHref: chapter?.href,
          });
        });

        // Arrow keys work while focus is inside the book frame too
        rendition.on("keyup", (event: KeyboardEvent) => {
          if (event.key === "ArrowRight" || event.key === "PageDown") turn(1);
          if (event.key === "ArrowLeft" || event.key === "PageUp") turn(-1);
        });

        // The table of contents only names chapters in the status line. Many real books point
        // to a contents file that is missing or misnamed, and then epub.js never settles this
        // promise, so read it on the side instead of waiting for it.
        // Chapters for the list: the edition's own pages (imprint, colophon) are left out.
        const sendChapters = () => {
          if (cancelled || !book) return;
          const spine = book.spine;
          onChaptersRef.current?.(
            toc
              .filter((item) => item.href && item.label?.trim())
              .filter((item) => {
                const file = item.href.split("#")[0] ?? "";
                if (isClutterSection(null, file)) return false;
                try {
                  return spine.get(file)?.linear !== false;
                } catch {
                  return true;
                }
              })
              .map((item) => ({ label: item.label.trim(), href: item.href, depth: item.depth })),
          );
        };
        void book.loaded.navigation
          .then((navigation) => {
            toc = flattenToc((navigation?.toc ?? []) as TocItem[]);
            if (!cancelled) tocRef.current = toc;
            sendChapters();
          })
          .catch(() => {});

        const opened = await withTimeout(book.opened, OPEN_TIMEOUT_MS);
        if (cancelled || openFailed) return;
        if (opened === "timeout") {
          onErrorRef.current("This EPUB took too long to open. Try again, or try another copy of the book.");
          return;
        }

        // Only now: epub.js adds a step of its own while it opens the book, which would
        // undo this one if it came first.
        // Books with fixed pages are drawn as they are; there is no text size to follow.
        const metadataLayout = (book.packaging?.metadata as { layout?: string } | undefined)?.layout;
        const fixedPages = metadataLayout === "pre-paginated";
        const readStylesheet = stylesheetReader();
        book.spine.hooks.serialize.register(async (_source: string, section: ChapterSource) => {
          const ownFixedPage = section.properties?.includes("rendition:layout-pre-paginated");
          const chapter =
            fixedPages || ownFixedPage ? section.output : await fitChapter(section.output, readStylesheet);
          section.output = withPageCss(chapter, themeRef.current, textScale(), printing());
        });

        // epub.js reads page numbers from that same contents file while it reports the reading
        // position. When the file never loaded, give it an empty list so the position, the
        // progress bar and the saved place still work.
        await withTimeout(book.loaded.navigation, 3000);
        if (cancelled) return;
        await hideClutter(book);
        if (cancelled) return;
        sendChapters();
        if (!book.pageList) {
          book.pageList = { pageFromCfi: () => -1 } as unknown as Book["pageList"];
        }

        try {
          const metadata = await book.loaded.metadata;
          languageRef.current = (metadata as { language?: string })?.language || undefined;
        } catch {
          languageRef.current = undefined;
        }
        if (cancelled) return;

        const display = async () => {
          try {
            await rendition?.display(saved || undefined);
          } catch {
            await rendition?.display();
          }
        };
        const outcome = await withTimeout(display(), OPEN_TIMEOUT_MS);
        if (cancelled) return;
        if (outcome === "timeout") {
          onErrorRef.current("This EPUB took too long to open. Try again, or try another copy of the book.");
          return;
        }
        if (saved) place.layOutAgain((target) => rendition?.display(target));
        setIsReady(true);

        // Page numbers need a pass over the whole book; do it once the first page is there.
        if (inRoom) return;
        window.setTimeout(() => {
          if (cancelled || !book) return;
          const open = book;
          void measureBook(open, toc, chapterBlocks, () => cancelled)
            .catch(() => null)
            .then(async (measured) => {
              if (cancelled) return;
              if (measured && measured.length >= MIN_LETTERS) {
                measuredRef.current = measured;
                pagesRef.current = pagesOf(measured, copyPagesRef.current);
                if (printing()) restyle();
                onPagesRef.current?.({ printed: measured.printed?.last ?? null, estimate: measured.estimate });
              } else {
                // A book of pictures: epub.js divides it up by itself.
                await open.locations.generate(1600);
              }
              if (!cancelled) void rendition?.reportLocation();
            })
            .catch(() => {});
        }, 300);
      } catch {
        if (!cancelled) onErrorRef.current("This EPUB couldn't be opened. The file may be damaged or DRM protected.");
      }
    })();

    return () => {
      cancelled = true;
      placeRef.current?.close();
      placeRef.current = null;
      renditionRef.current = null;
      bookRef.current = null;
      pendingJumpRef.current = null;
      foundRef.current = null;
      beforeSearchRef.current = null;
      shownRef.current = false;
      setIsReady(false);
      try {
        rendition?.destroy();
        book?.destroy();
      } catch {
        // ignore teardown errors from a half-loaded book
      }
    };
    // applyFocus only reads refs
  }, [data, bookKey, inRoom]);

  // The reader said how many pages their own copy has: count in those from now on.
  useEffect(() => {
    if (copyPagesRef.current === copyPages) return;
    copyPagesRef.current = copyPages;
    wantedPageRef.current = null;
    if (!measuredRef.current) return;
    const before = printing();
    pagesRef.current = pagesOf(measuredRef.current, copyPages);
    if (before !== printing()) restyle();
    void renditionRef.current?.reportLocation();
    // restyle and printing only read refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copyPages]);

  useEffect(() => {
    if (printedRef.current === printedPages) return;
    printedRef.current = printedPages;
    if (pagesRef.current?.source === "printed") restyle();
    // restyle only reads refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printedPages]);

  /** Lays the drawn chapters out again with the styles as they are now, on the same spot. */
  function restyle() {
    const rendition = renditionRef.current;
    if (!rendition) return;
    placeRef.current?.layOutAgain((place) => {
      styleDrawn(true);
      return rendition.display(place);
    });
  }

  function styleDrawn(resized: boolean) {
    for (const contents of renditionRef.current?.getContents() as unknown as Contents[]) {
      applyPageCss(contents, themeRef.current, textScale(), printing());
      // The chapter got longer or shorter; epub.js would notice a moment too late.
      if (resized) (contents as unknown as { resizeCheck: () => void }).resizeCheck();
    }
  }

  useEffect(() => {
    if (themeRef.current === theme && scaleRef.current === scale) return;
    const resized = scaleRef.current !== scale;
    themeRef.current = theme;
    scaleRef.current = scale;
    const rendition = renditionRef.current;
    if (!rendition) return;
    if (!resized || !isReady) {
      styleDrawn(resized);
      return;
    }
    restyle();
    // restyle and styleDrawn only read refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, scale, isReady]);

  // A chapter's paragraphs, read from the file itself (same on every device). Pages about
  // the edition (imprint, colophon) count as empty, so parts pass over them.
  async function chapterBlocks(index: number): Promise<Element[]> {
    const cached = blockListsRef.current.get(index);
    if (cached !== undefined) return cached;
    const book = bookRef.current;
    const section = book?.spine.get(index);
    if (!book || !section) return [];
    if (!section.linear) {
      blockListsRef.current.set(index, []);
      return [];
    }
    try {
      const doc = (await (section.load(book.load.bind(book)) as unknown as Promise<Document>)) ?? null;
      const blocks = isClutterSection(doc, section.href) ? [] : findTextBlocks(rootOf(doc));
      blockListsRef.current.set(index, blocks);
      return blocks;
    } catch {
      blockListsRef.current.set(index, []);
      return [];
    }
  }

  /** The paragraph and letter where the page on screen starts and ends, and how many pages its file fills. */
  async function pageOnScreen() {
    const rendition = renditionRef.current;
    if (!rendition) return null;
    return spotsOn((await Promise.resolve(rendition.currentLocation() as unknown)) as RelocatedLocation | null);
  }

  function spotsOn(location: RelocatedLocation | null) {
    const rendition = renditionRef.current;
    if (!rendition || !location?.start?.cfi) return null;
    const drawn = [rendition.getContents() as unknown as Contents | Contents[]].flat();
    const pointAt = (cfi: string, index: number | undefined, end: boolean) => {
      const contents = drawn.find((item) => item?.sectionIndex === index) ?? drawn[0];
      if (!contents) return null;
      const { sectionIndex: section } = contents;
      const blocks = blocksOf(contents.document);
      try {
        const range = rendition.getRange(cfi);
        if (!range) return { section, block: 0, letter: 0 };
        return end
          ? { section, ...pointInText(blocks, range.endContainer, range.endOffset) }
          : { section, ...pointInText(blocks, range.startContainer, range.startOffset) };
      } catch {
        return { section, block: 0, letter: 0 };
      }
    };
    const start = pointAt(location.start.cfi, location.start.index, false);
    if (!start) return null;
    const end = location.end?.cfi ? pointAt(location.end.cfi, location.end.index, true) : null;
    return { start, end: end ?? start, pages: location.start.displayed?.total ?? 1 };
  }

  /** Every place with these words, or the ones around the page on screen when there are very many. */
  async function findWords(words: string, signal: AbortSignal): Promise<FoundPlaces> {
    const found: { section: number; block: number; nth: number; where: string; text: string; spot: Spot; at: number }[] = [];
    // Where each paragraph starts, counted in letters from the start of the book.
    const starts: number[][] = [];
    let letters = 0;
    let chapter = "";
    const spine = bookRef.current?.spine;
    const sections = (spine as unknown as { length?: number } | undefined)?.length ?? 0;
    const entries = tocRef.current.filter((item) => item.href && item.label?.trim());
    const files = entries.map((item) => {
      try {
        return spine?.get(chapterFile(item.href))?.index;
      } catch {
        return undefined;
      }
    });
    for (let section = 0; section < sections; section += 1) {
      const blocks = await chapterBlocks(section);
      if (signal.aborted) break;
      const chapters = chaptersOfBlocks(blocks, entries.filter((_, index) => files[index] === section), chapter);
      const begins = blocks.map((element, block) => {
        const text = flatText(element);
        const begin = letters;
        findSpots(text, words).forEach((spot, nth) => {
          found.push({ section, block, nth, where: chapters[block]!, text, spot, at: begin + spot[0] });
        });
        letters += text.length;
        return begin;
      });
      starts.push([...begins, letters]);
      chapter = chapters.at(-1) ?? chapter;
    }

    const shown = await pageOnScreen();
    const at = (point: { section: number; block: number; letter: number } | undefined) => {
      const begins = point && starts[point.section];
      return begins ? (begins[point.block] ?? begins.at(-1)!) + (point.block < begins.length - 1 ? point.letter : 0) : 0;
    };
    const from = at(shown?.start);
    const to = Math.max(from, at(shown?.end));
    const file = shown ? starts[shown.start.section] : undefined;
    // A file of one or two pages says little about how much a full page holds.
    const size =
      file && shown && shown.pages >= 3 ? (file.at(-1)! - file[0]!) / shown.pages : Math.max(to - from, USUAL_PAGE_LETTERS);
    const page = { from, to, size: Math.max(1, size) };
    const { first, near } = placesAround(found.map((place) => place.at), page, MAX_FOUND_PLACES);
    const places = found.slice(first, first + MAX_FOUND_PLACES).map(({ text, spot, at: place, ...rest }) => ({
      ...rest,
      ...snippetAt(text, spot),
      away: pagesAway(place, page),
    }));
    return { places, near, first, total: found.length, estimated: true };
  }

  /**
   * The part that starts where `passage` does, with its end worked out from the wanted
   * length. A start past the end of a chapter moves into the chapters after it.
   */
  async function normalizePassage(passage: FocusPassage): Promise<FocusPassage> {
    const book = bookRef.current;
    const total = (book?.spine as unknown as { length?: number } | undefined)?.length ?? 0;
    if (!book || total === 0) return passage;
    let from = passage;
    while (from.section < total) {
      const blocks = await chapterBlocks(from.section);
      const part = partFrom(blocks, from, partWords);
      if (part) return part;
      const start = Math.max(0, from.start - blocks.length);
      from = { section: from.section + 1, start, end: start };
    }
    // Past the end of the book: stay on its last paragraph.
    for (let index = total - 1; index >= 0; index -= 1) {
      const count = (await chapterBlocks(index)).length;
      if (count > 0) return { section: index, start: count - 1, end: count - 1 };
    }
    return passage;
  }

  const focusSection = focus?.section;
  const focusStart = focus?.start;
  const focusEnd = focus?.end;
  const focusStartWord = focus?.startWord;
  const focusEndWord = focus?.endWord;
  const requestedKey =
    focusSection === undefined || focusStart === undefined || focusEnd === undefined
      ? null
      : `${focusSection}:${focusStart}:${focusEnd}:${focusStartWord ?? 0}:${focusEndWord ?? 0}:${partWords}`;

  useEffect(() => {
    if (!isReady) return;
    if (
      requestedKey === null ||
      focusSection === undefined ||
      focusStart === undefined ||
      focusEnd === undefined
    ) {
      setResolvedFocus(null);
      setResolvedFromKey(null);
      return;
    }
    const requested: FocusPassage = {
      section: focusSection,
      start: focusStart,
      end: focusEnd,
      startWord: focusStartWord,
      endWord: focusEndWord,
    };
    let cancelled = false;
    void (inRoom ? Promise.resolve(requested) : normalizePassage(requested)).then((normalized) => {
      if (cancelled) return;
      setResolvedFocus((current) => (samePassage(current, normalized) ? current : normalized));
      setResolvedFromKey(requestedKey);
      if (!samePassage(normalized, requested)) onFocusNormalizedRef.current?.(normalized);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, requestedKey, inRoom]);

  // Hand the part's text up, read from the file itself, for the reader's own view of it.
  useEffect(() => {
    if (!isReady || !resolvedFocus) {
      onFocusTextRef.current?.(null);
      return;
    }
    let cancelled = false;
    const book = bookRef.current;
    const section = book?.spine.get(resolvedFocus.section);
    if (!book || !section) return;
    void (async () => {
      try {
        const doc = (await (section.load(book.load.bind(book)) as unknown as Promise<Document>)) ?? null;
        if (cancelled) return;
        const blocks = findTextBlocks(rootOf(doc)).slice(resolvedFocus.start, resolvedFocus.end + 1);
        const paragraphs = blocks
          .map((block, offset) => {
            const shared = partialWords(resolvedFocus, resolvedFocus.start + offset);
            return shared ? blockText(block, shared.from, shared.to) : blockText(block);
          })
          .filter(Boolean);
        onFocusTextRef.current?.(paragraphs.length > 0 ? paragraphs : null, languageRef.current);
      } catch {
        if (!cancelled) onFocusTextRef.current?.(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isReady, resolvedFocus]);

  // Show which paragraphs can be picked on the pages drawn now.
  useEffect(() => {
    if (isReady) applyFocusEverywhere();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picking, isReady]);

  // Mark the part on the pages that are drawn now.
  useEffect(() => {
    focusStateRef.current = {
      focus: resolvedFocus,
      blur: blurOutside,
      css: focusCss(theme, reducedMotion, highlight, highlightStrength, extraMarks),
    };
    if (isReady) applyFocusEverywhere();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedFocus, blurOutside, theme, reducedMotion, highlight, highlightStrength, extraMarks, isReady]);

  // Turn to the part when asked (a new turn, or "Go to the part").
  useEffect(() => {
    if (!isReady || !resolvedFocus || jumpToken === undefined) return;
    // Wait until the new part is worked out, or the jump goes to the old one
    // (after a pick, that was often the start of the book).
    if (resolvedFromKey !== requestedKey) return;
    if (lastJumpTokenRef.current === jumpToken) return;
    lastJumpTokenRef.current = jumpToken;
    // The part comes before a word somebody was looking for.
    clearFound();
    jumpTo(resolvedFocus.section, (contents) => {
      const target = blocksOf(contents.document)[resolvedFocus.start];
      return target ? startOf(contents, target, resolvedFocus.startWord) : null;
    });
    // jumpTo and clearFound only read refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, resolvedFocus, jumpToken, resolvedFromKey, requestedKey]);

  // Re-flow when the frame size changes (present mode, window resize)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let timeout: number | undefined;
    let waited = 0;
    const reflowSoon = () => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        // epub.js throws away its page when the size changes, and only draws it again once it
        // knows where it was. The bars above can change while the first page opens: wait for it.
        if (renditionRef.current && !shownRef.current && waited < FIRST_PAGE_WAITS) {
          waited += 1;
          reflowSoon();
          return;
        }
        waited = 0;
        const rendition = renditionRef.current;
        const { width, height } = innerSize(host);
        if (!rendition || width <= 0 || height <= 0) return;
        // Only re-flow on a real change; tiny changes caused resize loops.
        const last = sizeRef.current;
        if (Math.abs(width - last.width) < 2 && Math.abs(height - last.height) < 2) return;
        sizeRef.current = { width, height };
        // epub.js takes the spot to come back to as a third value; its types leave it out.
        const resizable = rendition as unknown as {
          resize: (width: number, height: number, place?: string) => void;
        };
        placeRef.current?.layOutAgain((place) => {
          if (printing()) styleDrawn(false);
          resizable.resize(width, height, place);
          return place ? undefined : rendition.display();
        });
      }, 150);
    };
    const observer = new ResizeObserver(reflowSoon);
    observer.observe(host);
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [presenting]);

  useImperativeHandle(
    controlRef,
    () => ({
      next: () => turn(1),
      prev: () => turn(-1),
      goToChapter: (href: string) => {
        wantedChapterRef.current = href;
        wantedPageRef.current = null;
        void placeRef.current?.goTo(href);
      },
      goToPage: (page: number) => {
        const pages = pagesRef.current;
        const at = pages ? startOfPage(pages, page) : null;
        if (!pages || at === null) return;
        wantedPageRef.current = pageAt(pages, at);
        jumpToLetter(at);
      },
      goToProgress: (progress: number) => {
        const measured = measuredRef.current;
        wantedPageRef.current = null;
        if (measured) {
          jumpToLetter(Math.min(measured.length - 1, Math.max(0, Math.round(progress * measured.length))));
          return;
        }
        const book = bookRef.current;
        if (!book?.locations?.length()) return;
        const cfi = book.locations.cfiFromPercentage(Math.min(1, Math.max(0, progress)));
        if (cfi) void placeRef.current?.goTo(cfi);
      },
      getPageWords: async () => {
        const rendition = renditionRef.current;
        if (!rendition) return null;
        const location = (await Promise.resolve(rendition.currentLocation() as unknown)) as RelocatedLocation | null;
        if (!location) return null;
        const found = wordsOnPage(rendition, location);
        if (!found) return null;
        pageWordsRef.current?.win.CSS?.highlights?.delete(READ_ALOUD_HIGHLIGHT);
        pageWordsRef.current = { ranges: found.ranges, win: found.win };
        return found.words;
      },
      markReadWords: (count: number) => {
        const page = pageWordsRef.current;
        const highlights = page?.win.CSS?.highlights;
        const Highlight = page?.win.Highlight;
        if (!page || !highlights || !Highlight) return;
        const ranges = page.ranges.slice(0, Math.max(0, count));
        if (ranges.length === 0) highlights.delete(READ_ALOUD_HIGHLIGHT);
        else highlights.set(READ_ALOUD_HIGHLIGHT, new Highlight(...ranges));
      },
      getLanguage: () => languageRef.current,
      findWords,
      showFound: (place: FoundPlace, words: string) => {
        beforeSearchRef.current ??= placeRef.current?.current ?? null;
        foundRef.current = { place, words };
        applyFocusEverywhere();
        jumpTo(place.section, (contents) => {
          const word = foundRange(contents);
          if (!word) return null;
          word.collapse(true);
          return contents.cfiFromRange(word);
        });
      },
      leaveFound: (goBack: boolean) => {
        const before = beforeSearchRef.current;
        clearFound();
        if (goBack && before) void placeRef.current?.goTo(before);
      },
      getVisibleStart: async () => {
        const start = (await pageOnScreen())?.start;
        if (!start) return null;
        // The page can start after the last paragraph, such as at a picture.
        const sentence = sentenceAfter(await chapterBlocks(start.section), start.block, start.letter);
        return { section: start.section, start: start.block, sentence };
      },
    }),
    // these only read refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const colors = READER_THEME_COLORS[theme];

  return (
    <div className="relative size-full overflow-hidden" style={{ background: colors.background }}>
      {!isReady ? (
        <p
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-base"
          style={{ color: colors.foreground }}
        >
          Opening EPUB…
        </p>
      ) : null}
      {/* The book's own page number, at the foot of the page as in print. */}
      {folio ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 bottom-1.5 z-10 mx-auto grid font-serif text-[0.8125rem] leading-4 tabular-nums opacity-65 ${
            folio.right === null ? "" : "grid-cols-2"
          } text-center`}
          style={{ color: colors.foreground }}
        >
          <span>{folio.left}</span>
          {folio.right === null ? null : <span>{folio.right}</span>}
        </div>
      ) : null}
      {/* Absolutely placed, so the frame's size never depends on the book's content. */}
      <div className={`absolute inset-x-0 top-0 overflow-hidden ${inRoom ? "bottom-0" : "bottom-5"}`}>
        <div
          ref={hostRef}
          className={
            presenting
              ? // Two pages use the whole screen; one page keeps a readable line length.
                layout === "spread"
                ? "mx-auto h-full w-full max-w-[1800px] overflow-hidden px-6 py-4 sm:px-10"
                : "mx-auto h-full w-full max-w-4xl overflow-hidden px-6 py-4"
              : `mx-auto h-full w-full overflow-hidden px-3 py-2 sm:px-6 ${
                  // A printed page is taller than it is wide.
                  !folio || !printedPages ? "" : layout === "spread" ? "max-w-[76rem]" : "max-w-[40rem]"
                }`
          }
        />
      </div>
    </div>
  );
}
