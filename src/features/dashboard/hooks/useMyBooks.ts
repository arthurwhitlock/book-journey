"use client";

import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { userErrorMessage } from "@/lib/errorMessage";
import {
  bookKeyFor,
  detectFormat,
  listLibraryFileIds,
  MAX_BOOK_BYTES,
  removeLibraryFile,
  saveLibraryFile,
} from "@/features/reader/lib/readerStorage";
import { buildSessionInviteUrl, buildSoloReadPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import type { BookSeed } from "@/features/sessions/lib/bookSeed";
import { collectMyBooks, collectSessions, sharedRoomOf, type MyBook } from "../lib/myBooks";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export type BookDetails = { title: string; authorName: string; coverUrl: string; synopsis: string };

export function seedOf(book: MyBook): BookSeed {
  return {
    bookTitle: book.title,
    authorName: book.authorName,
    bookCoverUrl: book.coverUrl,
    synopsis: book.synopsis,
  };
}

/**
 * My Books and what you can do with them, the same for Shelf view and List view.
 * Sounds, the notebook and dialogs belong to the view that calls it.
 */
export function useMyBooks() {
  const router = useRouter();
  const mine = useQuery(api.sessions.listMySessionsServer);
  const joined = useQuery(api.sessions.listJoinedSessionsServer);
  const live = useQuery(api.sessions.listPublicSessionsServer);
  const library = useQuery(api.books.listMyBooksServer);
  const addBook = useMutation(api.books.addBookServer);
  const removeBook = useMutation(api.books.removeBookServer);
  const setBookFile = useMutation(api.books.setBookFileServer);
  const updateBook = useMutation(api.books.updateBookServer);
  /** Which books have their file on this device. */
  const [localFiles, setLocalFiles] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    void listLibraryFileIds().then((ids) => setLocalFiles(new Set(ids)));
  }, []);

  const sessions = useMemo(() => collectSessions(mine, joined, live), [mine, joined, live]);
  const myBooks = useMemo(() => collectMyBooks(library, mine, joined, sessions), [library, mine, joined, sessions]);
  const loading = mine === undefined || joined === undefined || live === undefined || library === undefined;

  /** Notes that a book's file is kept on this device now. */
  const markLocalFile = useCallback((libraryId: string) => {
    setLocalFiles((prev) => (prev.has(libraryId) ? prev : new Set(prev).add(libraryId)));
  }, []);

  /** The book's own file can be opened here: kept on this device, or on the server. */
  const hasFile = useCallback(
    (book: MyBook) => Boolean(book.libraryId && (localFiles.has(book.libraryId) || book.hasServerFile)),
    [localFiles],
  );

  /** Makes sure the book has its own row in My Books, so a file can be kept with it. */
  const ensureLibraryRow = useCallback(
    async (book: MyBook, file?: { name: string; size: number; format: "epub" | "pdf" }) => {
      if (book.libraryId && !file) return book.libraryId;
      return (await addBook({
        title: book.title,
        authorName: book.authorName,
        coverUrl: book.coverUrl,
        synopsis: book.synopsis,
        file,
      })) as string;
    },
    [addBook],
  );

  /** Opens the reader with the book; `hostView` shows it as a session's host would see it. */
  const readAlone = useCallback(
    (book: MyBook, { hostView = false }: { hostView?: boolean } = {}) => {
      const view = hostView ? "&view=host" : "";
      if (book.libraryId && hasFile(book)) {
        router.push(`/read?book=${encodeURIComponent(book.libraryId)}${view}`);
        return;
      }
      const room = sharedRoomOf(book);
      if (room) {
        router.push(`${buildSoloReadPathFromSessionId(room.id)}${view}`);
        return;
      }
      void ensureLibraryRow(book)
        .then((id) => router.push(`/read?book=${encodeURIComponent(id)}${view}`))
        .catch(() => toast.error("The book couldn't be opened."));
    },
    [ensureLibraryRow, hasFile, router],
  );

  const addFile = useCallback(
    async (book: MyBook, picked: File) => {
      if (picked.size > MAX_BOOK_BYTES) {
        toast.error("That file is over 100 MB.");
        return;
      }
      try {
        const data = await picked.arrayBuffer();
        const format = detectFormat(data, picked.name);
        if (!format) {
          toast.error("Pick an EPUB or a PDF.");
          return;
        }
        const id = await ensureLibraryRow(book, { name: picked.name, size: picked.size, format });
        const kept = await saveLibraryFile(id, { key: bookKeyFor(picked), name: picked.name, size: picked.size, format, data });
        if (!kept) {
          await setBookFile({ bookId: id as Id<"books">, file: undefined }).catch(() => {});
          toast.error("This browser couldn't keep the file.");
          return;
        }
        markLocalFile(id);
        toast.success(`The file is with “${book.title}” on this device`);
      } catch {
        toast.error("That file couldn't be added.");
      }
    },
    [ensureLibraryRow, markLocalFile, setBookFile],
  );

  /** Saves a book's details; resolves to its key, which a new title or author changes, or null. */
  const saveDetails = useCallback(
    async (book: MyBook, details: BookDetails): Promise<string | null> => {
      try {
        const id = await ensureLibraryRow(book);
        const saved = await updateBook({
          bookId: id as Id<"books">,
          title: details.title,
          authorName: details.authorName,
          coverUrl: details.coverUrl,
          synopsis: details.synopsis,
        });
        toast.success(`“${details.title.trim()}” is updated`);
        return saved.key;
      } catch (error) {
        toast.error(userErrorMessage(error, "The book couldn't be saved. Please try again."));
        return null;
      }
    },
    [ensureLibraryRow, updateBook],
  );

  const deleteBook = useCallback(
    (book: MyBook) => {
      void removeBook({ title: book.title, authorName: book.authorName })
        .then(() => {
          if (book.libraryId) {
            void removeLibraryFile(book.libraryId);
            setLocalFiles((prev) => {
              const next = new Set(prev);
              next.delete(book.libraryId!);
              return next;
            });
          }
          toast.success(`“${book.title}” is deleted from My Books`);
        })
        .catch(() => toast.error("The book couldn't be deleted. Please try again."));
    },
    [removeBook],
  );

  const copyInvite = useCallback((sessionId: string) => {
    const url = buildSessionInviteUrl(window.location.origin, sessionId);
    void navigator.clipboard
      .writeText(url)
      .then(() => toast.success("Invite link copied"))
      .catch(() => toast.error("The invite link couldn't be copied."));
  }, []);

  return {
    sessions,
    myBooks,
    loading,
    markLocalFile,
    hasFile,
    readAlone,
    addFile,
    saveDetails,
    deleteBook,
    copyInvite,
  };
}
