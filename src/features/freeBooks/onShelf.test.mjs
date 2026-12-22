import assert from "node:assert/strict";
import { test } from "node:test";

import { shelfFinder } from "./onShelf.ts";

const book = (fields) => ({ id: "row", keys: [], title: "", hasFile: true, ...fields });
const emma = { id: 158, title: "Emma", authors: ["Jane Austen"] };

test("finds a book added from Free books by its number, renamed or spelled differently", () => {
  const row = book({ id: "a", gutenbergId: 84, keys: ["my monster book|m. shelley"] });
  const find = shelfFinder([row]);
  assert.equal(find({ id: 84, title: "Frankenstein; Or, The Modern Prometheus", authors: ["Mary Wollstonecraft Shelley"] }), row);
  assert.equal(find({ id: 84, title: "Frankenstein", authors: [] }), row);
  assert.equal(find(emma), null);
});

test("finds a book added by hand by its title and author, in any case", () => {
  const row = book({ id: "b", keys: ["emma|jane austen"], hasFile: false });
  assert.equal(shelfFinder([row])({ ...emma, title: " EMMA " }), row);
  // The same title by someone else is another book.
  assert.equal(shelfFinder([row])({ ...emma, authors: ["Alexander McCall Smith"] }), null);
});

test("a book's own title wins over one another book had before it was renamed", () => {
  const renamed = book({ id: "old", keys: ["highbury|jane austen", "emma|jane austen"] });
  const own = book({ id: "own", keys: ["emma|jane austen"] });
  assert.equal(shelfFinder([renamed, own])(emma), own);
  assert.equal(shelfFinder([renamed])(emma), renamed);
});
