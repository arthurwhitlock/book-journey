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
/** Space between two books showing their spines, and between two showing their covers. */
const SPINE_GAP = 0.01;
const COVER_GAP = 0.06;
/** A book's width for its height; most covers are close to two by three. */
export const BOOK_SHAPE = 2 / 3;
/** However many books there are, this many (the first shelf) always show their covers. */
const MIN_FACING = 8;

export type SizedBook = { id: string; kind: "book" | "create" | "extra"; seed: number; lowShelf?: boolean };

/** A book's size. One that shows its cover is a little taller, to fill its shelf. */
export function bookSize(item: Pick<SizedBook, "kind" | "seed">, facing = false) {
  const thickness = item.kind === "create" ? 0.1 : 0.07 + (item.seed % 5) * 0.008;
  const height = facing
    ? 0.555 - (item.seed % 3) * 0.008
    : item.kind === "create"
      ? 0.46
      : 0.5 - (item.seed % 4) * 0.022;
  return { thickness, height, width: height * BOOK_SHAPE };
}

export type ShelfPlace = {
  shelf: ShelfId;
  row: number;
  x: number;
  thickness: number;
  height: number;
  width: number;
  /** The cover faces the room; otherwise the spine does. */
  facing: boolean;
};

const ROWS: { shelf: ShelfId; row: number }[] = [
  ...CASE_ROWS.mine.map((row) => ({ shelf: "mine" as const, row })),
  ...CASE_ROWS.join.map((row) => ({ shelf: "join" as const, row })),
];

/** Fills the shelves in order; the first `facing` items show their covers. */
function fillRows(items: SizedBook[], rows: { shelf: ShelfId; row: number }[], facing: number) {
  const places = new Map<string, ShelfPlace>();
  let rowIndex = 0;
  let x = ROW_START;
  for (const [index, item] of items.entries()) {
    const faces = index < facing;
    const size = bookSize(item, faces);
    const across = faces ? size.width : size.thickness;
    if (x + across > ROW_END) {
      rowIndex += 1;
      x = ROW_START;
    }
    const row = rows[rowIndex];
    if (!row) break;
    places.set(item.id, { ...row, x: x + across / 2, ...size, facing: faces });
    x += across + (faces ? COVER_GAP : SPINE_GAP);
  }
  return places;
}

/**
 * Books go left to right along the shelves of the left case, then the right case, with
 * their covers to the room. When they would not all fit that way, the last ones stand
 * with their spines out, as many as it takes. Low-shelf extras sit on the left case's
 * bottom shelf. Books past the last shelf are left out.
 */
export function placeBooks(items: SizedBook[]): Map<string, ShelfPlace> {
  const main = items.filter((b) => !b.lowShelf);
  const low = items.filter((b) => b.lowShelf);
  let facing = main.length;
  let places = fillRows(main, ROWS, facing);
  if (places.size < main.length) {
    // Never more covers than fit on the shelves by themselves.
    facing = places.size;
    do {
      facing -= 1;
      places = fillRows(main, ROWS, facing);
    } while (places.size < main.length && facing > MIN_FACING);
  }
  for (const [id, place] of fillRows(low, [{ shelf: "mine", row: LOW_ROW }], low.length)) places.set(id, place);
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
