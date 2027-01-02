// @vitest-environment jsdom
import JSZip from "jszip";
import { beforeAll, describe, expect, test, vi } from "vitest";

import { PAGE_LETTERS, pageAt, pageName } from "./bookPages";
import { letterAt, pointAt, readBookText } from "./bookText";
import { rangeOfLetter } from "./passage";
import { openEpub } from "./readForRoom";
import { sampleEpub } from "./testing/sampleEpub";

const PAGE_LIST = (items: string) => `<nav epub:type="page-list"><ol>${items}</ol></nav>`;

/** The sample book with its files changed by `edit`. */
async function edited(edit: (name: string, text: string) => string) {
  const zip = await JSZip.loadAsync(await sampleEpub());
  for (const name of Object.keys(zip.files).filter((item) => /\.(xhtml|opf)$/.test(item))) {
    zip.file(name, edit(name, await zip.file(name)!.async("string")));
  }
  return openEpub(await zip.generateAsync({ type: "arraybuffer" }));
}

beforeAll(() => {
  // epub.js makes addresses for the pictures as it opens a book; jsdom has none.
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
  // jsdom answers a list of selectors one after another; browsers go by the page.
  const find = Element.prototype.querySelectorAll;
  Element.prototype.querySelectorAll = function (selector: string) {
    return Array.from(find.call(this, selector)).sort((a, b) =>
      a.compareDocumentPosition(b) & 4 ? -1 : 1,
    ) as unknown as NodeListOf<Element>;
  };
});

describe("the pages of a whole book", () => {
  test("without printed numbers, pages are made of the text", async () => {
    const text = (await readBookText(await openEpub(await sampleEpub()), () => false))!;
    expect(text.pages.labels).toBeNull();
    expect(text.pages.starts.length).toBe(Math.round(text.pages.letters / PAGE_LETTERS));
    // The cover and the imprint have no text to read.
    expect(text.begins[0]).toEqual([0]);
    expect(text.begins[1]).toEqual([0]);
  });

  test("a place turns into letters and back", async () => {
    const text = (await readBookText(await openEpub(await sampleEpub()), () => false))!;
    for (const point of [
      { section: 2, block: 0, letter: 0 },
      { section: 2, block: 30, letter: 17 },
      { section: 3, block: 1, letter: 4000 },
      { section: 5, block: 0, letter: 2500 },
    ]) {
      expect(pointAt(text, letterAt(text, point))).toEqual(point);
    }
    expect(pointAt(text, text.pages.letters + 99).section).toBe(5);
  });

  test("a page list in the contents file gives the printed numbers", async () => {
    // Every third paragraph of the long file starts a printed page, from page 7 on.
    const item = (href: string, label: number) => `<li><a href="text/${href}">${label}</a></li>`;
    const list = Array.from({ length: 18 }, (_, index) => item(`one.xhtml#pg${index * 3}`, index + 7)).join("");
    let paragraph = -1;
    const book = await edited((name, source) => {
      if (name.endsWith("nav.xhtml")) {
        return source.replace("</body>", `${PAGE_LIST(list + item("long.xhtml#c3", 25) + item("poem.xhtml", 26))}</body>`);
      }
      return name.endsWith("one.xhtml") ? source.replace(/<p>/g, () => `<p id="pg${(paragraph += 1)}">`) : source;
    });
    const text = (await readBookText(book, () => false))!;
    expect(text.pages.labels?.filter(Boolean)).toEqual(Array.from({ length: 20 }, (_, index) => String(index + 7)));
    expect(pageName(text.pages, pageAt(text.pages, letterAt(text, { section: 3, block: 0, letter: 0 })))).toBe("Page 25 of 26");
  });

  test("page breaks inside the chapters do the same when there is no list", async () => {
    let number = 0;
    const book = await edited((name, source) =>
      /one|long|poem/.test(name)
        ? source.replace(/<p>/g, (tag, at) => (at % 5 === 0 ? `<p><span epub:type="pagebreak" title="${(number += 1)}"/>` : tag))
        : source,
    );
    const text = (await readBookText(book, () => false))!;
    expect(number).toBeGreaterThan(5);
    expect(text.pages.labels?.at(-1)).toBe(String(number));
  });

  test("lines of a table of contents are not text to read", async () => {
    const plain = (await readBookText(await openEpub(await sampleEpub()), () => false))!;
    const lines = Array.from({ length: 40 }, (_, i) => `<p><a href="long.xhtml">A chapter with a long name, number ${i}</a></p>`).join("");
    const book = await edited((name, source) => (name.endsWith("one.xhtml") ? source.replace("<section", `${lines}<section`) : source));
    const text = (await readBookText(book, () => false))!;
    expect(text.pages.letters).toBe(plain.pages.letters);
    expect(pointAt(text, 0)).toEqual({ section: 2, block: 40, letter: 0 });
  });

  test("closing the book stops the reading", async () => {
    expect(await readBookText(await openEpub(await sampleEpub()), () => true)).toBeNull();
  });
});

test("a page that begins at a heading's line break opens at its first letter", () => {
  document.body.innerHTML = "<h2>\n\n<br/>CHAPTER XXXIV.</h2><p>It was late.</p>";
  const heading = document.querySelector("h2")!;
  const range = rangeOfLetter(heading, 0)!;
  expect(range.toString()).toBe("C");
  // Further on, the letter itself.
  expect(rangeOfLetter(document.querySelector("p")!, 7)!.toString()).toBe("l");
});
