"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

import {
  highlightOutline,
  loadPosition,
  READER_THEME_COLORS,
  savePosition,
  SPREAD_MIN_WIDTH,
} from "../lib/readerStorage";
import { openPdf } from "../lib/pdfJs";
import { playReaderSound } from "../lib/readerSounds";
import { listenForSwipes } from "../lib/swipe";
import { type PdfSource, roomPdf } from "../lib/roomPdf";
import { findSpots, pagesAway, placesAround, snippetAt, type Spot } from "../lib/bookSearch";
import { type FoundPlace, MAX_FOUND_PLACES, type ReaderViewProps } from "./types";

/** A page's text as it is printed, line by line. */
async function printedText(doc: PdfSource, number: number) {
  const { items } = await (await doc.getPage(number)).getTextContent();
  return items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join("");
}

export function PdfView({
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
  extraMarks = false,
  layout = "single",
  pageAnimation = true,
  jumpToken,
  onFocusNormalized,
  onFocusText,
  picking = false,
  onPick,
  onPickCancel,
  roomPages,
  onEdge,
}: ReaderViewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const leftCanvasRef = useRef<HTMLCanvasElement>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement>(null);
  // Which way the last turn went, so the page slides the right way. 0 = a jump.
  const turnDirectionRef = useRef<-1 | 0 | 1>(0);
  const [doc, setDoc] = useState<PdfSource | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [pageText, setPageText] = useState("");
  // How many letters the pages on screen have, for the count of pages read.
  const [pageLetters, setPageLetters] = useState<{ page: number; letters: number }[]>([]);
  const pageCountForLayout = doc?.numPages ?? 0;
  // Two pages only fit side by side on a wide frame.
  const spread = layout === "spread" && frameSize.width >= SPREAD_MIN_WIDTH && pageCountForLayout > 1;
  // In two-page mode the pages go in pairs: 1–2, 3–4, ...
  const leftPage = spread ? pageNumber - ((pageNumber - 1) % 2) : pageNumber;
  const rightPage = spread && leftPage + 1 <= pageCountForLayout ? leftPage + 1 : null;
  const [isReady, setIsReady] = useState(false);
  const lastPageRef = useRef<number | null>(null);
  const lastKeyRef = useRef<string | null>(null);
  const onStatusRef = useRef(onStatus);
  const onErrorRef = useRef(onError);
  const onFocusNormalizedRef = useRef(onFocusNormalized);
  const onFocusTextRef = useRef(onFocusText);
  const lastJumpTokenRef = useRef<number | undefined>(undefined);
  // Word search: the page gone to, where the reader was before, and the text read so far.
  const [foundPage, setFoundPage] = useState<number | null>(null);
  const beforeSearchRef = useRef<number | null>(null);
  const printedRef = useRef(new Map<number, string>());

  useEffect(() => {
    onStatusRef.current = onStatus;
    onErrorRef.current = onError;
    onFocusNormalizedRef.current = onFocusNormalized;
    onFocusTextRef.current = onFocusText;
  }, [onStatus, onError, onFocusNormalized, onFocusText]);

  // A room's book: only the pages around the part are here, and they change as it moves on.
  const inRoom = Boolean(roomPages);
  const roomSource = useMemo(
    () => (roomPages?.pages.format === "pdf" ? roomPdf(roomPages.pages, roomPages.look.pageCount) : null),
    [roomPages],
  );
  useEffect(() => {
    if (!roomSource?.range) return;
    const { from, to } = roomSource.range;
    setDoc(roomSource);
    printedRef.current = new Map();
    setPageNumber((page) => Math.min(to, Math.max(from, page)));
  }, [roomSource]);

  // Load the document
  useEffect(() => {
    if (inRoom) return;
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;

    void (async () => {
      try {
        loaded = await openPdf(data);
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        const saved = Number(loadPosition(bookKey));
        const start =
          Number.isFinite(saved) && saved >= 1 && saved <= loaded.numPages ? saved : 1;
        setPageNumber(start);
        // pdf.js has all of PdfSource; its own types only take the viewports it made itself.
        setDoc(loaded as unknown as PdfSource);
      } catch (error) {
        if (!cancelled) {
          const name = error instanceof Error ? error.name : "";
          onErrorRef.current(
            name === "PasswordException"
              ? "This PDF is password protected, so it can't be opened here."
              : "This PDF couldn't be opened. The file may be damaged.",
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      setDoc(null);
      setIsReady(false);
      setFoundPage(null);
      beforeSearchRef.current = null;
      printedRef.current = new Map();
      lastPageRef.current = null;
      if (loaded) void loaded.destroy();
    };
  }, [data, bookKey, inRoom]);

  // Track the frame size so the page always fits
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    let timeout: number | undefined;
    const measure = () => {
      setFrameSize({ width: frame.clientWidth, height: frame.clientHeight });
    };
    measure();
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(measure, 120);
    });
    observer.observe(frame);
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, []);

  // Render the page, or the two pages side by side
  useEffect(() => {
    const leftCanvas = leftCanvasRef.current;
    const rightCanvas = rightCanvasRef.current;
    if (!doc || !leftCanvas || frameSize.width === 0) return;

    let cancelled = false;
    const tasks: { cancel: () => void }[] = [];
    const shown = rightPage ? [leftPage, rightPage] : [leftPage];

    async function draw(number: number, canvas: HTMLCanvasElement) {
      const page = await doc!.getPage(number);
      if (cancelled) return null;

      const base = page.getViewport({ scale: 1 });
      const padding = presenting ? 24 : 16;
      const gap = spread ? 8 : 0;
      const availableWidth = Math.max(200, (frameSize.width - padding * 2 - gap) / (spread ? 2 : 1));
      const availableHeight = Math.max(200, frameSize.height - padding * 2);
      const fitWidth = availableWidth / base.width;
      const fitPage = Math.min(fitWidth, availableHeight / base.height);
      // Present mode and two pages show whole pages; one page in normal mode fits the width.
      const cssScale = (presenting || spread ? fitPage : fitWidth) * scale;
      const viewport = page.getViewport({ scale: cssScale });
      const outputScale = Math.min(window.devicePixelRatio || 1, 2);

      // Draw off screen first, then swap, so the page never flashes blank.
      const offscreen = document.createElement("canvas");
      offscreen.width = Math.floor(viewport.width * outputScale);
      offscreen.height = Math.floor(viewport.height * outputScale);

      const colors = READER_THEME_COLORS[theme];
      const task = page.render({
        canvas: offscreen,
        viewport,
        transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        pageColors:
          theme === "paper" ? undefined : { background: colors.background, foreground: colors.foreground },
      });
      tasks.push(task);
      await task.promise;
      // pdf.js throws when a finished drawing is cancelled after its canvas was let go.
      tasks.splice(tasks.indexOf(task), 1);
      if (cancelled) return null;
      return { page, offscreen, viewport, canvas };
    }

    void (async () => {
      try {
        const drawn = await Promise.all([
          draw(leftPage, leftCanvas),
          ...(rightPage && rightCanvas ? [draw(rightPage, rightCanvas)] : []),
        ]);
        if (cancelled || drawn.some((item) => !item)) return;

        const key = shown.join("-");
        const pageChanged = lastPageRef.current !== leftPage || lastKeyRef.current !== key;
        lastPageRef.current = leftPage;
        lastKeyRef.current = key;

        // Swap all pages in at once so a spread never shows half old, half new.
        for (const item of drawn) {
          const { offscreen, viewport, canvas } = item!;
          canvas.width = offscreen.width;
          canvas.height = offscreen.height;
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;
          canvas.getContext("2d")?.drawImage(offscreen, 0, 0);
          offscreen.width = 0;
          offscreen.height = 0;
        }
        setIsReady(true);

        const row = rowRef.current;
        if (pageChanged && pageAnimation && !reducedMotion && row && typeof row.animate === "function") {
          const direction = turnDirectionRef.current;
          // Opacity + transform only: composited, no repaint of the page.
          row.animate(
            direction === 0
              ? [{ opacity: 0.35 }, { opacity: 1 }]
              : [
                  { opacity: 0.2, transform: `translateX(${direction * 48}px)` },
                  { opacity: 1, transform: "translateX(0)" },
                ],
            { duration: direction === 0 ? 180 : 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          );
        }
        turnDirectionRef.current = 0;

        const texts = await Promise.all(drawn.map((item) => item!.page.getTextContent()));
        if (cancelled) return;
        const plain = texts.map((text) =>
          text.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim(),
        );
        setPageText(plain.join(" ").trim());
        setPageLetters(plain.map((text, index) => ({ page: shown[index]!, letters: text.length })));
      } catch (error) {
        if (error instanceof Error && error.name === "RenderingCancelledException") return;
        if (!cancelled) onErrorRef.current("This page couldn't be drawn.");
      }
    })();

    return () => {
      cancelled = true;
      tasks.forEach((task) => task.cancel());
    };
    // shown is derived from leftPage and rightPage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, leftPage, rightPage, spread, frameSize, scale, theme, presenting, reducedMotion, pageAnimation]);

  // Report status and remember the page
  useEffect(() => {
    if (!doc) return;
    if (!inRoom) savePosition(bookKey, String(pageNumber));
    const last = rightPage ?? leftPage;
    const label = rightPage
      ? `Pages ${leftPage}–${rightPage} of ${doc.numPages}`
      : `Page ${leftPage} of ${doc.numPages}`;
    onStatusRef.current({
      label,
      pageLabel: label,
      onScreen: pageLetters
        .filter(({ page }) => page === leftPage || page === rightPage)
        .map(({ page, letters }) => ({ page, letters, from: 0, to: letters })),
      page: leftPage,
      pageCount: doc.numPages,
      progress: doc.numPages > 1 ? (last - 1) / (doc.numPages - 1) : 1,
    });
  }, [doc, pageNumber, leftPage, rightPage, pageLetters, bookKey, inRoom]);

  // A part in a PDF is a range of pages. Keep it inside the book.
  const focusStart = focus?.start;
  const focusEnd = focus?.end;
  const pageCount = doc?.numPages ?? 0;
  const resolvedFocus =
    focusStart !== undefined && focusEnd !== undefined && pageCount > 0
      ? {
          section: 0,
          start: Math.min(pageCount, Math.max(1, focusStart)),
          end: Math.min(pageCount, Math.max(1, focusEnd)),
        }
      : null;
  const resolvedStart = resolvedFocus?.start;
  const resolvedEnd = resolvedFocus?.end;

  useEffect(() => {
    if (resolvedStart === undefined || resolvedEnd === undefined) return;
    if (resolvedStart !== focusStart || resolvedEnd !== focusEnd) {
      onFocusNormalizedRef.current?.({ section: 0, start: resolvedStart, end: resolvedEnd });
    }
  }, [resolvedStart, resolvedEnd, focusStart, focusEnd]);

  // Hand the text of the part's pages up, for the reader's own view of it.
  useEffect(() => {
    if (!doc || resolvedStart === undefined || resolvedEnd === undefined) {
      onFocusTextRef.current?.(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const pages: string[] = [];
        for (let number = resolvedStart; number <= resolvedEnd; number += 1) {
          const page = await doc.getPage(number);
          const content = await page.getTextContent();
          const text = content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
          if (text) pages.push(text);
        }
        if (!cancelled) onFocusTextRef.current?.(pages.length > 0 ? pages : null);
      } catch {
        if (!cancelled) onFocusTextRef.current?.(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc, resolvedStart, resolvedEnd]);

  // Turn to the part when asked.
  useEffect(() => {
    if (resolvedStart === undefined || jumpToken === undefined) return;
    if (lastJumpTokenRef.current === jumpToken) return;
    lastJumpTokenRef.current = jumpToken;
    setPageNumber(resolvedStart);
    // The part comes before a word somebody was looking for.
    setFoundPage(null);
    beforeSearchRef.current = null;
  }, [resolvedStart, jumpToken]);

  const pageInFocus = (page: number | null) =>
    page !== null && resolvedStart !== undefined && resolvedEnd !== undefined
      ? page >= resolvedStart && page <= resolvedEnd
      : null;
  const leftInFocus = pageInFocus(leftPage);
  const rightInFocus = pageInFocus(rightPage);
  const hasFocus = resolvedStart !== undefined && resolvedEnd !== undefined;
  // The note shows only when none of the pages on screen holds the part.
  const partOffScreen = blurOutside && hasFocus && !leftInFocus && !rightInFocus;

  useImperativeHandle(
    controlRef,
    () => {
      const count = doc?.numPages ?? 1;
      const { from: lowest, to: highest } = doc?.range ?? { from: 1, to: count };
      const clamp = (value: number) => Math.min(highest, Math.max(lowest, value));
      const step = spread ? 2 : 1;
      const turn = (direction: -1 | 1) => {
        const target = clamp(leftPage + direction * step);
        if (target === leftPage || (direction === 1 && rightPage !== null && rightPage >= highest)) {
          onEdge?.();
          return;
        }
        turnDirectionRef.current = direction;
        playReaderSound("turn");
        setPageNumber(target);
      };
      return {
        next: () => turn(1),
        prev: () => turn(-1),
        first: () => setPageNumber(lowest),
        last: () => setPageNumber(highest),
        goToPage: (page: number) => setPageNumber(clamp(Math.round(page))),
        goToProgress: (progress: number) =>
          setPageNumber(clamp(Math.max(1, Math.round(progress * count)))),
        getVisibleStart: async () => (doc ? { section: 0, start: pageNumber } : null),
        findWords: async (words: string, signal: AbortSignal) => {
          const found: { page: number; nth: number; text: string; spot: Spot }[] = [];
          const texts = printedRef.current;
          for (let page = lowest; doc && page <= highest && !signal.aborted; page += 1) {
            const text = texts.get(page) ?? (await printedText(doc, page));
            texts.set(page, text);
            findSpots(text, words).forEach((spot, nth) => found.push({ page, nth, text, spot }));
          }
          const shown = { from: leftPage, to: (rightPage ?? leftPage) + 1, size: 1 };
          const { first, near } = placesAround(found.map(({ page }) => page), shown, MAX_FOUND_PLACES);
          const places = found.slice(first, first + MAX_FOUND_PLACES).map(({ page, nth, text, spot }) => ({
            section: 0,
            block: page,
            nth,
            where: `Page ${page}`,
            ...snippetAt(text, spot),
            away: pagesAway(page, shown),
          }));
          return { places, near, first, total: found.length, estimated: false };
        },
        showFound: (place: FoundPlace) => {
          beforeSearchRef.current ??= pageNumber;
          setFoundPage(place.block);
          setPageNumber(clamp(place.block));
        },
        leaveFound: (goBack: boolean) => {
          const before = beforeSearchRef.current;
          beforeSearchRef.current = null;
          setFoundPage(null);
          if (goBack && before !== null) setPageNumber(clamp(before));
        },
      };
    },
    [doc, pageNumber, leftPage, rightPage, spread, onEdge],
  );

  const controlsRef = useRef(controlRef);
  useEffect(() => {
    const frame = frameRef.current;
    const row = rowRef.current;
    if (!frame || !row) return;
    // A page wider than the reader moves under the finger. Otherwise a swipe turns it, and the
    // browser, for which it means the site before this one, keeps out of it.
    const isWide = () => frame.scrollWidth > frame.clientWidth + 1;
    const sizes = new ResizeObserver(() => {
      frame.style.touchAction = isWide() ? "" : "pan-y pinch-zoom";
    });
    sizes.observe(frame);
    sizes.observe(row);
    const stop = listenForSwipes(frame, (direction) => {
      if (isWide()) return;
      const view = controlsRef.current.current;
      if (direction === 1) view?.next();
      else view?.prev();
    });
    return () => {
      sizes.disconnect();
      stop();
    };
  }, []);

  const colors = READER_THEME_COLORS[theme];

  return (
    <div
      ref={frameRef}
      className="relative flex size-full items-start justify-center overflow-auto"
      style={{ background: colors.frame }}
    >
      {!doc || !isReady ? (
        <p className="m-auto text-base" style={{ color: colors.foreground }}>
          Opening PDF…
        </p>
      ) : null}
      <div
        ref={rowRef}
        className={"flex shrink-0 items-start justify-center gap-2 " + (presenting ? "my-6" : "my-4")}
        hidden={!doc || !isReady}
      >
        {[
          { ref: leftCanvasRef, page: leftPage as number | null, focused: leftInFocus },
          { ref: rightCanvasRef, page: rightPage, focused: rightInFocus },
        ].map(({ ref, page, focused }, index) => {
          const dim = blurOutside && focused === false && !picking && page !== foundPage;
          return (
            <canvas
              key={index}
              ref={ref}
              className={
                "shrink-0 rounded-sm shadow-[0_2px_10px_rgba(0,0,0,0.25)]" +
                (picking ? " cursor-pointer hover:ring-4 hover:ring-[#e0a800] hover:ring-offset-4" : "")
              }
              onClick={picking && page !== null ? () => onPick?.({ section: 0, start: page }) : undefined}
              style={{
                // The page that holds the part gets a frame in the reader's own color.
                outline: focused ? `4px solid ${highlightOutline(highlight, highlightStrength, theme)}` : undefined,
                boxShadow: focused && extraMarks ? `0 0 0 7px ${colors.foreground}` : undefined,
                // One filter per page: cheap. Pages outside the part are hazy.
                filter: dim ? "blur(6px)" : undefined,
                opacity: dim ? 0.45 : undefined,
                transition: reducedMotion ? undefined : "filter 220ms ease, opacity 220ms ease",
              }}
              role={picking ? "button" : "img"}
              tabIndex={picking ? 0 : undefined}
              onKeyDown={
                picking && page !== null
                  ? (event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onPick?.({ section: 0, start: page });
                      }
                      if (event.key === "Escape") onPickCancel?.();
                    }
                  : undefined
              }
              aria-label={
                doc && page
                  ? picking
                    ? `Start reading on page ${page}`
                    : `Page ${page} of ${doc.numPages}`
                  : "PDF page"
              }
              hidden={page === null}
            />
          );
        })}
      </div>
      {partOffScreen ? (
        <p
          className="pointer-events-none absolute inset-x-0 top-1/3 mx-auto w-fit rounded-full bg-black/70 px-4 py-2 text-sm text-white"
          role="status"
        >
          The part being read is on page {resolvedStart}
          {resolvedEnd !== resolvedStart ? `–${resolvedEnd}` : ""}
        </p>
      ) : null}
      {/* Text of the page for screen readers and copy/search tools */}
      <div className="sr-only" aria-live="off">
        {pageText
          ? `${rightPage ? `Pages ${leftPage}–${rightPage}` : `Page ${leftPage}`} text: ${pageText}`
          : null}
      </div>
    </div>
  );
}
