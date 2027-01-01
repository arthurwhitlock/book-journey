import { POPULAR_FREE_BOOKS } from "@/features/freeBooks/gutendex";
import { detectFormat, loadLibraryFile, saveLibraryFile, type StoredBook } from "./readerStorage";

/** A Project Gutenberg book by its number, from this device when it was read here before. */
export async function fetchFreeBook(gutenbergId: string): Promise<StoredBook> {
  const key = `free:${gutenbergId}`;
  const kept = await loadLibraryFile(key);
  if (kept) return kept;
  const response = await fetch(`/api/free-books/epub/${gutenbergId}`);
  if (!response.ok) throw new Error("download failed");
  const data = await response.arrayBuffer();
  if (detectFormat(data, "") !== "epub") throw new Error("not a book");
  const title = POPULAR_FREE_BOOKS.find((book) => String(book.id) === gutenbergId)?.title;
  const book: StoredBook = {
    key,
    name: title ?? `Project Gutenberg book ${gutenbergId}`,
    format: "epub",
    size: data.byteLength,
    data,
  };
  await saveLibraryFile(key, book);
  return book;
}
