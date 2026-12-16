"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Book, Contents, Rendition } from "epubjs";

import { findTextBlocks, type FocusPassage, samePassage } from "../lib/passage";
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
import { playReaderSound } from "../lib/readerSounds";
import type { ReaderViewProps } from "./types";

type RelocatedLocation = {
  start: { cfi: string; href: string; index?: number; percentage?: number };
  atStart?: boolean;
  atEnd?: boolean;
};

type TocItem = { label: string; href: string; subitems?: TocItem[] };

const BLOCK_ATTR = "data-bj-block";
const DIM_ATTR = "data-bj-dim";
const FOCUS_ATTR = "data-bj-focus";
const STYLE_ID = "bj-focus-style";
/** On a chapter's <html> while the host picks where reading starts. */
const PICKING_CLASS = "bj-picking";
/** Chapters that already listen for a pick. */
const pickListening = new WeakSet<Document>();

// Built at runtime: the project targets ES2017, which has no \p{} in regex literals.
const EDGE_PUNCTUATION = new RegExp("^[^\\p{L}\\p{N}]+|[^\\p{L}\\p{N}]+$", "gu");

const OPEN_TIMEOUT_MS = 30000;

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

function flattenToc(items: TocItem[], depth = 0): (TocItem & { depth: number })[] {
  return items.flatMap((item) => [{ ...item, depth }, ...flattenToc(item.subitems ?? [], depth + 1)]);
}

const THEME_STYLE_KEY = "bj-theme";

/**
 * The page colours as one stylesheet. Each chapter gets a single style element that is
 * replaced on every change. epub.js themes add one sheet per theme and never remove the
 * old one, so switching back and forth left an earlier theme in charge.
 */
function themeCss(theme: ReaderTheme) {
  const colors = READER_THEME_COLORS[theme];
  const selection = theme === "contrast" ? "#ffff00" : "#b4c6ff";
  return `
html, body { background: ${colors.background} !important; color: ${colors.foreground} !important; }
body {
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
`;
}

function applyThemeTo(contents: Contents, theme: ReaderTheme) {
  contents.addStylesheetCss(themeCss(theme), THEME_STYLE_KEY);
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

/** The sentence around a word, so a saved word keeps its meaning in context. */
function sentenceAround(text: string, word: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 240) return clean;
  const at = clean.toLowerCase().indexOf(word.toLowerCase());
  if (at < 0) return `${clean.slice(0, 237)}…`;
  const from = Math.max(0, clean.lastIndexOf(".", at) + 1);
  const stopAt = clean.indexOf(".", at + word.length);
  const to = stopAt < 0 ? clean.length : stopAt + 1;
  const sentence = clean.slice(from, to).trim();
  return sentence.length <= 240 ? sentence : `${sentence.slice(0, 237)}…`;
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
  const onFocusTextRef = useRef(onFocusText);
  const pickRef = useRef({ picking, onPick, onPickCancel });
  useEffect(() => {
    pickRef.current = { picking, onPick, onPickCancel };
  }, [picking, onPick, onPickCancel]);
  const themeRef = useRef(theme);
  const scaleRef = useRef(scale);
  const layoutRef = useRef(layout);
  const motionRef = useRef({ pageAnimation, reducedMotion });
  const turningRef = useRef(false);
  const languageRef = useRef<string | undefined>(undefined);
  const blockCountsRef = useRef(new Map<number, number>());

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
    if (!pickListening.has(doc)) {
      pickListening.add(doc);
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
        if (event.key === "Escape" && pickRef.current.picking) pickRef.current.onPickCancel?.();
      });
    }

    const section = contents.sectionIndex;
    blocksOf(doc).forEach((element, index) => {
      const inFocus =
        Boolean(active) && active!.section === section && index >= active!.start && index <= active!.end;
      const dim = Boolean(active) && blur && !inFocus;
      if (inFocus) element.setAttribute(FOCUS_ATTR, "");
      else element.removeAttribute(FOCUS_ATTR);
      if (dim) element.setAttribute(DIM_ATTR, "");
      else element.removeAttribute(DIM_ATTR);
    });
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
    const move = () => (direction === 1 ? rendition.next() : rendition.prev());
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

  // Switch between one page and two; keep the reader on the same spot.
  useEffect(() => {
    if (layoutRef.current === layout) return;
    layoutRef.current = layout;
    const rendition = renditionRef.current;
    if (!rendition) return;
    const location = rendition.location as unknown as RelocatedLocation | undefined;
    const cfi = location?.start?.cfi;
    rendition.spread(spreadSetting(layout), SPREAD_MIN_WIDTH);
    if (isReady && cfi) void rendition.display(cfi)?.catch(() => {});
  }, [layout, isReady]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let book: Book | null = null;
    let rendition: Rendition | null = null;
    let toc: TocItem[] = [];
    blockCountsRef.current = new Map();

    void (async () => {
      try {
        const { default: ePub } = await import("epubjs");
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
        rendition = book.renderTo(host, {
          width: "100%",
          height: "100%",
          flow: "paginated",
          spread: spreadSetting(layoutRef.current),
          minSpreadWidth: SPREAD_MIN_WIDTH,
          // Book files can carry scripts; never run them.
          allowScriptedContent: false,
        });
        renditionRef.current = rendition;

        rendition.themes.fontSize(`${Math.round(scaleRef.current * 112)}%`);

        // Number the paragraphs of every chapter as it is drawn, and mark the current part.
        rendition.hooks.content.register((contents: Contents) => {
          applyThemeTo(contents, themeRef.current);
          applyFocus(contents);
          const pending = pendingJumpRef.current;
          if (pending && pending.section === contents.sectionIndex) {
            pendingJumpRef.current = null;
            const target = blocksOf(contents.document)[pending.start];
            if (target) {
              const cfi = contents.cfiFromNode(target);
              window.setTimeout(() => void renditionRef.current?.display(cfi), 0);
            }
          }
        });

        rendition.on("relocated", (location: RelocatedLocation) => {
          savePosition(bookKey, location.start.cfi);
          const chapter = toc.find((item) =>
            location.start.href.endsWith(item.href.split("#")[0] ?? ""),
          );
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

        // Selecting a word asks for its meaning.
        rendition.on("selected", (_cfiRange: string, contents: Contents) => {
          if (pickRef.current.picking) return;
          const selection = contents.window?.getSelection();
          const text = (selection?.toString() ?? "").replace(/\s+/g, " ").trim();
          if (!text || text.length > 48 || text.split(" ").length > 3) return;
          const word = text.replace(EDGE_PUNCTUATION, "");
          if (!word) return;
          const anchor = selection?.anchorNode ?? null;
          const element =
            anchor && anchor.nodeType === 1 ? (anchor as Element) : (anchor?.parentElement ?? null);
          const block = element?.closest(`[${BLOCK_ATTR}]`) ?? element;
          onWordSelectedRef.current?.({
            word,
            context: sentenceAround(block?.textContent ?? "", word),
            language: languageRef.current,
          });
        });

        // The table of contents only names chapters in the status line. Many real books point
        // to a contents file that is missing or misnamed, and then epub.js never settles this
        // promise, so read it on the side instead of waiting for it.
        void book.loaded.navigation
          .then((navigation) => {
            const flat = flattenToc((navigation?.toc ?? []) as TocItem[]);
            toc = flat;
            if (!cancelled) {
              onChaptersRef.current?.(
                flat
                  .filter((item) => item.href && item.label?.trim())
                  .map((item) => ({ label: item.label.trim(), href: item.href, depth: item.depth })),
              );
            }
          })
          .catch(() => {});

        const opened = await withTimeout(book.opened, OPEN_TIMEOUT_MS);
        if (cancelled || openFailed) return;
        if (opened === "timeout") {
          onErrorRef.current("This EPUB took too long to open. Try again, or try another copy of the book.");
          return;
        }

        // epub.js reads page numbers from that same contents file while it reports the reading
        // position. When the file never loaded, give it an empty list so the position, the
        // progress bar and the saved place still work.
        await withTimeout(book.loaded.navigation, 3000);
        if (cancelled) return;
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

        const saved = loadPosition(bookKey);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, bookKey]);

  useEffect(() => {
    themeRef.current = theme;
    const rendition = renditionRef.current;
    if (!rendition) return;
    for (const contents of rendition.getContents() as unknown as Contents[]) {
      applyThemeTo(contents, theme);
    }
  }, [theme]);

  useEffect(() => {
    scaleRef.current = scale;
    renditionRef.current?.themes.fontSize(`${Math.round(scale * 112)}%`);
  }, [scale]);

  // How many paragraphs a chapter has, read from the file itself (same on every device).
  async function countBlocks(index: number): Promise<number> {
    const cached = blockCountsRef.current.get(index);
    if (cached !== undefined) return cached;
    const book = bookRef.current;
    const section = book?.spine.get(index);
    if (!book || !section) return 0;
    try {
      const doc = (await (section.load(book.load.bind(book)) as unknown as Promise<Document>)) ?? null;
      const count = findTextBlocks(rootOf(doc)).length;
      blockCountsRef.current.set(index, count);
      return count;
    } catch {
      blockCountsRef.current.set(index, 0);
      return 0;
    }
  }

  /** Move a part that runs past the end of a chapter into the chapters after it. */
  async function normalizePassage(passage: FocusPassage): Promise<FocusPassage> {
    const book = bookRef.current;
    const total = (book?.spine as unknown as { length?: number } | undefined)?.length ?? 0;
    if (!book || total === 0) return passage;
    let { section, start, end } = passage;
    while (section < total) {
      const count = await countBlocks(section);
      if (start < count) {
        return { section, start, end: Math.min(end, count - 1) };
      }
      start -= count;
      end -= count;
      section += 1;
    }
    // Past the end of the book: stay on its last paragraph.
    for (let index = total - 1; index >= 0; index -= 1) {
      const count = await countBlocks(index);
      if (count > 0) return { section: index, start: count - 1, end: count - 1 };
    }
    return passage;
  }

  const focusSection = focus?.section;
  const focusStart = focus?.start;
  const focusEnd = focus?.end;
  const requestedKey =
    focusSection === undefined || focusStart === undefined || focusEnd === undefined
      ? null
      : `${focusSection}:${focusStart}:${focusEnd}`;

  useEffect(() => {
    if (!isReady) return;
    if (focusSection === undefined || focusStart === undefined || focusEnd === undefined) {
      setResolvedFocus(null);
      setResolvedFromKey(null);
      return;
    }
    const requested = { section: focusSection, start: focusStart, end: focusEnd };
    const key = `${focusSection}:${focusStart}:${focusEnd}`;
    let cancelled = false;
    void normalizePassage(requested).then((normalized) => {
      if (cancelled) return;
      setResolvedFocus((current) => (samePassage(current, normalized) ? current : normalized));
      setResolvedFromKey(key);
      if (!samePassage(normalized, requested)) onFocusNormalizedRef.current?.(normalized);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, focusSection, focusStart, focusEnd]);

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
          .map((block) => (block.textContent ?? "").replace(/\s+/g, " ").trim())
          .filter(Boolean);
        onFocusTextRef.current?.(paragraphs.length > 0 ? paragraphs : null);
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
        void rendition.display(shown.cfiFromNode(target));
        return;
      }
    }
    const section = book.spine.get(resolvedFocus.section);
    if (!section) return;
    pendingJumpRef.current = resolvedFocus;
    void rendition.display(section.href);
  }, [isReady, resolvedFocus, jumpToken, resolvedFromKey, requestedKey]);

  // Re-flow when the frame size changes (present mode, window resize)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let timeout: number | undefined;
    let last = { width: 0, height: 0 };
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        const rendition = renditionRef.current;
        const style = window.getComputedStyle(host);
        const width = Math.floor(
          host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        );
        const height = Math.floor(
          host.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom),
        );
        if (!rendition || width <= 0 || height <= 0) return;
        // Only re-flow on a real change; tiny changes caused resize loops.
        if (Math.abs(width - last.width) < 2 && Math.abs(height - last.height) < 2) return;
        last = { width, height };
        rendition.resize(width, height);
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
        void renditionRef.current?.display(href)?.catch(() => {});
      },
      goToProgress: (progress: number) => {
        const book = bookRef.current;
        if (!book?.locations?.length()) return;
        const cfi = book.locations.cfiFromPercentage(Math.min(1, Math.max(0, progress)));
        if (cfi) void renditionRef.current?.display(cfi)?.catch(() => {});
      },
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
