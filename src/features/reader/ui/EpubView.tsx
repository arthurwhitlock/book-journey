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
        try {
          await rendition.display(saved || undefined);
        } catch {
          await rendition.display();
        }
        if (cancelled) return;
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
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        const rendition = renditionRef.current;
        if (rendition && host.clientWidth > 0 && host.clientHeight > 0) {
          rendition.resize(host.clientWidth, host.clientHeight);
        }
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
    <div className="relative size-full" style={{ background: colors.background }}>
      {!isReady ? (
        <p
          className="absolute inset-0 flex items-center justify-center text-base"
          style={{ color: colors.foreground }}
        >
          Opening EPUB…
        </p>
      ) : null}
      <div
        ref={hostRef}
        className={presenting ? "mx-auto size-full max-w-4xl px-6 py-4" : "size-full px-3 py-2 sm:px-6"}
      />
    </div>
  );
}
