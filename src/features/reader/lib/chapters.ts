import type { Book, Contents, Rendition } from "epubjs";

import type { RelocatedLocation } from "./epubPlace";

/** An entry of the book's contents, as far as finding it goes. */
type Entry = { label: string; href: string };

/** "28" or "XII": a name that is only a number. */
export const isBareNumber = (label: string) => /^(\d{1,3}|[IVXLC]{1,8})\.?$/.test(label.trim());

/** The name to show on its own, away from the list: "Chapter 28" for a chapter named "28". */
export function chapterName(label: string) {
  const name = label.trim();
  if (isBareNumber(name)) return `Chapter ${name.replace(/\.$/, "")}`;
  // Scanned books put the words of the picture over a chapter in front of its number:
  // "Delighted to see their dear friend again. CHAPTER XVII."
  const number = /[.!?”"’)]\s+((?:chapter|letter|book|part)\s+(?:\d{1,3}|[ivxlc]{1,8}))\.?$/i.exec(name);
  return number ? number[1]! : name;
}

export const chapterFile = (href?: string) => href?.split("#")[0] ?? "";

/**
 * Which entry of the list is on screen: the entry itself, or else the first one in the
 * same file. When two entries open the same spot ("Part One", "Chapter 1"), the last one
 * is meant. -1 when no chapter is on screen yet.
 */
export function findChapterIndex(chapters: readonly Entry[], href?: string) {
  if (!href) return -1;
  for (let index = chapters.length - 1; index >= 0; index -= 1) {
    if (chapters[index]!.href === href) return index;
  }
  return chapters.findIndex((chapter) => chapterFile(chapter.href) === chapterFile(href));
}

/** The entry before (-1) or after (1) the current one that opens another spot, or -1. */
export function stepChapter(chapters: readonly Entry[], current: number, direction: -1 | 1) {
  let index = current + direction;
  while (index >= 0 && index < chapters.length) {
    if (chapters[index]!.href !== chapters[current]?.href) return index;
    index += direction;
  }
  return -1;
}

/** Without case and accents, so "sekil" finds "Şekil". */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .trim();

/** How well a chapter fits what was typed: its number first, then words in its name. */
export function chapterScore(label: string, number: number, search: string) {
  const wanted = plain(search);
  if (!wanted) return 1;
  if (wanted === String(number)) return 1;
  const name = plain(label);
  if (name.startsWith(wanted)) return 0.8;
  return name.includes(wanted) ? 0.5 : 0;
}

/**
 * The name of the chapter that each paragraph of a file belongs to. `entries` are the ones
 * that open this file, and `open` is the chapter that was still going on when it starts.
 */
export function chaptersOfBlocks(blocks: readonly Element[], entries: readonly Entry[], open: string): string[] {
  const doc = blocks[0]?.ownerDocument;
  const headings = entries.map(({ label, href }) => {
    const id = href.split("#")[1];
    return { name: chapterName(label), element: id ? (doc?.getElementById(id) ?? null) : null };
  });
  let current = open;
  let next = 0;
  return blocks.map((block) => {
    for (; next < headings.length; next += 1) {
      const { name, element } = headings[next]!;
      // The heading comes after this paragraph.
      if (element && !block.contains(element) && block.compareDocumentPosition(element) & 4) break;
      current = name;
    }
    return current;
  });
}

/**
 * The entry of the book's contents that the page on screen belongs to. Several chapters
 * can share one file, and one chapter can fill several files, so the file's name alone
 * isn't enough. A heading anywhere on the page counts as reached.
 *
 * `wanted` is the entry the reader just picked. It stays the current one while its heading
 * is on the page, also when the next heading ("Chapter 1" under "Part One") is there too.
 */
export function chapterOnPage<T extends Entry>(
  book: Book,
  rendition: Rendition,
  location: RelocatedLocation,
  toc: readonly T[],
  wanted?: string | null,
): T | undefined {
  const sectionOf = (item: T) => {
    try {
      return book.spine.get(chapterFile(item.href))?.index;
    } catch {
      return undefined;
    }
  };
  const inFile = (item: T) => {
    const file = chapterFile(item.href);
    return file !== "" && location.start.href.endsWith(file);
  };
  const here = toc.filter(inFile);
  const section = location.start.index;
  const before = () => {
    if (here.length > 0) return toc[toc.indexOf(here[0]!) - 1];
    if (section === undefined) return undefined;
    let last: T | undefined;
    for (const item of toc) {
      const index = sectionOf(item);
      if (index !== undefined && index < section) last = item;
    }
    return last;
  };
  if (here.length === 0) return before();

  try {
    const list = rendition.getContents() as unknown as Contents[];
    const doc = (Array.isArray(list) ? list : [list]).find((item) => item?.sectionIndex === section)?.document;
    const from = rendition.getRange(location.start.cfi);
    // A page pair can end in the next file; then this file is on screen to its end.
    const to =
      location.end?.cfi && location.end.index === section ? rendition.getRange(location.end.cfi) : null;
    if (!doc || !from) return here[0];

    let current: T | undefined;
    for (const item of here) {
      const id = item.href.split("#")[1];
      const heading =
        (id ? (doc.getElementById(id) ?? doc.getElementById(decodeURIComponent(id))) : null) ?? doc.body;
      // Not reached yet.
      if (to && heading !== doc.body && to.comparePoint(heading, 0) > 0) continue;
      if (item.href === wanted) {
        // On this page when no words stand between the heading and the page's start.
        const gap = doc.createRange();
        gap.setStart(heading, 0);
        gap.setEnd(from.startContainer, from.startOffset);
        if (gap.toString().trim() === "") return item;
      }
      current = item;
    }
    return current ?? before();
  } catch {
    return here[0];
  }
}
