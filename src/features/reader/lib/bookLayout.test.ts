// @vitest-environment jsdom
import { describe, expect, test } from "vitest";

import { fitChapter } from "./bookLayout";

const PAGE_CSS = ".figleft { float: left; margin-left: 0 } .drop { float: left; width: 2em }";

/** A chapter after it was made to fit the reader's pages. */
async function fitted(body: string) {
  const source = `<html><head><style>${PAGE_CSS}</style></head><body>${body}</body></html>`;
  return new DOMParser().parseFromString(await fitChapter(source, async () => null), "text/html");
}

describe("pictures in a book", () => {
  test("a picture beside the words stands on its own line, with its caption", async () => {
    const doc = await fitted(
      '<p>Before.</p><div id="a" class="figleft" style="width: 257px"><img src="a.jpg"><p>The Apothecary came</p></div><p>After.</p>',
    );
    const box = doc.getElementById("a")!;
    expect(box.getAttribute("data-bj-loose")).toBe("alone");
    expect(box.getAttribute("style")).toContain("max-width: 100%");
    expect(doc.body.textContent).toBe("Before.The Apothecary cameAfter.");
  });

  test("its width may stand on the picture itself", async () => {
    const doc = await fitted('<img id="a" class="figleft" width="300" src="a.jpg"><p>After.</p>');
    expect(doc.getElementById("a")!.getAttribute("data-bj-loose")).toBe("alone");
  });

  test("an initial, a small ornament and a column of text stay where they are", async () => {
    const doc = await fitted(
      `<span class="drop">A</span><div class="figleft" style="width: 60px"><img src="a.jpg"></div>
       <div class="figleft" style="width: 400px"><img src="b.jpg"><p>${"Words in a column. ".repeat(30)}</p></div>`,
    );
    expect(doc.querySelector("[data-bj-loose]")).toBeNull();
  });

  test("a wide picture without a caption fits the page, an empty box keeps its size", async () => {
    const doc = await fitted(
      '<div id="a" style="width: 550px"><img src="a.jpg"></div><div id="b" style="width: 550px"></div>',
    );
    expect(doc.getElementById("a")!.getAttribute("style")).toBe("max-width: 100%; width: 550px");
    expect(doc.getElementById("b")!.getAttribute("style")).toBe("width: 550px");
  });
});
