// @vitest-environment jsdom
import { beforeAll, describe, expect, test, vi } from "vitest";

import { PIECE_WORDS } from "./cutBook";
import { blockText, findTextBlocks, flatText, partFrom, type FocusPassage, partialWords } from "./passage";
import { openEpub, type RoomEpub, readEpubForRoom } from "./readForRoom";
import { buildRoomEpub, type RoomEpubPages } from "./roomPages";
import { sampleEpub } from "./testing/sampleEpub";

type Loaded = { blocks: Element[]; root: Element };

async function chapters(data: ArrayBuffer): Promise<{ files: Loaded[]; linear: boolean[] }> {
  const book = await openEpub(data);
  const items = (book.spine as unknown as { spineItems: { linear: boolean; load: (r: unknown) => Promise<Element> }[] })
    .spineItems;
  const files: Loaded[] = [];
  for (const item of items) {
    const root = await item.load(book.load.bind(book));
    files.push({ root, blocks: findTextBlocks(root.ownerDocument.body ?? root.querySelector("body")) });
  }
  return { files, linear: items.map((item) => item.linear) };
}

function textOf(blocks: Element[], part: FocusPassage) {
  return blocks.slice(part.start, part.end + 1).map((block, offset) => {
    const shared = partialWords(part, part.start + offset);
    return shared ? blockText(block, shared.from, shared.to) : blockText(block);
  });
}

let whole: Loaded[];
let read: RoomEpub;

/** jsdom answers a list of selectors ("p, h2") one selector after another; browsers go by the page. */
function inPageOrder() {
  const find = Element.prototype.querySelectorAll;
  Element.prototype.querySelectorAll = function (selector: string) {
    const found = Array.from(find.call(this, selector));
    return found.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)) as unknown as NodeListOf<Element>;
  };
}

beforeAll(async () => {
  inPageOrder();
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
  vi.stubGlobal("fetch", async () => new Response(new Uint8Array([1]), { headers: { "content-type": "image/png" } }));
  const data = await sampleEpub();
  whole = (await chapters(data)).files;
  read = await readEpubForRoom(await openEpub(data));
});

/** What the server would hand out for these pieces. */
function pagesOf(from: number, to: number): RoomEpubPages {
  const pieces = read.pieces.map((piece, index) => ({ ...piece, index })).slice(from, to + 1);
  return {
    roomBookId: "book" as never,
    format: "epub",
    from,
    to,
    pieces: pieces.map(({ blocks, pictures, ...piece }) => ({
      ...piece,
      count: blocks.length,
      headings: blocks.flatMap((block, offset) => (block.heading ? [piece.block + offset] : [])),
    })),
    pictures: [...new Set(pieces.flatMap((piece) => piece.pictures))].map((number) => ({ number, url: "https://x/p" })),
  };
}

const look = () => ({ pageCount: 0, sections: read.sections.length, css: read.css, sheets: read.sheets, toc: read.toc, language: read.language });
const build = (from: number, to: number) => buildRoomEpub({ title: "Sample", look: look() }, pagesOf(from, to));

describe("cutting a book up for the room", () => {
  test("counts the paragraphs the reader counts, without the imprint", () => {
    expect(read.sections).toEqual(whole.map(({ blocks }, index) => (index === 1 ? 0 : blocks.length)));
    expect(JSON.stringify(read.pieces)).not.toContain("Printed by nobody");
  });

  test("every piece is short, also where the book has one long paragraph or none", () => {
    for (const piece of read.pieces) {
      const words = piece.blocks.map((block) => block.text).join(" ").split(/\s+/).length;
      expect(words).toBeLessThan(PIECE_WORDS * 2);
    }
    expect(read.pieces.filter((piece) => piece.section === 3).length).toBeGreaterThan(4);
    expect(read.pieces.filter((piece) => piece.section === 5).length).toBeGreaterThan(2);
  });

  test("no piece has an address of a file in the book, and the styles have no fonts", () => {
    const all = JSON.stringify([read.pieces.map((piece) => piece.html), read.css]);
    expect(all).not.toMatch(/\.png|\.otf|url\(|font-face/);
    expect(read.pictures).toEqual(["/OEBPS/img/cover.png", "/OEBPS/img/plate.png"]);
  });

  test("all the pieces together are the book", async () => {
    const { files } = await chapters(await build(0, read.pieces.length - 1));
    whole.forEach(({ blocks }, index) => {
      if (index === 1) return;
      expect(files[index]!.blocks.map(flatText)).toEqual(blocks.map(flatText));
    });
    // Elements that a cut went through are one again.
    expect(files[2]!.root.querySelectorAll("section").length).toBe(2);
    expect(files[3]!.root.querySelectorAll("em").length).toBe(1);
    expect(files[2]!.root.querySelector("blockquote em")?.textContent).toBe("quietly");
  });

  test("in any window the part reads as it does in the whole book, and nothing else is there", async () => {
    const WORDS = 100;
    let checked = 0;
    for (let from = 0; from < read.pieces.length; from += 2) {
      const to = Math.min(read.pieces.length - 1, from + 4);
      const { files, linear } = await chapters(await build(from, to));
      const pieces = read.pieces.slice(from, to + 1);
      expect(linear).toEqual(read.sections.map((_, index) => pieces.some((piece) => piece.section === index)));

      const middle = read.pieces[Math.min(from + 2, to)]!;
      const part = partFrom(
        whole[middle.section]!.blocks,
        { section: middle.section, start: middle.block, end: middle.block, startWord: middle.word || undefined },
        WORDS,
      );
      if (middle.blocks.length > 0) {
        expect(textOf(files[middle.section]!.blocks, part!)).toEqual(textOf(whole[middle.section]!.blocks, part!));
        checked += 1;
      }

      const shown = files.map(({ root }) => root.textContent).join(" ");
      read.pieces.forEach((piece, index) => {
        const words = piece.blocks.flatMap((block) => block.text.match(/[\w]+-[a-h][\w]*\d/g) ?? []);
        if (words.length === 0) return;
        const there = words.filter((word) => new RegExp(`${word}\\b`).test(shown)).length;
        expect(there).toBe(index >= from && index <= to ? words.length : 0);
      });
    }
    expect(checked).toBeGreaterThan(5);
  });

  test("the contents name the chapter the pages are in, and none further on", async () => {
    const second = read.toc.find((entry) => entry.label === "II")!;
    const at = read.pieces.findIndex((piece) => piece.section === 2 && piece.block > second.block);
    const inside = await openEpub(await build(at, at + 1));
    const names = (await inside.loaded.navigation).toc.map((item) => item.href);
    expect(names.slice(0, 2)).toEqual(["s2.xhtml", "s2.xhtml"]);

    const begin = await openEpub(await build(1, 1));
    const first = (await begin.loaded.navigation).toc.map((item) => item.href);
    expect(first).toEqual(["s2.xhtml#c1", "s3.xhtml"]);
  });
});
