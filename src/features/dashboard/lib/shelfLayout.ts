/**
 * Where books stand, without three.js, so the page can tell which bookcase a book
 * is on before the 3D room has loaded.
 */

export type ShelfId = "mine" | "join";

export const CASE_W = 3.6;
/** Shelf rows from the top, for each bookcase; row numbers count up from the floor. */
export const CASE_ROWS: Record<ShelfId, number[]> = { mine: [3, 2], join: [3, 2, 1] };
/** The low shelf on the left case: tips and support. */
export const LOW_ROW = 1;
const ROW_START = -CASE_W / 2 + 0.08;
const ROW_END = CASE_W / 2 - 0.08;
const GAP = 0.01;

export type SizedBook = { id: string; kind: "book" | "create" | "extra"; seed: number; lowShelf?: boolean };

export function bookSize(item: Pick<SizedBook, "kind" | "seed">) {
  const thickness = item.kind === "create" ? 0.1 : 0.07 + (item.seed % 5) * 0.008;
  const height = item.kind === "create" ? 0.46 : 0.5 - (item.seed % 4) * 0.022;
  return { thickness, height };
}

export type ShelfPlace = { shelf: ShelfId; row: number; x: number; thickness: number; height: number };

/**
 * Books go left to right along the shelves of the left case, then the right case.
 * Low-shelf extras sit on the left case's bottom shelf. Books past the last shelf
 * are left out.
 */
export function placeBooks(items: SizedBook[]): Map<string, ShelfPlace> {
  const places = new Map<string, ShelfPlace>();
  const rows: { shelf: ShelfId; row: number }[] = [
    ...CASE_ROWS.mine.map((row) => ({ shelf: "mine" as const, row })),
    ...CASE_ROWS.join.map((row) => ({ shelf: "join" as const, row })),
  ];
  let rowIndex = 0;
  let x = ROW_START;
  for (const item of items.filter((b) => !b.lowShelf)) {
    const { thickness, height } = bookSize(item);
    if (x + thickness > ROW_END) {
      rowIndex += 1;
      x = ROW_START;
    }
    const row = rows[rowIndex];
    if (!row) break;
    places.set(item.id, { ...row, x: x + thickness / 2, thickness, height });
    x += thickness + GAP;
  }
  x = ROW_START;
  for (const item of items.filter((b) => b.lowShelf)) {
    const { thickness, height } = bookSize(item);
    if (x + thickness > ROW_END) break;
    places.set(item.id, { shelf: "mine", row: LOW_ROW, x: x + thickness / 2, thickness, height });
    x += thickness + GAP;
  }
  return places;
}

/** The blank notebook that adds a book; it stands before the first book. */
export const ADD_ITEM = { id: "create:add", kind: "create", seed: 1 } as const satisfies SizedBook;

function hashSeed(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

export const BOOK_PREFIX = "book:";

/** How one of the viewer's books stands on the shelves, from its key. */
export function shelfItemOf(bookKey: string) {
  return { id: `${BOOK_PREFIX}${bookKey}`, kind: "book", seed: hashSeed(bookKey) } as const satisfies SizedBook;
}

/**
 * The same split without the room: the books on the My Books case, and the ones on the
 * More books case. Books past the last shelf, which the room leaves out, are in `more`.
 */
export function splitShelves<T extends { key: string }>(books: T[]): { mine: T[]; more: T[] } {
  const places = placeBooks([ADD_ITEM, ...books.map((book) => shelfItemOf(book.key))]);
  const mine: T[] = [];
  const more: T[] = [];
  for (const book of books) {
    (places.get(shelfItemOf(book.key).id)?.shelf === "mine" ? mine : more).push(book);
  }
  return { mine, more };
}
