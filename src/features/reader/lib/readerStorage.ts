"use client";

import type { ColorVision } from "@/components/appearance/colorVision";
import type { DayOfReading } from "./readPages";

/**
 * Books opened in the reader never leave the reader's device.
 * The last opened file is kept in IndexedDB so a refresh doesn't lose it,
 * and the reading position per file is kept in localStorage.
 */

export type BookFormat = "pdf" | "epub";

export type StoredBook = {
  key: string;
  name: string;
  format: BookFormat;
  size: number;
  data: ArrayBuffer;
};

export const MAX_BOOK_BYTES = 100 * 1024 * 1024;

const DB_NAME = "bookjourney-reader";
const STORE = "books";
const LAST_KEY = "last";
const POSITION_PREFIX = "bj-reader-pos:";
const TITLE_PREFIX = "bj-reader-title:";
const READ_PREFIX = "bj-reader-read:";
const PREFS_KEY = "bj-reader-prefs";

export function bookKeyFor(file: { name: string; size: number; lastModified: number }) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

/** Detect the format from the first bytes, not only the file name. */
export function detectFormat(bytes: ArrayBuffer, fileName: string): BookFormat | null {
  const head = new Uint8Array(bytes.slice(0, 5));
  // "%PDF-"
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) {
    return "pdf";
  }
  // EPUB is a ZIP container ("PK"); the EPUB parser reports anything else.
  if (head[0] === 0x50 && head[1] === 0x4b) {
    return "epub";
  }
  if (fileName.toLowerCase().endsWith(".pdf")) return "pdf";
  return null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveLastBook(book: StoredBook): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(book, LAST_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Storage is a convenience only; reading still works without it.
  }
}

export async function loadLastBook(): Promise<StoredBook | null> {
  try {
    const db = await openDb();
    const result = await new Promise<StoredBook | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(LAST_KEY);
      request.onsuccess = () => resolve((request.result as StoredBook | undefined) ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return result;
  } catch {
    return null;
  }
}

export async function clearLastBook(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(LAST_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

const LIBRARY_PREFIX = "library:";

/** Runs one request in the books store; `ok` is false when storage isn't there or failed. */
async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<{ ok: boolean; value: T | null }> {
  try {
    const db = await openDb();
    const value = await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = run(tx.objectStore(STORE));
      let result: T | null = null;
      request.onsuccess = () => {
        result = (request.result as T | undefined) ?? null;
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return { ok: true, value };
  } catch {
    return { ok: false, value: null };
  }
}

let persistAsked = false;

/**
 * Asks the browser to keep this site's storage, so books kept on the device aren't
 * cleared when space runs low. Asked once per page load; the browser may say no.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator === "undefined" || !navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    if (persistAsked) return false;
    persistAsked = true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

/** A My Books file, kept on this device by the book's id, in storage the browser is asked to keep. */
export async function saveLibraryFile(bookId: string, book: StoredBook): Promise<boolean> {
  const { ok } = await withStore("readwrite", (store) => store.put(book, LIBRARY_PREFIX + bookId));
  if (ok) void requestPersistentStorage();
  return ok;
}

export async function loadLibraryFile(bookId: string): Promise<StoredBook | null> {
  return (await withStore<StoredBook>("readonly", (store) => store.get(LIBRARY_PREFIX + bookId))).value;
}

export async function removeLibraryFile(bookId: string): Promise<void> {
  await withStore("readwrite", (store) => store.delete(LIBRARY_PREFIX + bookId));
}

/** Which My Books files are on this device. */
export async function listLibraryFileIds(): Promise<string[]> {
  const { value: keys } = await withStore<IDBValidKey[]>("readonly", (store) => store.getAllKeys());
  return (keys ?? [])
    .map(String)
    .filter((key) => key.startsWith(LIBRARY_PREFIX))
    .map((key) => key.slice(LIBRARY_PREFIX.length));
}

function loadItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveItem(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore quota / privacy mode errors
  }
}

export const loadPosition = (key: string) => loadItem(POSITION_PREFIX + key);
export const savePosition = (key: string, value: string) => saveItem(POSITION_PREFIX + key, value);

/** The title an EPUB gives itself; its file is often called something else. */
export const loadTitle = (key: string) => loadItem(TITLE_PREFIX + key);
export const saveTitle = (key: string, title: string) => saveItem(TITLE_PREFIX + key, title);

/** The pages of a book read today, as `dayFrom` takes them. */
export const loadDayOfReading = (key: string) => loadItem(READ_PREFIX + key);
export const saveDayOfReading = (key: string, day: DayOfReading) => saveItem(READ_PREFIX + key, JSON.stringify(day));

export type ReaderTheme = "paper" | "night" | "contrast";

export type HighlightColor = "yellow" | "green" | "blue" | "pink" | "orange";
export type HighlightStrength = "light" | "medium" | "strong";
/** One page at a time, or two side by side like an open book. */
export type PageLayout = "single" | "spread";

/** "serif" leaves a book the letters it came with. */
export type PageFont = "serif" | "sans";
export type LineSpacing = "tight" | "normal" | "loose";
export type PageMargins = "narrow" | "normal" | "wide";

export const PAGE_FONTS: Record<PageFont, { label: string }> = { serif: { label: "Serif" }, sans: { label: "Sans" } };
export const LINE_SPACINGS: Record<LineSpacing, { label: string; height: number }> = {
  tight: { label: "Tight", height: 1.4 },
  normal: { label: "Normal", height: 1.65 },
  loose: { label: "Loose", height: 2 },
};
/** The widest a column of text gets, in rem at 100% text. */
export const PAGE_MARGINS: Record<PageMargins, { label: string; column: number | null }> = {
  narrow: { label: "Narrow", column: null },
  normal: { label: "Normal", column: 44 },
  wide: { label: "Wide", column: 34 },
};

export type ReaderPrefs = {
  theme: ReaderTheme;
  /** 1 = fit. PDF zoom factor, EPUB font scale. */
  scale: number;
  /** EPUB only, like the two after it: a PDF's page is as it was printed. */
  font: PageFont;
  spacing: LineSpacing;
  margins: PageMargins;
  /** Color behind the part being read. Each reader picks their own. */
  highlight: HighlightColor;
  /** The same for each kind of color blindness, once the reader has picked one there. */
  visionHighlights: Partial<Record<ColorVision, HighlightColor>>;
  highlightStrength: HighlightStrength;
  /** Two pages side by side on wide screens. */
  layout: PageLayout;
  /** Slide the page when it turns. */
  pageAnimation: boolean;
  /** Short sounds when a page turns or a setting changes. */
  sounds: boolean;
};

export const DEFAULT_PREFS: ReaderPrefs = {
  theme: "paper",
  scale: 1,
  font: "serif",
  spacing: "normal",
  margins: "normal",
  highlight: "yellow",
  visionHighlights: {},
  highlightStrength: "medium",
  layout: "single",
  pageAnimation: true,
  sounds: true,
};

/** Narrower than this, two pages are too small to read, so one page is shown. */
export const SPREAD_MIN_WIDTH = 720;

export const HIGHLIGHT_COLORS: Record<HighlightColor, { label: string; rgb: string }> = {
  yellow: { label: "Yellow", rgb: "255,210,74" },
  green: { label: "Green", rgb: "74,222,128" },
  blue: { label: "Blue", rgb: "96,165,250" },
  pink: { label: "Pink", rgb: "244,114,182" },
  orange: { label: "Orange", rgb: "251,146,60" },
};

/** What the part is filled with: a picked color, or gray for people who see no colors. */
export type HighlightInk = HighlightColor | "gray";

/** Yellow on a cream page looks like nothing at all to people who mix up blue and yellow. */
const VISION_HIGHLIGHT: Partial<Record<ColorVision, HighlightInk>> = { "blue-yellow": "pink", "no-color": "gray" };

export function highlightFor(prefs: ReaderPrefs, vision: ColorVision): HighlightInk {
  if (vision === "standard") return prefs.highlight;
  if (vision === "no-color") return "gray";
  return prefs.visionHighlights[vision] ?? VISION_HIGHLIGHT[vision] ?? prefs.highlight;
}

/** The settings to change when `color` is picked. */
export function pickHighlight(prefs: ReaderPrefs, vision: ColorVision, color: HighlightColor): Partial<ReaderPrefs> {
  return vision === "standard"
    ? { highlight: color }
    : { visionHighlights: { ...prefs.visionHighlights, [vision]: color } };
}

/** The gray is made of the page's own ink, so it is darker than paper and lighter than night. */
function inkRgb(ink: HighlightInk, theme: ReaderTheme) {
  return ink !== "gray" ? HIGHLIGHT_COLORS[ink].rgb : theme === "paper" ? "29,27,22" : "255,255,255";
}

export const HIGHLIGHT_STRENGTHS: Record<HighlightStrength, { label: string }> = {
  light: { label: "Light" },
  medium: { label: "Medium" },
  strong: { label: "Strong" },
};

/**
 * How strong the fill is, per theme. Dark pages need less color to show the
 * part, and the text on them stays light, so the top step stays readable.
 */
const HIGHLIGHT_ALPHA: Record<ReaderTheme, Record<HighlightStrength, number>> = {
  paper: { light: 0.16, medium: 0.3, strong: 0.5 },
  night: { light: 0.1, medium: 0.18, strong: 0.32 },
  contrast: { light: 0.14, medium: 0.26, strong: 0.4 },
};

/**
 * Fill behind the part's text (EPUB), already mixed with the page's color. The fill reaches a
 * little past each paragraph, so a see-through one showed a brighter stripe between any two.
 */
export function highlightFill(
  color: HighlightInk,
  strength: HighlightStrength,
  theme: ReaderTheme,
) {
  const alpha = HIGHLIGHT_ALPHA[theme][strength];
  const page = READER_THEME_COLORS[theme].background;
  const mixed = inkRgb(color, theme).split(",").map((channel, index) => {
    const under = Number.parseInt(page.slice(1 + index * 2, 3 + index * 2), 16);
    return Math.round(Number(channel) * alpha + under * (1 - alpha));
  });
  return `rgb(${mixed.join(",")})`;
}

/** Frame around a page that holds the part (PDF), and the swatch in settings. */
export function highlightOutline(color: HighlightInk, strength: HighlightStrength, theme: ReaderTheme) {
  const alpha = strength === "light" ? 0.45 : strength === "medium" ? 0.7 : 0.95;
  return `rgba(${inkRgb(color, theme)},${alpha})`;
}

export function loadPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    const theme: ReaderTheme =
      parsed.theme === "night" || parsed.theme === "contrast" || parsed.theme === "paper"
        ? parsed.theme
        : DEFAULT_PREFS.theme;
    const scale =
      typeof parsed.scale === "number" && parsed.scale >= 0.5 && parsed.scale <= 3
        ? parsed.scale
        : DEFAULT_PREFS.scale;
    const isHighlight = (value: unknown): value is HighlightColor =>
      typeof value === "string" && value in HIGHLIGHT_COLORS;
    const highlight = isHighlight(parsed.highlight) ? parsed.highlight : DEFAULT_PREFS.highlight;
    const visionHighlights: ReaderPrefs["visionHighlights"] = {};
    for (const vision of ["red-green", "blue-yellow"] as const) {
      const picked = parsed.visionHighlights?.[vision];
      if (isHighlight(picked)) visionHighlights[vision] = picked;
    }
    const highlightStrength: HighlightStrength =
      typeof parsed.highlightStrength === "string" && parsed.highlightStrength in HIGHLIGHT_STRENGTHS
        ? parsed.highlightStrength
        : DEFAULT_PREFS.highlightStrength;
    const layout: PageLayout = parsed.layout === "spread" ? "spread" : "single";
    const pageAnimation =
      typeof parsed.pageAnimation === "boolean" ? parsed.pageAnimation : DEFAULT_PREFS.pageAnimation;
    const sounds = typeof parsed.sounds === "boolean" ? parsed.sounds : DEFAULT_PREFS.sounds;
    const oneOf = <T extends string>(options: Record<T, unknown>, value: unknown, otherwise: T): T =>
      typeof value === "string" && Object.hasOwn(options, value) ? (value as T) : otherwise;
    const font = oneOf(PAGE_FONTS, parsed.font, DEFAULT_PREFS.font);
    const spacing = oneOf(LINE_SPACINGS, parsed.spacing, DEFAULT_PREFS.spacing);
    const margins = oneOf(PAGE_MARGINS, parsed.margins, DEFAULT_PREFS.margins);
    return { theme, scale, font, spacing, margins, highlight, visionHighlights, highlightStrength, layout, pageAnimation, sounds };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: ReaderPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

/** Colors used for both the reader frame and the rendered page. */
export const READER_THEME_COLORS: Record<
  ReaderTheme,
  { label: string; background: string; foreground: string; frame: string; link: string }
> = {
  paper: { label: "Paper", background: "#fbf8f1", foreground: "#1d1b16", frame: "#e9e4d8", link: "#1d4ed8" },
  night: { label: "Night", background: "#15171c", foreground: "#ece9e2", frame: "#0b0c0f", link: "#93b4ff" },
  contrast: { label: "High contrast", background: "#000000", foreground: "#ffffff", frame: "#000000", link: "#ffff00" },
};
