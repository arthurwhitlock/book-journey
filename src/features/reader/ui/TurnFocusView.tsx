"use client";

import { Check, Loader2, Minimize2 } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { useFullscreenElement } from "@/hooks/useFullscreenElement";
import { cn } from "@/lib/utils";

import { formatDuration } from "../lib/readingPace";

const MIN_FONT_PX = 15;
const MAX_FONT_PX = 64;

/**
 * Sets the largest font size at which every paragraph fits in the box, so the
 * reader sees their whole part at once and never wonders whether it goes on.
 */
function FitParagraphs({ paragraphs }: { paragraphs: string[] }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);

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
      className={cn("relative min-h-0 flex-1", overflows ? "overflow-y-auto" : "overflow-hidden")}
    >
      <div
        ref={textRef}
        className="mx-auto w-full max-w-[72ch] space-y-[0.7em] font-serif leading-[1.55] text-foreground"
      >
        {paragraphs.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
    </div>
  );
}

/**
 * The reader's own view on their turn: their whole part, filling the screen,
 * with the time left before "Done reading" works.
 */
export function TurnFocusView({
  paragraphs,
  partLabel,
  wordCount,
  requiredMs,
  remainingMs,
  nextReaderName,
  busy,
  reducedMotion,
  onDone,
  onClose,
}: {
  paragraphs: string[];
  partLabel: string | null;
  wordCount: number;
  requiredMs: number;
  remainingMs: number;
  nextReaderName: string | null;
  busy: boolean;
  reducedMotion: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  // In full screen only the full-screen element is drawn, so this view goes inside it.
  const fullscreenElement = useFullscreenElement();
  const doneRef = useRef<HTMLButtonElement>(null);
  const locked = remainingMs > 0;
  const progress = requiredMs > 0 ? Math.min(1, 1 - remainingMs / requiredMs) : 1;

  useEffect(() => {
    doneRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className={cn(
        "fixed inset-0 z-[90] flex flex-col bg-background text-foreground",
        !reducedMotion && "animate-in fade-in duration-300",
      )}
    >
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-6">
        <span className="rounded-sm bg-[#ffd24a] px-2.5 py-1 text-xs font-bold uppercase tracking-wide text-black">Your turn</span>
        <h2 id={titleId} className="font-display text-lg font-medium sm:text-xl">
          Read this part out loud
        </h2>
        <p className="text-sm text-muted-foreground">
          {[partLabel, `${wordCount} ${wordCount === 1 ? "word" : "words"}`].filter(Boolean).join(" · ")}
        </p>
        <Button type="button" variant="outline" className="ml-auto" onClick={onClose}>
          <Minimize2 aria-hidden="true" />
          Show in the book
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col px-5 py-5 sm:px-10 sm:py-8">
        <FitParagraphs paragraphs={paragraphs} />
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
              className="h-full bg-[#e0a800]"
              style={{
                width: `${progress * 100}%`,
                transition: reducedMotion ? undefined : "width 500ms linear",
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
            ) : nextReaderName ? (
              <>
                When you finish, <span className="font-semibold text-foreground">{nextReaderName}</span> reads next.
              </>
            ) : (
              "Press Done reading when you finish."
            )}
          </p>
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
        </div>
      </footer>
    </div>,
    fullscreenElement ?? document.body,
  );
}
