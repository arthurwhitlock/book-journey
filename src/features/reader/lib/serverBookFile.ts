"use client";

import { listLibraryFileIds, loadLastBook, loadLibraryFile, saveLibraryFile, type StoredBook } from "./readerStorage";
import { type BookIdentity, downloadBook, sameBook } from "./roomBook";

type FileMeta = { name: string; size: number; format: "pdf" | "epub" };

/**
 * A My Books file: the copy on this device, else the one kept on the server (Free
 * books), which is then kept on this device too so the next open is instant.
 * Null when neither has it.
 */
export async function loadOrDownloadLibraryFile(
  bookId: string,
  server: { file?: FileMeta; hasServerFile?: boolean } | null | undefined,
  getServerUrl: () => Promise<string | null>,
): Promise<StoredBook | null> {
  const local = await loadLibraryFile(bookId);
  if (local) return local;
  if (!server?.hasServerFile || !server.file) return null;
  const url = await getServerUrl();
  if (!url) return null;
  const downloaded = await downloadBook(url, server.file);
  const stored: StoredBook = { ...downloaded, key: `library:${bookId}` };
  await saveLibraryFile(bookId, stored);
  return stored;
}

/**
 * This person's own copy of the book a room reads, when this device has its file: the last
 * book opened here, or the one on their shelves. `listBooks` is only asked when it isn't the
 * last one.
 */
export async function findOwnCopy(
  shared: BookIdentity,
  listBooks: () => Promise<readonly { id: string; file?: FileMeta }[]>,
): Promise<StoredBook | null> {
  const last = await loadLastBook();
  if (sameBook(last, shared)) return last;
  const here = new Set(await listLibraryFileIds());
  if (here.size === 0) return null;
  const book = (await listBooks()).find(({ id, file }) => here.has(id) && sameBook(file, shared));
  const stored = book ? await loadLibraryFile(book.id) : null;
  return sameBook(stored, shared) ? stored : null;
}
