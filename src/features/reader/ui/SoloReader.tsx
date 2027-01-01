"use client";

import { useConvex, useConvexAuth, useMutation, useQuery } from "convex/react";
import { CloudDownload, Loader2, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { saveLibraryFile } from "../lib/readerStorage";
import { fetchFreeBook } from "../lib/freeBook";
import { downloadBook } from "../lib/roomBook";
import { findOwnCopy, loadOrDownloadLibraryFile } from "../lib/serverBookFile";
import type { BookReaderHandle, BookReaderProps } from "./BookReader";
import { SoloBook } from "./SoloBook";

type StartAt = Pick<BookReaderProps, "startPage" | "startInPrintedPages">;

/**
 * The reader on its own page. `?session=` opens that session's book to read alone;
 * `?book=` opens a book from My Books with the file kept on this device.
 * `?free=` opens a Free book by its Project Gutenberg number, `&page=` turns to a page,
 * and `&pages=printed` shows one printed page at a time.
 */
export function SoloReader() {
  const params = useSearchParams();
  const sessionId = params.get("session");
  const bookId = params.get("book");
  const freeId = params.get("free");
  const start = {
    startPage: Number(params.get("page")) || undefined,
    startInPrintedPages: params.get("pages") === "printed",
  };
  if (sessionId) return <SessionBookReader key={sessionId} sessionId={sessionId as Id<"sessions">} />;
  if (bookId) return <LibraryBookReader key={bookId} bookId={bookId} {...start} />;
  if (freeId && /^\d{1,6}$/.test(freeId)) return <FreeBookReader key={freeId} gutenbergId={freeId} {...start} />;
  return <SoloBook reopensLastBook />;
}

/**
 * A book from My Books. Its file lives on this device; the first file opened here for
 * it is kept with the book, so next time it opens by itself.
 */
function LibraryBookReader({ bookId, ...start }: { bookId: string } & StartAt) {
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const convex = useConvex();
  const books = useQuery(api.books.listMyBooksServer, isAuthenticated ? {} : "skip");
  const setBookFile = useMutation(api.books.setBookFileServer);
  const entry = books?.find((book) => book.id === bookId) ?? null;
  const readerRef = useRef<BookReaderHandle | null>(null);
  const [state, setState] = useState<"opening" | "missing" | "open">("opening");
  const keptRef = useRef<string | null>(null);

  // Wait for the shelf, which says whether the server keeps this book's file.
  const shelfReady = !authLoading && (!isAuthenticated || books !== undefined);
  const serverFile = entry ? { file: entry.file, hasServerFile: entry.hasServerFile } : null;
  const serverFileRef = useRef(serverFile);
  serverFileRef.current = serverFile;
  useEffect(() => {
    if (!shelfReady) return;
    let cancelled = false;
    loadOrDownloadLibraryFile(bookId, serverFileRef.current, () =>
      convex.query(api.books.getBookFileUrlServer, { bookId: bookId as Id<"books"> }),
    )
      .catch(() => null)
      .then((stored) => {
        if (cancelled) return;
        if (stored) {
          keptRef.current = `${stored.name}:${stored.size}`;
          readerRef.current?.openBook(stored);
          setState("open");
        } else {
          setState("missing");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [bookId, convex, shelfReady]);

  // A file opened here becomes this book's file on this device.
  const keepOpenedFile = useCallback(
    (opened: { name: string; size: number; format: "pdf" | "epub" } | null) => {
      if (!opened) return;
      const id = `${opened.name}:${opened.size}`;
      if (keptRef.current === id) return;
      const stored = readerRef.current?.getOpenBook();
      if (!stored) return;
      keptRef.current = id;
      setState("open");
      void saveLibraryFile(bookId, stored);
      if (entry) {
        void setBookFile({
          bookId: entry.id,
          file: { name: opened.name, size: opened.size, format: opened.format },
        }).catch(() => {});
      }
    },
    [bookId, entry, setBookFile],
  );

  const title = entry?.title;
  return (
    <SoloBook
      readerRef={readerRef}
      onBookChange={keepOpenedFile}
      {...start}
      emptyTitle={
        state === "opening" ? "Opening the book…" : title ? `Read “${title}”` : "Open a book from My Books"
      }
      emptyDescription={
        state === "opening"
          ? "One moment."
          : "Its file isn't on this device yet. Open your PDF or EPUB of it once, and it stays with the book here. It is never uploaded."
      }
    />
  );
}

/** A Free book, read without putting it on a shelf first. Its place is kept on this device. */
function FreeBookReader({ gutenbergId, ...start }: { gutenbergId: string } & StartAt) {
  const readerRef = useRef<BookReaderHandle | null>(null);
  const [state, setState] = useState<"opening" | "open" | "error">("opening");
  const open = useCallback(() => {
    fetchFreeBook(gutenbergId).then(
      (book) => {
        // A file opened while this one was on its way stays open.
        if (!readerRef.current?.getOpenBook()) readerRef.current?.openBook(book);
        setState("open");
      },
      () => setState("error"),
    );
  }, [gutenbergId]);
  useEffect(open, [open]);
  return (
    <SoloBook
      readerRef={readerRef}
      {...start}
      emptyTitle={
        state === "opening" ? "Opening the book…" : state === "error" ? "This book couldn't be fetched" : undefined
      }
      emptyDescription={
        state === "opening"
          ? "It comes from Project Gutenberg."
          : state === "error"
            ? "Project Gutenberg didn't answer. Try again in a moment, or open your own PDF or EPUB."
            : undefined
      }
      emptyAction={
        state === "error" ? (
          <Button
            type="button"
            size="lg"
            onClick={() => {
              setState("opening");
              open();
            }}
          >
            <RotateCcw aria-hidden="true" />
            Try again
          </Button>
        ) : null
      }
    />
  );
}

/**
 * A session's book, read alone: the reader's own copy, or a Free book, which participants can
 * open while the session runs. Any other book is only in the room, where the pages around the
 * part being read show. Pages turned here never reach the room.
 */
function SessionBookReader({ sessionId }: { sessionId: Id<"sessions"> }) {
  const { isLoading: authLoading, isAuthenticated } = useConvexAuth();
  const signedInArgs = isAuthenticated ? { sessionId } : "skip";
  const session = useQuery(api.sessions.getSessionMetadataPublic, { sessionId });
  const reading = useQuery(api.reading.getReadingStateServer, signedInArgs);
  const freeBookUrl = useQuery(api.roomBook.getFreeBookUrlServer, signedInArgs);
  const convex = useConvex();
  const ready =
    session !== undefined &&
    !authLoading &&
    (!isAuthenticated || (reading !== undefined && freeBookUrl !== undefined));
  const sharedBook = reading?.sharedBook ?? null;

  const readerRef = useRef<BookReaderHandle | null>(null);
  const [state, setState] = useState<"opening" | "idle" | "error">("opening");

  const openBook = useCallback(async () => {
    const own = sharedBook
      ? await findOwnCopy(sharedBook, () => convex.query(api.books.listMyBooksServer, {})).catch(() => null)
      : null;
    if (own) {
      readerRef.current?.openBook(own);
    } else if (sharedBook && freeBookUrl) {
      const downloaded = await downloadBook(freeBookUrl, sharedBook);
      // A file opened while this one was on its way stays open.
      if (!readerRef.current?.getOpenBook()) readerRef.current?.openBook(downloaded);
    }
  }, [convex, freeBookUrl, sharedBook]);

  // Open the book by itself once; someone who closes it keeps it closed.
  const openedRef = useRef(false);
  useEffect(() => {
    if (!ready || openedRef.current) return;
    openedRef.current = true;
    openBook().then(
      () => setState("idle"),
      () => setState("error"),
    );
  }, [openBook, ready]);

  const retry = () => {
    setState("opening");
    openBook().then(
      () => setState("idle"),
      () => setState("error"),
    );
  };

  const opening = !ready || state === "opening";
  const title = session?.bookTitle;
  const isLive = session?.status === "active";

  return (
    <>
      {isLive ? (
        <p className="text-sm text-muted-foreground">
          You are reading <span className="font-medium text-foreground">{title}</span> by yourself. The
          room doesn&apos;t follow your page.{" "}
          <Link
            href={buildSessionPathFromSessionId(sessionId)}
            className="rounded-sm font-medium text-foreground underline underline-offset-4"
          >
            Go to the room
          </Link>
        </p>
      ) : null}
      <SoloBook
        readerRef={readerRef}
        emptyTitle={
          opening
            ? "Opening the book…"
            : state === "error"
              ? "The room's book couldn't be downloaded"
              : title
                ? `Read “${title}” by yourself`
                : "This session is gone"
        }
        emptyDescription={
          opening
            ? "You can also open your own PDF or EPUB."
            : state === "error"
              ? "Check your connection and try again, or open your own copy."
              : freeBookUrl
                ? "Open the room's book, or your own PDF or EPUB."
                : title
                  ? isLive && sharedBook?.hasPages
                    ? "In the room you can read along without a copy. To read by yourself, open your own PDF or EPUB of it. It stays on your device and is never uploaded."
                    : "Open your own PDF or EPUB of it. It stays on your device and is never uploaded."
                  : "Ended sessions are deleted after 7 days. You can still open your own PDF or EPUB."
        }
        emptyAction={
          freeBookUrl ? (
            <Button type="button" size="lg" disabled={opening} onClick={retry}>
              {opening ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : state === "error" ? (
                <RotateCcw aria-hidden="true" />
              ) : (
                <CloudDownload aria-hidden="true" />
              )}
              {opening ? "Opening…" : state === "error" ? "Try again" : "Open the room's book"}
            </Button>
          ) : null
        }
      />
    </>
  );
}
