"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Book, Rendition } from "epubjs";

import { loadPosition, READER_THEME_COLORS, savePosition } from "../lib/readerStorage";
import type { ReaderViewProps } from "./types";

type RelocatedLocation = {
  start: { cfi: string; href: string; percentage?: number };
  atStart?: boolean;
  atEnd?: boolean;
};

type TocItem = { label: string; href: string; subitems?: TocItem[] };

function flattenToc(items: TocItem[]): TocItem[] {
  return items.flatMap((item) => [item, ...flattenToc(item.subitems ?? [])]);
}

function themeRules(theme: keyof typeof READER_THEME_COLORS) {
  const colors = READER_THEME_COLORS[theme];
  return {
    "html, body": {
      background: `${colors.background} !important`,
      color: `${colors.foreground} !important`,
    },
    body: {
      "line-height": "1.65 !important",
      "font-family": "Georgia, 'Iowan Old Style', 'Times New Roman', serif",
      padding: "0 0.5em !important",
    },
    "p, li, blockquote, span, div, h1, h2, h3, h4, h5, h6": {
      color: `${colors.foreground} !important`,
    },
    a: { color: `${colors.link} !important` },
    "::selection": { background: theme === "contrast" ? "#ffff00" : "#b4c6ff", color: "#000" },
  };
}

export function EpubView({
  data,
  bookKey,
  theme,
  scale,
  presenting,
  onStatus,
  onError,
  controlRef,
}: ReaderViewProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const [isReady, setIsReady] = useState(false);
  const onStatusRef = useRef(onStatus);
  const onErrorRef = useRef(onError);
  const themeRef = useRef(theme);
  const scaleRef = useRef(scale);

  useEffect(() => {
    onStatusRef.current = onStatus;
    onErrorRef.current = onError;
  }, [onStatus, onError]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let cancelled = false;
    let book: Book | null = null;
    let rendition: Rendition | null = null;
    let toc: TocItem[] = [];

    void (async () => {
      try {
        const { default: ePub } = await import("epubjs");
        if (cancelled) return;

        book = ePub(data.slice(0));
        rendition = book.renderTo(host, {
          width: "100%",
          height: "100%",
          flow: "paginated",
          spread: "none",
          // Book files can carry scripts; never run them.
          allowScriptedContent: false,
        });
        renditionRef.current = rendition;

        rendition.themes.register("paper", themeRules("paper"));
        rendition.themes.register("night", themeRules("night"));
        rendition.themes.register("contrast", themeRules("contrast"));
        rendition.themes.select(themeRef.current);
        rendition.themes.fontSize(`${Math.round(scaleRef.current * 112)}%`);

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
          onStatusRef.current({ label: parts.join(" · "), progress: percentage });
        });

        // Arrow keys work while focus is inside the book frame too
        rendition.on("keyup", (event: KeyboardEvent) => {
          if (event.key === "ArrowRight" || event.key === "PageDown") void rendition?.next();
          if (event.key === "ArrowLeft" || event.key === "PageUp") void rendition?.prev();
        });

        const navigation = await book.loaded.navigation;
        toc = flattenToc((navigation?.toc ?? []) as TocItem[]);
        if (cancelled) return;

        const saved = loadPosition(bookKey);
        const display = async () => {
          try {
            await rendition?.display(saved || undefined);
          } catch {
            await rendition?.display();
          }
        };
        let timer: number | undefined;
        const timedOut = new Promise<"timeout">((resolve) => {
          timer = window.setTimeout(() => resolve("timeout"), 30000);
        });
        const outcome = await Promise.race([display().then(() => "ok" as const), timedOut]);
        window.clearTimeout(timer);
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
      setIsReady(false);
      try {
        rendition?.destroy();
        book?.destroy();
      } catch {
        // ignore teardown errors from a half-loaded book
      }
    };
  }, [data, bookKey]);

  useEffect(() => {
    themeRef.current = theme;
    renditionRef.current?.themes.select(theme);
  }, [theme]);

  useEffect(() => {
    scaleRef.current = scale;
    renditionRef.current?.themes.fontSize(`${Math.round(scale * 112)}%`);
  }, [scale]);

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
      next: () => void renditionRef.current?.next(),
      prev: () => void renditionRef.current?.prev(),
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
              ? "mx-auto h-full w-full max-w-4xl overflow-hidden px-6 py-4"
              : "h-full w-full overflow-hidden px-3 py-2 sm:px-6"
          }
        />
      </div>
    </div>
  );
}
