// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { pictureSize } from "./pictureSize.ts";
import { coverNamedIn, gutenbergSource, isSharper, sharperCovers } from "./sharperCovers.ts";

test("Google Books thumbnails point at the large cover", () => {
  const [first, second] = sharperCovers(
    "https://books.google.com/books/content?id=abc_-1&printsec=frontcover&img=1&zoom=1&edge=curl&source=gbs_api",
  );
  assert.equal(first, "https://books.google.com/books/content?id=abc_-1&printsec=frontcover&img=1&zoom=0&source=gbs_api");
  assert.match(second, /frontcover\/abc_-1\?fife=w800-h1200$/);
});

test("Open Library, Amazon and Goodreads sizes come off", () => {
  assert.deepEqual(sharperCovers("https://covers.openlibrary.org/b/id/12-L.jpg"), ["https://covers.openlibrary.org/b/id/12.jpg"]);
  assert.equal(sharperCovers("https://covers.openlibrary.org/b/id/12-M.jpg")[1], "https://covers.openlibrary.org/b/id/12-L.jpg");
  assert.deepEqual(sharperCovers("https://m.media-amazon.com/images/I/81abc+d._SX98_.jpg"), [
    "https://m.media-amazon.com/images/I/81abc+d.jpg",
  ]);
  assert.deepEqual(sharperCovers("https://i.gr-assets.com/images/S/books/1474154022m/3.jpg"), [
    "https://i.gr-assets.com/images/S/books/1474154022l/3.jpg",
  ]);
});

test("other sites, and names that only look alike, are left as they are", () => {
  assert.deepEqual(sharperCovers("https://example.com/books/1m/cover._SX98_.jpg"), []);
  assert.deepEqual(sharperCovers("https://notmedia-amazon.com/a._SX98_.jpg"), []);
  assert.deepEqual(sharperCovers("nonsense"), []);
});

test("Gutenberg's full cover is read from the book's page, inside its own folder", () => {
  const source = gutenbergSource("https://www.gutenberg.org/cache/epub/1342/pg1342.cover.medium.jpg");
  assert.equal(source.page, "https://www.gutenberg.org/cache/epub/1342/pg1342-images.html");
  assert.equal(source.drawn, "https://www.gutenberg.org/cache/epub/1342/1342-cover.png");
  const page = source.page;
  assert.equal(
    coverNamedIn('<link href="images/i_cover.jpg" rel="icon" type="image/x-cover">', page),
    "https://www.gutenberg.org/cache/epub/1342/images/i_cover.jpg",
  );
  assert.equal(coverNamedIn('<img src="https://elsewhere.test/cover.jpg">', page), null);
  assert.equal(coverNamedIn('<img src="../99/images/cover.jpg">', page), null);
  assert.equal(gutenbergSource("https://www.gutenberg.org/cache/epub/1/pg2.cover.medium.jpg"), null);
});

test("a larger picture counts only when it is the same shape", () => {
  const jpeg = (width, height) => ({ type: "image/jpeg", size: { width, height } });
  assert.equal(isSharper(jpeg(128, 192), jpeg(800, 1200)), true);
  assert.equal(isSharper(jpeg(128, 192), jpeg(130, 195)), false);
  assert.equal(isSharper(jpeg(128, 192), jpeg(575, 750)), false);
  assert.equal(isSharper(jpeg(128, 167), { type: "image/png", size: { width: 575, height: 750 } }, true), false);
  assert.equal(isSharper(jpeg(128, 192), { type: "image/jpeg", size: null }), false);
});

test("picture sizes are read from the first bytes", () => {
  const png = new Uint8Array(32);
  new DataView(png.buffer).setUint32(16, 400);
  new DataView(png.buffer).setUint32(20, 600);
  assert.deepEqual(pictureSize(png, "image/png"), { width: 400, height: 600 });
  // SOI, a 4-byte APP0, then a baseline frame of 300 by 450
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 1, 194, 1, 44, 3, 0, 0, 0, 0]);
  assert.deepEqual(pictureSize(jpeg, "image/jpeg"), { width: 300, height: 450 });
  assert.equal(pictureSize(new Uint8Array(4), "image/webp"), null);
});
