import { detectFormat, type StoredBook } from "./readerStorage";

/** A book as a session names it: enough to tell whether two files are the same book. */
export type BookIdentity = Pick<StoredBook, "name" | "size" | "format">;

export function sameBook(a: BookIdentity | null | undefined, b: BookIdentity | null | undefined) {
  return Boolean(a && b && a.name === b.name && a.size === b.size && a.format === b.format);
}

export function bookId(book: BookIdentity) {
  return `${book.format}:${book.size}:${book.name}`;
}

/** Download a book's file: a Free book's, which the server keeps. Throws when it can't be fetched or isn't a book. */
export async function downloadBook(url: string, shared: BookIdentity): Promise<StoredBook> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("download failed");
  const data = await response.arrayBuffer();
  const format = detectFormat(data, `${shared.name}.${shared.format}`);
  if (!format) throw new Error("not a book");
  return { key: `room:${bookId(shared)}`, name: shared.name, format, size: shared.size, data };
}
