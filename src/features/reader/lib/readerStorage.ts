"use client";

import type { ColorVision } from "@/components/appearance/colorVision";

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
const COPY_PAGES_PREFIX = "bj-reader-pages:";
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

export function loadPosition(key: string): string | null {
  try {
    return localStorage.getItem(POSITION_PREFIX + key);
  } catch {
    return null;
  }
}

export function savePosition(key: string, value: string) {
  try {
    localStorage.setItem(POSITION_PREFIX + key, value);
  } catch {
    // ignore quota / privacy mode errors
  }
}

/** How many pages the reader's own printed copy of a book has, when they said so. */
export function loadCopyPages(key: string): number | null {
  try {
    const pages = Number(localStorage.getItem(COPY_PAGES_PREFIX + key));
    return Number.isInteger(pages) && pages > 0 ? pages : null;
  } catch {
    return null;
  }
}

export function saveCopyPages(key: string, pages: number | null) {
  try {
    if (pages) localStorage.setItem(COPY_PAGES_PREFIX + key, String(pages));
    else localStorage.removeItem(COPY_PAGES_PREFIX + key);
  } catch {
    // ignore
  }
}

export type ReaderTheme = "paper" | "night" | "contrast";

export type HighlightColor = "yellow" | "green" | "blue" | "pink" | "orange";
export type HighlightStrength = "light" | "medium" | "strong";
/** One page at a time, or two side by side like an open book. */
export type PageLayout = "single" | "spread";

export type ReaderPrefs = {
  theme: ReaderTheme;
  /** 1 = fit. PDF zoom factor, EPUB font scale. */
  scale: number;
  /** Color behind the part being read. Each reader picks their own. */
  highlight: HighlightColor;
  /** The same for each kind of color blindness, once the reader has picked one there. */
  visionHighlights: Partial<Record<ColorVision, HighlightColor>>;
  highlightStrength: HighlightStrength;
  /** Two pages side by side on wide screens. */
  layout: PageLayout;
  /** Where the file knows its printed pages: start each screen where a printed page starts. */
  printedPages: boolean;
  /** Slide the page when it turns. */
  pageAnimation: boolean;
  /** Short sounds when a page turns or a setting changes. */
  sounds: boolean;
};

export const DEFAULT_PREFS: ReaderPrefs = {
  theme: "paper",
  scale: 1,
  highlight: "yellow",
  visionHighlights: {},
  highlightStrength: "medium",
  layout: "single",
  printedPages: false,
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
    const printedPages = parsed.printedPages === true;
    const sounds = typeof parsed.sounds === "boolean" ? parsed.sounds : DEFAULT_PREFS.sounds;
    return { theme, scale, highlight, visionHighlights, highlightStrength, layout, printedPages, pageAnimation, sounds };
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
