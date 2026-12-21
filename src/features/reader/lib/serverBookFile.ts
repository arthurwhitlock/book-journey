"use client";

import { loadLibraryFile, saveLibraryFile, type StoredBook } from "./readerStorage";
import { downloadRoomBook } from "./roomBook";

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
  const downloaded = await downloadRoomBook(url, server.file);
  const stored: StoredBook = { ...downloaded, key: `library:${bookId}` };
  await saveLibraryFile(bookId, stored);
  return stored;
}
