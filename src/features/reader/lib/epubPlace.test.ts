// @vitest-environment jsdom
import type { EpubCFI, Rendition } from "epubjs";
import { expect, test } from "vitest";

import { EpubPlace, type RelocatedLocation } from "./epubPlace";

// Places are plain numbers here: "12" is the twelfth letter.
const cfis = { compare: (a: string, b: string) => Math.sign(Number(a) - Number(b)) } as unknown as EpubCFI;
const page = (start: number): RelocatedLocation => ({
  start: { cfi: String(start), href: "one.xhtml" },
  end: { cfi: String(start + 9) },
});

function open() {
  const shown: string[] = [];
  let report = () => {};
  const rendition = {
    location: page(0),
    once: (_name: string, run: () => void) => (report = run),
    display: async (target: string) => {
      shown.push(target);
      rendition.location = page(Number(target));
      report();
    },
  };
  return { rendition, shown, place: new EpubPlace(rendition as unknown as Rendition, cfis, null) };
}

test("pictures that come late don't move the reader", async () => {
  const { place, shown } = open();
  place.reported(page(40));
  let arrive = () => {};
  const waiting = place.waitFor(new Promise<void>((resolve) => (arrive = resolve)));
  // The pictures push the words on; epub.js reports the page that is now on screen.
  expect(place.reported(page(20))).toBe("40");
  arrive();
  await waiting;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(shown).toEqual(["40"]);
});

test("a page turned before the pictures are there counts", () => {
  const { place } = open();
  place.reported(page(40));
  void place.waitFor(new Promise(() => {}));
  place.turned();
  expect(place.reported(page(50))).toBe("50");
});
