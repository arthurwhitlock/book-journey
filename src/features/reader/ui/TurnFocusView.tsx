"use client";

import { Check, Loader2, Minimize2, Pin, SkipForward } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { useFullscreenElement } from "@/hooks/useFullscreenElement";
import { cn } from "@/lib/utils";

import { formatDuration } from "../lib/readingPace";
import { sameRange, screenRect, selectRange, sentenceAround, wordFrom, wordRangeAt } from "../lib/wordSelection";
import type { SelectedWord } from "./types";
import { useOpenWord, WordTools } from "./WordTools";

const MIN_FONT_PX = 15;
const MAX_FONT_PX = 64;
/** A selection that stays this long is meant, and not one still being dragged. */
const SELECTION_PAUSE_MS = 250;
/** Keys that turn the book's pages, which lie hidden under this page. */
const BOOK_KEYS = ["ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End"];

/**
 * Sets the largest font size at which every paragraph fits in the box, so the
 * reader sees their whole part at once and never wonders whether it goes on.
 */
function FitParagraphs({
  paragraphs,
  reducedMotion,
  onWordSelected,
}: {
  paragraphs: string[];
  reducedMotion: boolean;
  onWordSelected: (selection: SelectedWord) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  /** The paragraph being read aloud, to keep one's place; null until it is set. */
  const [current, setCurrent] = useState<number | null>(null);

  // Down and up move the place marker, so a reader never loses the line.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable]")) return;
      // Kept from the book's own keys, which listen on the document under this page.
      event.preventDefault();
      event.stopPropagation();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setCurrent((prev) => {
        const next = prev === null ? (step > 0 ? 0 : paragraphs.length - 1) : prev + step;
        return Math.min(paragraphs.length - 1, Math.max(0, next));
      });
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [paragraphs.length]);

  useEffect(() => {
    if (current === null) return;
    const line = textRef.current?.children[current];
    if (line instanceof HTMLElement) {
      line.scrollIntoView({ block: "nearest", behavior: reducedMotion ? "auto" : "smooth" });
    }
  }, [current, reducedMotion]);

  // Selecting or right-clicking a word opens its menu, as on the book's own pages.
  useEffect(() => {
    let timer: number | undefined;
    let pointerType = "mouse";
    // One selection opens its menu once, also when closing the menu moves the focus.
    let reported: Range | null = null;
    const paragraphOf = (node: Node | null) => {
      const paragraph = (node instanceof Element ? node : node?.parentElement)?.closest("p");
      return paragraph && textRef.current?.contains(paragraph) ? paragraph : null;
    };
    const report = (range: Range) => {
      const paragraph = paragraphOf(range.startContainer);
      const word = wordFrom(range.toString());
      if (!paragraph || !word || sameRange(reported, range)) return;
      reported = range.cloneRange();
      onWordSelected({ word, context: sentenceAround(paragraph.textContent ?? "", word), rect: screenRect(range) });
    };
    const onSelection = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const selection = document.getSelection();
        if (selection && selection.rangeCount > 0 && !selection.isCollapsed) report(selection.getRangeAt(0));
      }, SELECTION_PAUSE_MS);
    };
    const onPointer = (event: PointerEvent) => {
      pointerType = event.pointerType;
      if (event.target instanceof Node && textRef.current?.contains(event.target)) reported = null;
    };
    const onContextMenu = (event: MouseEvent) => {
      // Touch selects the word by itself; Shift gives the browser's own menu.
      if (pointerType === "touch" || event.shiftKey) return;
      if (!(event.target instanceof Node) || !paragraphOf(event.target)) return;
      const range = wordRangeAt(document, event.clientX, event.clientY);
      if (!range) return;
      event.preventDefault();
      selectRange(document, range);
      report(range);
    };
    document.addEventListener("selectionchange", onSelection);
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelection);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("contextmenu", onContextMenu);
    };
  }, [onWordSelected]);

  useLayoutEffect(() => {
    const box = boxRef.current;
    const text = textRef.current;
    if (!box || !text) return;
    let frame = 0;
    const fit = () => {
      const height = box.clientHeight;
      const width = box.clientWidth;
      if (height <= 0 || width <= 0) return;
      let low = MIN_FONT_PX;
      let high = MAX_FONT_PX;
      let best = MIN_FONT_PX;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        text.style.fontSize = `${mid}px`;
        if (text.offsetHeight <= height && text.scrollWidth <= width) {
          best = mid;
          low = mid + 1;
        } else {
          high = mid - 1;
        }
      }
      text.style.fontSize = `${best}px`;
      setOverflows(text.offsetHeight > height + 1);
    };
    fit();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer.observe(box);
    // Fit again once web fonts have loaded, since they change the text's size.
    void document.fonts?.ready.then(() => fit());
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [paragraphs]);

  return (
    <div
      ref={boxRef}
      className={cn(
        "relative min-h-0 flex-1",
        overflows ? "overflow-y-auto" : "overflow-hidden",
        // No duration class here: it would also animate the font size while it is measured.
        !reducedMotion && "animate-in fade-in",
      )}
    >
      <div
        ref={textRef}
        className="mx-auto w-full max-w-[72ch] space-y-[0.7em] font-serif leading-[1.55] text-foreground"
      >
        {paragraphs.map((paragraph, index) => (
          <p
            key={index}
            className="bj-line whitespace-pre-line"
            data-state={current === null ? undefined : index < current ? "read" : index === current ? "current" : undefined}
            aria-current={index === current ? "location" : undefined}
            onClick={() => {
              // A word picked for its meaning leaves the place marker where it was.
              if (document.getSelection()?.isCollapsed === false) return;
              setCurrent((prev) => (prev === index ? null : index));
            }}
          >
            {paragraph}
          </p>
        ))}
      </div>
    </div>
  );
}

/**
 * The part being read, whole and filling the screen. On your own turn it shows the
 * time left before "Done reading" works; on someone else's it only follows them. Kept
 * open, it stays here from turn to turn, so it can be what a host shares on a call.
 */
export function TurnFocusView({
  paragraphs,
  partLabel,
  wordCount,
  requiredMs,
  remainingMs,
  reader,
  nextReaderName,
  viewerIsNext,
  stayOpen,
  busy,
  moveOn,
  reducedMotion,
  language,
  wordsSavedCount,
  onSaveWord,
  saveWordHint,
  savedWords,
  onStayOpenChange,
  onDone,
  onClose,
}: {
  /** Null while the next part isn't there yet. */
  paragraphs: string[] | null;
  partLabel: string | null;
  wordCount: number;
  requiredMs: number;
  remainingMs: number;
  /** Whose turn it is, or null between readers. */
  reader: { name: string; isViewer: boolean } | null;
  nextReaderName: string | null;
  viewerIsNext: boolean;
  /** Whether this page stays open when the turn changes. */
  stayOpen: boolean;
  busy: boolean;
  /** Moves the turn on, for the host and moderators while someone else reads. */
  moveOn: { label: string; busy: boolean; disabled: boolean; onClick: () => void } | null;
  reducedMotion: boolean;
  language?: string;
  wordsSavedCount?: number;
  onSaveWord?: (selection: SelectedWord) => Promise<void>;
  /** Why words can't be saved right now, shown in place of the save button. */
  saveWordHint?: string;
  /** The words this person has saved, as `wordKey` spells them. */
  savedWords?: ReadonlySet<string>;
  onStayOpenChange: (stayOpen: boolean) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  // In full screen only the full-screen element is drawn, so this view goes inside it.
  const fullscreenElement = useFullscreenElement();
  const viewRef = useRef<HTMLDivElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const isOwnTurn = Boolean(reader?.isViewer);
  const locked = remainingMs > 0;
  const progress = requiredMs > 0 ? Math.min(1, 1 - remainingMs / requiredMs) : 1;

  const word = useOpenWord();
  const { select, close: closeWord } = word;
  const wordOpen = word.open !== null;
  const selectWord = useCallback(
    (selection: SelectedWord) => select({ ...selection, language }),
    [language, select],
  );

  useEffect(() => {
    // From turn to turn the focus stays where the reader put it.
    if (viewRef.current?.contains(document.activeElement)) return;
    (isOwnTurn ? doneRef : closeRef).current?.focus({ preventScroll: true });
  }, [isOwnTurn]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (BOOK_KEYS.includes(event.key)) event.stopPropagation();
      if (event.key !== "Escape") return;
      // Marked as used, so the screen share view around this page stays.
      event.preventDefault();
      if (wordOpen) closeWord();
      else onClose();
    };
    // Before the reader's own keys, which listen on the document.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [closeWord, onClose, wordOpen]);

  const title = !reader
    ? "Waiting for the next reader"
    : isOwnTurn && !stayOpen
      ? "Read this part out loud"
      : // Kept open, others may be looking at this screen, so it names the reader.
        `${reader.name} is reading`;

  return createPortal(
    <div
      ref={viewRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={cn(
        "fixed inset-0 z-[90] flex flex-col bg-background text-foreground",
        !reducedMotion && "animate-in fade-in duration-300",
      )}
    >
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-6">
        {isOwnTurn ? (
          <span
            className={cn(
              "rounded-sm bg-[#ffd24a] px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-black",
              !reducedMotion && "bj-ring",
            )}
          >
            Your turn
          </span>
        ) : null}
        <h2
          id={titleId}
          aria-live="polite"
          className="min-w-0 truncate font-display text-lg font-medium sm:text-xl"
        >
          {title}
        </h2>
        {paragraphs ? (
          <p className="text-sm text-muted-foreground">
            {[partLabel, `${wordCount} ${wordCount === 1 ? "word" : "words"}`].filter(Boolean).join(" · ")}
            <span className="hidden lg:inline"> · Select or right-click a word for its meaning and sound · Click a paragraph or press ↓ to keep your place</span>
          </p>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button
            type="button"
            variant={stayOpen ? "secondary" : "ghost"}
            aria-pressed={stayOpen}
            title={stayOpen ? "This page stays open when the turn changes" : "Stay on this page when the turn changes"}
            onClick={() => onStayOpenChange(!stayOpen)}
          >
            <Pin aria-hidden="true" className={stayOpen ? "fill-current" : undefined} />
            Keep open
          </Button>
          <Button ref={closeRef} type="button" variant="outline" onClick={onClose}>
            <Minimize2 aria-hidden="true" />
            Show in the book
          </Button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col px-5 py-5 sm:px-10 sm:py-8">
        {paragraphs ? (
          <FitParagraphs
            // A new part fades in; the page around it stays.
            key={paragraphs[0]}
            paragraphs={paragraphs}
            reducedMotion={reducedMotion}
            onWordSelected={selectWord}
          />
        ) : (
          <p className="m-auto max-w-prose text-center text-lg text-muted-foreground">
            The next part shows here as soon as it is picked in the book.
          </p>
        )}
        <WordTools
          word={word}
          onSave={onSaveWord}
          saveHint={saveWordHint}
          savedWords={savedWords}
          savedCount={wordsSavedCount}
          reducedMotion={reducedMotion}
        />
      </div>

      <footer className="shrink-0 border-t border-border px-4 py-3 sm:px-6">
        {requiredMs > 0 ? (
          <div
            className="mb-3 h-1 overflow-hidden rounded-sm bg-muted"
            role="progressbar"
            aria-label="Reading time"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <div
              className="h-full origin-left bg-[#e0a800]"
              style={{
                // Scaled, not resized, so the bar moves without new layout each tick.
                transform: `scaleX(${progress})`,
                transition: reducedMotion ? undefined : "transform 500ms linear",
              }}
            />
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {locked ? (
              <>
                Done reading works in <span className="font-semibold tabular-nums text-foreground">{formatDuration(remainingMs)}</span>
              </>
            ) : viewerIsNext && !isOwnTurn ? (
              <span className="font-semibold text-foreground">You read next.</span>
            ) : nextReaderName ? (
              <>
                {isOwnTurn ? "When you finish, " : null}
                <span className="font-semibold text-foreground">{nextReaderName}</span> reads next.
              </>
            ) : isOwnTurn ? (
              "Press Done reading when you finish."
            ) : reader ? (
              "Follow along while they read."
            ) : (
              "No one is waiting to read."
            )}
          </p>
          {isOwnTurn ? (
            <Button
              ref={doneRef}
              type="button"
              size="lg"
              className={cn("ml-auto", locked && "cursor-not-allowed opacity-60")}
              aria-disabled={locked || busy}
              onClick={onDone}
            >
              {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
              Done reading
              {locked ? <span className="tabular-nums">· {formatDuration(remainingMs)}</span> : null}
            </Button>
          ) : moveOn ? (
            <Button
              type="button"
              size="lg"
              variant="secondary"
              className="ml-auto"
              disabled={moveOn.disabled}
              onClick={moveOn.onClick}
            >
              {moveOn.busy ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <SkipForward aria-hidden="true" />
              )}
              {moveOn.label}
            </Button>
          ) : null}
        </div>
      </footer>
    </div>,
    fullscreenElement ?? document.body,
  );
}
