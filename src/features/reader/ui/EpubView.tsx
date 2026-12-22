"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Book, Contents, Rendition } from "epubjs";

import { BOOK_LAYOUT_CSS, fitChapter, PAGE_MARKS, stylesheetReader, TEXT_SCALE_VAR } from "../lib/bookLayout";
import { chapterOnPage } from "../lib/chapters";
import { EpubPlace, type RelocatedLocation } from "../lib/epubPlace";
import {
  blockText,
  findTextBlocks,
  type FocusPassage,
  isClutterSection,
  partFrom,
  partialWords,
  rangeOfWords,
  samePassage,
} from "../lib/passage";
import {
  type HighlightColor,
  type HighlightStrength,
  highlightFill,
  loadPosition,
  READER_THEME_COLORS,
  type PageLayout,
  type ReaderTheme,
  savePosition,
  SPREAD_MIN_WIDTH,
} from "../lib/readerStorage";
import { DEFAULT_PART_WORDS } from "../lib/readingParts";
import { playReaderSound } from "../lib/readerSounds";
import {
  sameRange,
  screenRect,
  selectRange,
  sentenceAround,
  wordFrom,
  wordRangeAt,
} from "../lib/wordSelection";
import type { ReaderViewProps } from "./types";

type TocItem = { label: string; href: string; subitems?: TocItem[] };

const BLOCK_ATTR = "data-bj-block";
const DIM_ATTR = "data-bj-dim";
const FOCUS_ATTR = "data-bj-focus";
const STYLE_ID = "bj-focus-style";
/** On a chapter's <html> while the host picks where reading starts. */
const PICKING_CLASS = "bj-picking";
/** Chapters that already listen for a pick and for the word menu. */
const listening = new WeakSet<Document>();
/** How often Safari's selection is looked at; it sends no events from the book's frame. */
const SELECTION_POLL_MS = 300;

const OPEN_TIMEOUT_MS = 30000;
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

/**
 * The page colours and text size as one stylesheet. Each chapter gets a single style element that is
 * replaced on every change. epub.js themes add one sheet per theme and never remove the
 * old one, so switching back and forth left an earlier theme in charge.
 */
function pageCss(theme: ReaderTheme, scale: number) {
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
  font-family: Georgia, 'Iowan Old Style', 'Times New Roman', serif;
  padding: 0 0.5em !important;
}
p, li, blockquote, span, div, h1, h2, h3, h4, h5, h6, td, th, dt, dd, figcaption, small, em, strong, b, i {
  color: ${colors.foreground} !important;
  background-color: transparent !important;
}
a, a * { color: ${colors.link} !important; }
::selection { background: ${selection}; color: #000; }
::highlight(bj-read-aloud) { background-color: rgba(52, 211, 153, 0.38); }
`;
}

function applyPageCss(contents: Contents, theme: ReaderTheme, scale: number) {
  contents.addStylesheetCss(pageCss(theme, scale), PAGE_STYLE_KEY);
}

/**
 * The same stylesheet inside a chapter's own source. epub.js works out where a spot is
 * before it lets us style the chapter, so a style added later moved every page.
 */
function withPageCss(chapter: string, theme: ReaderTheme, scale: number) {
  const style = `<style id="epubjs-inserted-css-${PAGE_STYLE_KEY}">${pageCss(theme, scale)}</style>`;
  return chapter.replace(/<\/(?:\w+:)?head>/i, (end) => style + end);
}

/**
 * Text outside the current part is drawn as a soft haze with text-shadow and a
 * transparent color. Unlike `filter: blur()`, that adds no GPU layer per paragraph.
 */
function focusCss(
  theme: ReaderTheme,
  reducedMotion: boolean,
  highlight: HighlightColor,
  strength: HighlightStrength,
) {
  const haze =
    theme === "contrast"
      ? "rgba(255,255,255,0.6)"
      : theme === "night"
        ? "rgba(236,233,226,0.5)"
        : "rgba(29,27,22,0.42)";
  const mark = highlightFill(highlight, strength, theme);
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
`;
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
  layout = "single",
  pageAnimation = true,
  jumpToken,
  onFocusNormalized,
  onWordSelected,
  onChapters,
  onFocusText,
  picking = false,
  onPick,
  onPickCancel,
  onPageInteract,
}: ReaderViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const bookRef = useRef<Book | null>(null);
  const [isReady, setIsReady] = useState(false);
  const onStatusRef = useRef(onStatus);
  const onErrorRef = useRef(onError);
  const onFocusNormalizedRef = useRef(onFocusNormalized);
  const onWordSelectedRef = useRef(onWordSelected);
  const onChaptersRef = useRef(onChapters);
  /** The chapter picked last, while its heading is still on the page. */
  const wantedChapterRef = useRef<string | null>(null);
  const onFocusTextRef = useRef(onFocusText);
  const onPageInteractRef = useRef(onPageInteract);
  useEffect(() => {
    onPageInteractRef.current = onPageInteract;
  }, [onPageInteract]);
  // The words last handed up, so one selection doesn't open its menu twice.
  const reportedRef = useRef<Range | null>(null);
  const pickRef = useRef({ picking, onPick, onPickCancel });
  useEffect(() => {
    pickRef.current = { picking, onPick, onPickCancel };
  }, [picking, onPick, onPickCancel]);
  const themeRef = useRef(theme);
  const scaleRef = useRef(scale);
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
  const pendingJumpRef = useRef<FocusPassage | null>(null);
  const lastJumpTokenRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    onStatusRef.current = onStatus;
    onErrorRef.current = onError;
    onFocusNormalizedRef.current = onFocusNormalized;
    onWordSelectedRef.current = onWordSelected;
    onChaptersRef.current = onChapters;
    onFocusTextRef.current = onFocusText;
  }, [onStatus, onError, onFocusNormalized, onWordSelected, onChapters, onFocusText]);

  /** Hands up the word in a range, with its sentence and where it is on screen. */
  function reportWord(range: Range) {
    if (sameRange(reportedRef.current, range)) return;
    const word = wordFrom(range.toString());
    if (!word) return;
    reportedRef.current = range.cloneRange();
    const node = range.startContainer;
    const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
    const block = element?.closest(`[${BLOCK_ATTR}]`) ?? element;
    onWordSelectedRef.current?.({
      word,
      context: sentenceAround(block?.textContent ?? "", word),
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
    const { focus: active, blur, css } = focusStateRef.current;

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
      // A press anywhere in the book closes the last word's menu.
      let pointerType = "mouse";
      doc.addEventListener("pointerdown", (event) => {
        pointerType = event.pointerType;
        // Clicks inside the book frame don't reach the parent page, so popovers outside
        // the frame (such as the page settings) need to hear about them here.
        onPageInteractRef.current?.();
        dismissWord();
      });
      doc.addEventListener("contextmenu", (event) => {
        // A long press on a touch screen selects the word by itself, and that opens the menu.
        // Shift gives the browser's own menu.
        if (pickRef.current.picking || pointerType === "touch" || event.shiftKey) return;
        if (!onWordSelectedRef.current) return;
        const target = event.target as Element | null;
        if (target?.closest?.(`[${DIM_ATTR}]`)) return;
        const range = wordRangeAt(doc, event.clientX, event.clientY);
        if (!range) return;
        event.preventDefault();
        selectRange(doc, range);
        reportWord(range);
      });
    }

    const section = contents.sectionIndex;
    const win = contents.window as HighlightWindow;
    // Browsers without CSS highlights mark a shared paragraph whole.
    const highlights = win.Highlight ? win.CSS?.highlights : undefined;
    const inside: Range[] = [];
    const outside: Range[] = [];
    blocksOf(doc).forEach((element, index) => {
      const inFocus =
        Boolean(active) && active!.section === section && index >= active!.start && index <= active!.end;
      const dim = Boolean(active) && blur && !inFocus;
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
    if ((direction === 1 && location?.atEnd) || (direction === -1 && location?.atStart)) return;
    playReaderSound("turn");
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
  // run scripts (WebKit bug 218086). Selecting a word did nothing there, so look at the
  // selection now and then instead.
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
      return rendition.display(place);
    });
  }, [layout, isReady]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let book: Book | null = null;
    let rendition: Rendition | null = null;
    let toc: (TocItem & { depth: number })[] = [];
    blockListsRef.current = new Map();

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
        const saved = loadPosition(bookKey);
        const place = new EpubPlace(rendition, new EpubCFI(), saved);
        placeRef.current = place;

        // Number the paragraphs of every chapter as it is drawn, and mark the current part.
        rendition.hooks.content.register((contents: Contents) => {
          applyPageCss(contents, themeRef.current, scaleRef.current);
          applyFocus(contents);
          const pending = pendingJumpRef.current;
          if (pending && pending.section === contents.sectionIndex) {
            pendingJumpRef.current = null;
            const target = blocksOf(contents.document)[pending.start];
            if (target) {
              const cfi = startOf(contents, target, pending.startWord);
              window.setTimeout(() => void placeRef.current?.goTo(cfi), 0);
            }
          }
        });

        rendition.on("relocated", (location: RelocatedLocation) => {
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
          savePosition(bookKey, place.reported(location));
          const chapter =
            book && rendition
              ? chapterOnPage(book, rendition, location, toc, wantedChapterRef.current)
              : undefined;
          if (chapter?.href !== wantedChapterRef.current) wantedChapterRef.current = null;
          const percentage = book?.locations?.length()
            ? book.locations.percentageFromCfi(location.start.cfi)
            : undefined;
          const parts = [chapter?.label?.trim() || "Reading"];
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

        // Selecting a word opens its menu.
        rendition.on("selected", (_cfiRange: string, contents: Contents) => reportSelection(contents.document));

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
          section.output = withPageCss(chapter, themeRef.current, scaleRef.current);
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

        // Percentages need a pass over the whole book; do it when the browser is idle.
        window.setTimeout(() => {
          if (cancelled || !book) return;
          void book.locations.generate(1600).then(() => {
            if (!cancelled) void rendition?.reportLocation();
          });
        }, 600);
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
      setIsReady(false);
      try {
        rendition?.destroy();
        book?.destroy();
      } catch {
        // ignore teardown errors from a half-loaded book
      }
    };
    // applyFocus only reads refs
  }, [data, bookKey]);

  useEffect(() => {
    if (themeRef.current === theme && scaleRef.current === scale) return;
    const resized = scaleRef.current !== scale;
    themeRef.current = theme;
    scaleRef.current = scale;
    const rendition = renditionRef.current;
    if (!rendition) return;
    const apply = () => {
      for (const contents of rendition.getContents() as unknown as Contents[]) {
        applyPageCss(contents, theme, scale);
        // The chapter got longer or shorter; epub.js would notice a moment too late.
        if (resized) (contents as unknown as { resizeCheck: () => void }).resizeCheck();
      }
    };
    if (!resized || !isReady) {
      apply();
      return;
    }
    placeRef.current?.layOutAgain((place) => {
      apply();
      return rendition.display(place);
    });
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
    void normalizePassage(requested).then((normalized) => {
      if (cancelled) return;
      setResolvedFocus((current) => (samePassage(current, normalized) ? current : normalized));
      setResolvedFromKey(requestedKey);
      if (!samePassage(normalized, requested)) onFocusNormalizedRef.current?.(normalized);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, requestedKey]);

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
      css: focusCss(theme, reducedMotion, highlight, highlightStrength),
    };
    if (isReady) applyFocusEverywhere();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedFocus, blurOutside, theme, reducedMotion, highlight, highlightStrength, isReady]);

  // Turn to the part when asked (a new turn, or "Go to the part").
  useEffect(() => {
    if (!isReady || !resolvedFocus || jumpToken === undefined) return;
    // Wait until the new part is worked out, or the jump goes to the old one
    // (after a pick, that was often the start of the book).
    if (resolvedFromKey !== requestedKey) return;
    if (lastJumpTokenRef.current === jumpToken) return;
    lastJumpTokenRef.current = jumpToken;
    const rendition = renditionRef.current;
    const book = bookRef.current;
    if (!rendition || !book) return;

    const list = rendition.getContents() as unknown as Contents[];
    const shown = (Array.isArray(list) ? list : [list]).find(
      (contents) => contents?.sectionIndex === resolvedFocus.section,
    );
    if (shown) {
      const target = blocksOf(shown.document)[resolvedFocus.start];
      if (target) {
        void placeRef.current?.goTo(startOf(shown, target, resolvedFocus.startWord));
        return;
      }
    }
    const section = book.spine.get(resolvedFocus.section);
    if (!section) return;
    pendingJumpRef.current = resolvedFocus;
    if (section.href) void placeRef.current?.goTo(section.href);
  }, [isReady, resolvedFocus, jumpToken, resolvedFromKey, requestedKey]);

  // Re-flow when the frame size changes (present mode, window resize)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let timeout: number | undefined;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => {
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
        placeRef.current?.layOutAgain((place) => resizable.resize(width, height, place));
      }, 150);
    });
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
        void placeRef.current?.goTo(href);
      },
      goToProgress: (progress: number) => {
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
      getVisibleStart: async () => {
        const rendition = renditionRef.current;
        if (!rendition) return null;
        const location = (await Promise.resolve(
          rendition.currentLocation() as unknown,
        )) as RelocatedLocation | null;
        if (!location?.start?.cfi) return null;
        const cfi = location.start.cfi;
        const startIndex = location.start.index;
        const list = rendition.getContents() as unknown as Contents[];
        const contents = (Array.isArray(list) ? list : [list]).find(
          (item) => item?.sectionIndex === startIndex,
        ) ?? (Array.isArray(list) ? list[0] : list);
        if (!contents) return null;
        const blocks = blocksOf(contents.document);
        let node: Node | null = null;
        try {
          node = rendition.getRange(cfi)?.startContainer ?? null;
        } catch {
          node = null;
        }
        const element = node
          ? node.nodeType === 1
            ? (node as Element)
            : node.parentElement
          : null;
        const holder = element?.closest(`[${BLOCK_ATTR}]`);
        let index = holder ? blocks.indexOf(holder) : -1;
        if (index < 0 && node) {
          // The page starts between paragraphs: take the first one after that point.
          index = blocks.findIndex(
            (block) => (node!.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
          );
        }
        return { section: contents.sectionIndex, start: Math.max(0, index) };
      },
    }),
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
      {/* Absolutely placed, so the frame's size never depends on the book's content. */}
      <div className="absolute inset-0 overflow-hidden">
        <div
          ref={hostRef}
          className={
            presenting
              ? // Two pages use the whole screen; one page keeps a readable line length.
                layout === "spread"
                ? "mx-auto h-full w-full max-w-[1800px] overflow-hidden px-6 py-4 sm:px-10"
                : "mx-auto h-full w-full max-w-4xl overflow-hidden px-6 py-4"
              : "h-full w-full overflow-hidden px-3 py-2 sm:px-6"
          }
        />
      </div>
    </div>
  );
}
