import type { Book } from "epubjs";

import { type BookPiece, cutChapter } from "./cutBook";
import { chapterFile } from "./chapters";
import { findTextBlocks, isClutterSection } from "./passage";

/**
 * Reads a whole EPUB on the host's device and cuts it up for the room. The paragraphs are
 * numbered the way the reader numbers them, so the host's open book and the room's pieces
 * mean the same part.
 */
export type RoomEpub = {
  /** How many paragraphs each of its files has. */
  sections: number[];
  pieces: BookPiece[];
  css: string[];
  sheets: number[][];
  toc: { label: string; section: number; block: number; anchor?: string }[];
  language?: string;
  /** Where each picture is in the file, by its number. */
  pictures: string[];
};

type TocItem = { label: string; href: string; subitems?: TocItem[] };
type Section = { href: string; linear: boolean; load: (request: unknown) => Promise<unknown>; unload: () => void };
type Archive = {
  getText: (url: string) => Promise<string> | undefined;
  getBlob: (url: string) => Promise<Blob> | undefined;
};

const OPEN_TIMEOUT_MS = 30_000;
const CONTENTS_TIMEOUT_MS = 3000;
const MAX_LABEL = 200;
const MAX_TOC = 2000;
const MAX_CSS = 400_000;

const flatten = (items: TocItem[]): TocItem[] => items.flatMap((item) => [item, ...flatten(item.subitems ?? [])]);

const after = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

/** The path of `address` inside the book, seen from one of its files. Null for the web. */
function pathInBook(address: string, from: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(address) && !address.startsWith("data:")) return null;
  if (address.startsWith("data:")) return address;
  const url = new URL(address, `http://book${from.startsWith("/") ? "" : "/"}${from}`);
  return url.pathname;
}

/** A stylesheet without the fonts and pictures it points to, which stay on the host's device. */
export function plainCss(css: string) {
  return css
    .replace(/@import[^;]*;/gi, "")
    .replace(/@font-face\s*\{[^}]*\}/gi, "")
    .replace(/url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/gi, "none");
}

/** Opens the file without showing it. Close it with `destroy`. */
export async function openEpub(data: ArrayBuffer): Promise<Book> {
  const { default: ePub } = await import("epubjs");
  const book = ePub(data.slice(0), { openAs: "binary" } as never) as Book;
  const failed = new Promise<never>((_, reject) => book.on("openFailed", () => reject(new Error("not an EPUB"))));
  if ((await Promise.race([book.opened, failed, after(OPEN_TIMEOUT_MS)])) === null) throw new Error("took too long");
  return book;
}

export async function readEpubForRoom(book: Book): Promise<RoomEpub> {
  const archive = book.archive as unknown as Archive;
  const files = (book.spine as unknown as { spineItems: Section[] }).spineItems;
  const navigation = (await Promise.race([book.loaded.navigation.catch(() => null), after(CONTENTS_TIMEOUT_MS)])) as {
    toc?: TocItem[];
  } | null;
  const entries = flatten(navigation?.toc ?? []).filter((item) => item.href && item.label?.trim());
  const fileOf = (href: string) => {
    try {
      return (book.spine.get(chapterFile(href)) as unknown as { index: number } | null)?.index;
    } catch {
      return undefined;
    }
  };

  const css: string[] = [];
  const known = new Map<string, number>();
  const addCss = (key: string, text: string) => {
    const plain = plainCss(text);
    if (css.reduce((sum, sheet) => sum + sheet.length, plain.length) > MAX_CSS) return null;
    known.set(key, css.push(plain) - 1);
    return css.length - 1;
  };
  const pictures: string[] = [];
  const numbers = new Map<string, number>();

  const sections: number[] = [];
  const sheets: number[][] = [];
  const pieces: BookPiece[] = [];
  const places = new Map<TocItem, number>();

  for (const [index, file] of files.entries()) {
    sections.push(0);
    sheets.push([]);
    let root: Element;
    try {
      const loaded = (await file.load(book.load.bind(book))) as Element | Document;
      root = "documentElement" in loaded && loaded.documentElement ? loaded.documentElement : (loaded as Element);
    } catch {
      // A file that doesn't load counts as empty, as in the reader.
      continue;
    }
    const doc = root.ownerDocument;
    // Pages about the edition aren't read, so the room doesn't get them.
    if (!file.linear || isClutterSection(doc, file.href)) {
      file.unload();
      continue;
    }
    const from = book.canonical(file.href);

    for (const sheet of Array.from(root.querySelectorAll("link[href], head style"))) {
      if (sheet.localName.toLowerCase() === "style") {
        const text = sheet.textContent ?? "";
        const at = known.get(text) ?? addCss(text, text);
        if (at !== null) sheets[index]!.push(at);
        continue;
      }
      const rel = (sheet.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
      const path = pathInBook(sheet.getAttribute("href") ?? "", from);
      if (!path || !rel.includes("stylesheet") || rel.includes("alternate")) continue;
      const at = known.get(path) ?? addCss(path, (await archive.getText(path)?.catch(() => "")) ?? "");
      if (at !== null) sheets[index]!.push(at);
    }

    const body = (doc.body ?? doc.querySelector("body") ?? root).cloneNode(true) as Element;
    for (const name of ["lang", "dir"]) {
      const value = root.getAttribute(name) ?? (name === "lang" ? root.getAttribute("xml:lang") : null);
      if (value && !body.hasAttribute(name)) body.setAttribute(name, value);
    }
    // Cloned into a document of its own, so cutting it leaves the open book alone.
    const own = doc.implementation.createDocument("http://www.w3.org/1999/xhtml", "html", null);
    const copy = own.adoptNode(body);
    own.documentElement.appendChild(copy);

    const blocks = findTextBlocks(copy);
    for (const item of entries) {
      if (fileOf(item.href) !== index) continue;
      const anchor = item.href.split("#")[1];
      const spot = anchor ? findAnchor(copy, anchor) : null;
      const block = spot ? blocks.findIndex((element) => element.contains(spot) || Boolean(spot.compareDocumentPosition(element) & 4)) : 0;
      places.set(item, block < 0 ? blocks.length : block);
    }

    const cut = cutChapter(copy, index, (address) => {
      const path = pathInBook(address, from);
      if (!path) return null;
      const number = numbers.get(path) ?? pictures.push(path) - 1;
      numbers.set(path, number);
      return number;
    });
    sections[index] = cut.reduce((count, piece) => Math.max(count, piece.block + piece.blocks.length), 0);
    pieces.push(...cut);
    file.unload();
  }

  let language: string | undefined;
  try {
    language = ((await book.loaded.metadata) as { language?: string } | undefined)?.language || undefined;
  } catch {
    // Without it, words are looked up as English.
  }
  const toc = entries.slice(0, MAX_TOC).flatMap((item) => {
    const block = places.get(item);
    const anchor = item.href.split("#")[1];
    return block === undefined
      ? []
      : [{ label: item.label.trim().slice(0, MAX_LABEL), section: fileOf(item.href)!, block, ...(anchor ? { anchor } : {}) }];
  });
  return { sections, pieces, css, sheets, toc, language, pictures };
}

function findAnchor(root: Element, anchor: string): Element | null {
  const names = [anchor];
  try {
    names.push(decodeURIComponent(anchor));
  } catch {
    // Not written as an address; only the name as it is.
  }
  return Array.from(root.querySelectorAll("[id]")).find((element) => names.includes(element.id)) ?? null;
}

/** One of the book's pictures, by the path `readEpubForRoom` found it at. */
export async function pictureFile(book: Book, path: string): Promise<Blob | null> {
  if (path.startsWith("data:")) return (await fetch(path)).blob();
  return (await (book.archive as unknown as Archive).getBlob(path)) ?? null;
}
