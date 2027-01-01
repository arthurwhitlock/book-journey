"use client";

import { useConvex, useConvexAuth, useQuery } from "convex/react";
import { BookMarked, CloudDownload, HardDrive, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { takeBookToOpen } from "@/features/sessions/lib/justOpened";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { StoredBook } from "../lib/readerStorage";
import { listLibraryFileIds } from "../lib/readerStorage";
import { loadOrDownloadLibraryFile } from "../lib/serverBookFile";
import { type ShelfBook, shelfBookChoices } from "../lib/shelfBooks";

const SHOWN_AT_FIRST = 6;

/**
 * The viewer's own books (My Books) that the session reader can open: the session's
 * book first, then the others with a file on this device or kept on the server.
 */
export function useShelfBookPicker({
  enabled,
  bookTitle,
  authorName,
  file,
  onOpen,
}: {
  enabled: boolean;
  bookTitle?: string;
  authorName?: string;
  /** The file the room already reads, if any. */
  file?: { name: string; size: number; format: "epub" | "pdf" } | null;
  onOpen: (book: StoredBook) => void;
}) {
  const { isAuthenticated } = useConvexAuth();
  const convex = useConvex();
  const active = enabled && isAuthenticated;
  const rows = useQuery(api.books.listMyBooksServer, active ? {} : "skip");
  const [onDeviceIds, setOnDeviceIds] = useState<ReadonlySet<string> | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Which shelf files are kept on this device, read again each time the picker shows.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    listLibraryFileIds()
      .catch(() => [] as string[])
      .then((ids) => {
        if (!cancelled) setOnDeviceIds(new Set(ids));
      });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const fileName = file?.name;
  const fileSize = file?.size;
  const fileFormat = file?.format;
  const choices = useMemo(() => {
    const file = fileName && fileSize !== undefined && fileFormat ? { name: fileName, size: fileSize, format: fileFormat } : null;
    if (!active || rows === undefined || onDeviceIds === null) return null;
    return shelfBookChoices(rows, onDeviceIds, { bookTitle, authorName, file });
  }, [active, authorName, bookTitle, fileName, fileSize, fileFormat, onDeviceIds, rows]);

  const open = useCallback(
    async (book: ShelfBook) => {
      setOpeningId(book.id);
      setError(null);
      try {
        const stored = await loadOrDownloadLibraryFile(
          book.id,
          { file: book.file, hasServerFile: book.hasServerFile },
          () => convex.query(api.books.getBookFileUrlServer, { bookId: book.id as Id<"books"> }),
        );
        if (stored) {
          onOpen(stored);
        } else {
          setError(`“${book.title}” isn't on this device anymore. Open its PDF or EPUB instead.`);
          setOnDeviceIds((ids) => {
            if (!ids?.has(book.id)) return ids;
            const next = new Set(ids);
            next.delete(book.id);
            return next;
          });
        }
      } catch {
        setError(`“${book.title}” couldn't be opened. Check your connection and try again.`);
      } finally {
        setOpeningId(null);
      }
    },
    [convex, onOpen],
  );

  // A room opened from the home page starts with its book on the table.
  const related = choices?.related;
  useEffect(() => {
    if (related && takeBookToOpen(related.id)) void open(related);
  }, [open, related]);

  return { choices, openingId, error, open };
}

type Picker = ReturnType<typeof useShelfBookPicker>;

/** One button that opens the session's own book from My Books. */
export function RelatedShelfBookButton({ picker, primary }: { picker: Picker; primary: boolean }) {
  const book = picker.choices?.related;
  if (!book) return null;
  const opening = picker.openingId === book.id;
  return (
    <Button
      type="button"
      size="lg"
      variant={primary ? "default" : "outline"}
      disabled={picker.openingId !== null}
      onClick={() => void picker.open(book)}
    >
      {opening ? <Loader2 className="animate-spin" aria-hidden="true" /> : <BookMarked aria-hidden="true" />}
      <span className="max-w-[14rem] truncate">{opening ? "Opening…" : `Open “${book.title}” from My Books`}</span>
    </Button>
  );
}

function BookThumb({ book }: { book: ShelfBook }) {
  if (book.coverUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={book.coverUrl}
        alt=""
        referrerPolicy="no-referrer"
        className="h-12 w-8 shrink-0 rounded-[2px] object-cover shadow-sm"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="flex h-12 w-8 shrink-0 items-center justify-center rounded-[2px] bg-primary/15 font-display text-sm text-foreground shadow-sm"
    >
      {book.title.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/** The other books on the viewer's shelves that can be opened here. */
export function ShelfBookList({ picker }: { picker: Picker }) {
  const [showAll, setShowAll] = useState(false);
  const choices = picker.choices;
  if (!choices) return null;
  const { others, related, relatedWithoutFile } = choices;
  if (others.length === 0 && !relatedWithoutFile && !picker.error) return null;
  const shown = showAll ? others : others.slice(0, SHOWN_AT_FIRST);

  return (
    <div className="mx-auto w-full max-w-lg space-y-2 text-left">
      {relatedWithoutFile && !related ? (
        <p className="text-xs text-muted-foreground">
          “{relatedWithoutFile.title}” is in My Books, but its file isn&apos;t on this device. Open it once and it
          stays with the book.
        </p>
      ) : null}
      {others.length > 0 ? (
        <>
          <p className="text-xs font-medium text-muted-foreground">
            {related ? "Or another book from My Books" : "Or open one from My Books"}
          </p>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {shown.map((book) => {
              const opening = picker.openingId === book.id;
              return (
                <li key={book.id}>
                  <button
                    type="button"
                    disabled={picker.openingId !== null}
                    onClick={() => void picker.open(book)}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-md border border-border bg-background/60 px-2.5 py-2 text-left transition-colors hover:bg-muted",
                      "disabled:cursor-not-allowed disabled:opacity-60",
                    )}
                  >
                    <BookThumb book={book} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-foreground">{book.title}</span>
                      {book.authorName ? (
                        <span className="block truncate text-xs text-muted-foreground">{book.authorName}</span>
                      ) : null}
                      <span className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                        {opening ? (
                          <>
                            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                            Opening…
                          </>
                        ) : book.onDevice ? (
                          <>
                            <HardDrive className="size-3" aria-hidden="true" />
                            On this device
                          </>
                        ) : (
                          <>
                            <CloudDownload className="size-3" aria-hidden="true" />
                            Downloads from your shelf
                          </>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {others.length > SHOWN_AT_FIRST ? (
            <button
              type="button"
              className="text-xs font-medium text-foreground underline underline-offset-2"
              onClick={() => setShowAll((value) => !value)}
            >
              {showAll ? "Show fewer" : `Show all ${others.length}`}
            </button>
          ) : null}
        </>
      ) : null}
      {picker.error ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {picker.error}
        </p>
      ) : null}
    </div>
  );
}
