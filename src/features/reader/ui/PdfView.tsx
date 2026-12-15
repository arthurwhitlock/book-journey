"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";

import { loadPosition, READER_THEME_COLORS, savePosition } from "../lib/readerStorage";
import type { ReaderViewProps } from "./types";

type PdfJs = typeof import("pdfjs-dist");

let pdfJsPromise: Promise<PdfJs> | null = null;

function loadPdfJs(): Promise<PdfJs> {
  if (!pdfJsPromise) {
    pdfJsPromise = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url,
      ).toString();
      return pdfjs;
    });
  }
  return pdfJsPromise;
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
}: ReaderViewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  const [pageText, setPageText] = useState("");
  const [isReady, setIsReady] = useState(false);
  const lastPageRef = useRef<number | null>(null);
  const onStatusRef = useRef(onStatus);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onStatusRef.current = onStatus;
    onErrorRef.current = onError;
  }, [onStatus, onError]);

  // Load the document
  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;

    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        // pdf.js takes ownership of the buffer it gets, so hand it a copy.
        const task = pdfjs.getDocument({
          data: new Uint8Array(data.slice(0)),
          isEvalSupported: false,
        });
        loaded = await task.promise;
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        const saved = Number(loadPosition(bookKey));
        const start =
          Number.isFinite(saved) && saved >= 1 && saved <= loaded.numPages ? saved : 1;
        setPageNumber(start);
        setDoc(loaded);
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
      lastPageRef.current = null;
      if (loaded) void loaded.destroy();
    };
  }, [data, bookKey]);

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

  // Render the current page
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!doc || !canvas || frameSize.width === 0) return;

    let cancelled = false;
    let renderTask: RenderTask | null = null;

    void (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;

        const base = page.getViewport({ scale: 1 });
        const padding = presenting ? 24 : 16;
        const availableWidth = Math.max(200, frameSize.width - padding * 2);
        const availableHeight = Math.max(200, frameSize.height - padding * 2);
        const fitWidth = availableWidth / base.width;
        const fitPage = Math.min(fitWidth, availableHeight / base.height);
        // Present mode shows the whole page; normal mode fits the width.
        const cssScale = (presenting ? fitPage : fitWidth) * scale;
        const viewport = page.getViewport({ scale: cssScale });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);

        // Draw off screen first, then swap, so the page never flashes blank.
        const offscreen = document.createElement("canvas");
        offscreen.width = Math.floor(viewport.width * outputScale);
        offscreen.height = Math.floor(viewport.height * outputScale);

        const colors = READER_THEME_COLORS[theme];
        renderTask = page.render({
          canvas: offscreen,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
          pageColors:
            theme === "paper"
              ? undefined
              : { background: colors.background, foreground: colors.foreground },
        });
        await renderTask.promise;
        if (cancelled) return;

        const pageChanged = lastPageRef.current !== pageNumber;
        lastPageRef.current = pageNumber;
        canvas.width = offscreen.width;
        canvas.height = offscreen.height;
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        canvas.getContext("2d")?.drawImage(offscreen, 0, 0);
        offscreen.width = 0;
        offscreen.height = 0;
        setIsReady(true);

        if (pageChanged && !reducedMotion && typeof canvas.animate === "function") {
          // Opacity + transform only: composited, no repaint of the page.
          canvas.animate(
            [
              { opacity: 0.35, transform: "translateY(6px)" },
              { opacity: 1, transform: "translateY(0)" },
            ],
            { duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
          );
        }

        const text = await page.getTextContent();
        if (cancelled) return;
        setPageText(
          text.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ")
            .replace(/\s+/g, " ")
            .trim(),
        );
      } catch (error) {
        if (error instanceof Error && error.name === "RenderingCancelledException") return;
        if (!cancelled) onErrorRef.current("This page couldn't be drawn.");
      }
    })();

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [doc, pageNumber, frameSize, scale, theme, presenting, reducedMotion]);

  // Report status and remember the page
  useEffect(() => {
    if (!doc) return;
    savePosition(bookKey, String(pageNumber));
    onStatusRef.current({
      label: `Page ${pageNumber} of ${doc.numPages}`,
      page: pageNumber,
      pageCount: doc.numPages,
      progress: doc.numPages > 1 ? (pageNumber - 1) / (doc.numPages - 1) : 1,
    });
  }, [doc, pageNumber, bookKey]);

  useImperativeHandle(
    controlRef,
    () => {
      const count = doc?.numPages ?? 1;
      const clamp = (value: number) => Math.min(count, Math.max(1, value));
      return {
        next: () => setPageNumber((page) => clamp(page + 1)),
        prev: () => setPageNumber((page) => clamp(page - 1)),
        first: () => setPageNumber(1),
        last: () => setPageNumber(count),
        goToPage: (page: number) => setPageNumber(clamp(Math.round(page))),
      };
    },
    [doc],
  );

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
      <canvas
        ref={canvasRef}
        className={
          "shrink-0 rounded-sm shadow-[0_2px_10px_rgba(0,0,0,0.25)] " +
          (presenting ? "my-6" : "my-4")
        }
        role="img"
        aria-label={doc ? `Page ${pageNumber} of ${doc.numPages}` : "PDF page"}
        hidden={!doc || !isReady}
      />
      {/* Text of the page for screen readers and copy/search tools */}
      <div className="sr-only" aria-live="off">
        {pageText ? `Page ${pageNumber} text: ${pageText}` : null}
      </div>
    </div>
  );
}
