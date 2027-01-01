"use client";

import type { RoomPdfPages } from "./roomPages";

/** What PdfView needs of a page; pdf.js pages have all of it. */
type PageSize = { width: number; height: number };
type PageText = { items: ({ str: string; hasEOL: boolean } | object)[] };
type Drawing = { promise: Promise<unknown>; cancel: () => void };
export type PdfPageSource = {
  getViewport(params: { scale: number }): PageSize;
  render(params: {
    canvas: HTMLCanvasElement;
    viewport: PageSize;
    transform?: number[];
    pageColors?: { background: string; foreground: string };
  }): Drawing;
  getTextContent(): Promise<PageText>;
};
export type PdfSource = {
  numPages: number;
  getPage(number: number): Promise<PdfPageSource>;
  /** Only these pages are here (a room's book); all of them when left out. */
  range?: { from: number; to: number };
};

/** Pages that were drawn before, so going back and forth doesn't fetch them again. */
const loaded = new Map<string, Promise<ImageBitmap>>();
const KEPT_PAGES = 12;

function loadPage(url: string) {
  let page = loaded.get(url);
  if (!page) {
    page = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error("page not loaded");
      return createImageBitmap(await response.blob());
    });
    page.catch(() => loaded.delete(url));
    loaded.set(url, page);
    for (const old of [...loaded.keys()].slice(0, -KEPT_PAGES)) loaded.delete(old);
  }
  return page;
}

function rgb(hex: string) {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255] as const;
}

/** Night and high contrast: dark ink takes the text's color and white paper the page's, as pdf.js does it. */
function recolor(context: CanvasRenderingContext2D, colors: { background: string; foreground: string }) {
  const { width, height } = context.canvas;
  const image = context.getImageData(0, 0, width, height);
  const paper = rgb(colors.background);
  const ink = rgb(colors.foreground);
  const { data } = image;
  for (let at = 0; at < data.length; at += 4) {
    const light = (data[at]! * 0.2126 + data[at + 1]! * 0.7152 + data[at + 2]! * 0.0722) / 255;
    for (let channel = 0; channel < 3; channel += 1) {
      data[at + channel] = ink[channel]! + (paper[channel]! - ink[channel]!) * light;
    }
  }
  context.putImageData(image, 0, 0);
}

/** The pages of the room's PDF that are here, each a picture, for the view that shows whole PDFs. */
export function roomPdf(pages: RoomPdfPages, pageCount: number): PdfSource {
  const here = new Map(pages.pages.map((page) => [page.number, page]));
  const like = pages.pages[0] ?? { width: 612, height: 792 };
  return {
    numPages: Math.max(1, pageCount),
    range: { from: pages.from, to: pages.to },
    getPage: async (number) => {
      const page = here.get(number);
      const { width, height } = page ?? like;
      return {
        getViewport: ({ scale }) => ({ width: width * scale, height: height * scale }),
        render: ({ canvas, pageColors }) => {
          let cancelled = false;
          const draw = async () => {
            const picture = page?.url ? await loadPage(page.url) : null;
            const context = canvas.getContext("2d");
            if (cancelled || !context) return;
            context.fillStyle = "#ffffff";
            context.fillRect(0, 0, canvas.width, canvas.height);
            if (picture) context.drawImage(picture, 0, 0, canvas.width, canvas.height);
            else {
              const size = Math.max(12, canvas.width / 32);
              context.fillStyle = "#1d1b16";
              context.font = `${size}px Georgia, serif`;
              context.textAlign = "center";
              const waiting = number >= pages.from && number <= pages.to;
              context.fillText(
                waiting ? "This page is on its way from the host." : "The room isn't on this page yet.",
                canvas.width / 2,
                canvas.height / 3,
              );
            }
            if (pageColors) recolor(context, pageColors);
          };
          return {
            promise: draw(),
            cancel: () => {
              cancelled = true;
            },
          };
        },
        getTextContent: async () => ({
          items: (page?.text ?? "").split("\n").map((str) => ({ str, hasEOL: true })),
        }),
      };
    },
  };
}
