"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BookCheck,
  CloudDownload,
  Crosshair,
  Eye,
  EyeOff,
  Flag,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  SkipForward,
  TriangleAlert,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { type FocusPassage, samePassage } from "../lib/passage";
import { detectFormat, type StoredBook } from "../lib/readerStorage";
import { BookReader, type BookReaderHandle, type OpenedBook } from "./BookReader";
import type { SelectedWord } from "./types";

type QueueEntry = {
  userId: Id<"profiles">;
  name: string;
  status: "waiting" | "reading" | "done";
  isSkipped: boolean;
  position: number;
};

type SessionReaderProps = {
  sessionId: Id<"sessions">;
  viewerUserId: Id<"profiles"> | null | undefined;
  isHostOrMod: boolean;
  isParticipant: boolean;
  isSessionEnded: boolean;
  queue: QueueEntry[];
  className?: string;
};

function sameBook(a: OpenedBook | null, b: OpenedBook | null | undefined) {
  return Boolean(a && b && a.name === b.name && a.size === b.size && a.format === b.format);
}

function bookId(book: OpenedBook) {
  return `${book.format}:${book.size}:${book.name}`;
}

const MIME_TYPES = { pdf: "application/pdf", epub: "application/epub+zip" } as const;

function errorText(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) {
    // Convex wraps server errors; keep the human part.
    const match = error.message.match(/Uncaught Error: (.+?)(?:\n|$)/);
    return match?.[1] ?? fallback;
  }
  return fallback;
}

/**
 * The book reader joined to the room's turn queue: everyone follows the same part,
 * the rest of the page can be blurred, and the host or the reader moves it on.
 */
export function SessionReader({
  sessionId,
  viewerUserId,
  isHostOrMod,
  isParticipant,
  isSessionEnded,
  queue,
  className,
}: SessionReaderProps) {
  const reading = useQuery(api.reading.getReadingStateServer, { sessionId });
  const words = useQuery(api.sessionWords.listWordsServer, isParticipant ? { sessionId } : "skip");
  const shareBook = useMutation(api.reading.shareBookServer);
  const generateUploadUrl = useMutation(api.reading.generateBookUploadUrlServer);
  const setPassage = useMutation(api.reading.setPassageServer);
  const setSettings = useMutation(api.reading.setReadingSettingsServer);
  const advanceQueue = useMutation(api.queue.advanceQueueServer);
  const finishMyTurn = useMutation(api.queue.finishMyTurnServer);
  const addWord = useMutation(api.sessionWords.addWordServer);

  const readerRef = useRef<BookReaderHandle | null>(null);
  const [openedBook, setOpenedBook] = useState<OpenedBook | null>(null);
  const [jumpToken, setJumpToken] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const sharedBook = reading?.sharedBook ?? null;
  const bookMatches = sameBook(openedBook, sharedBook);
  const roomHasFile = Boolean(sharedBook?.hasFile) && !isSessionEnded;
  // Only participants get the link to the room's book file.
  const roomBookUrl = useQuery(
    api.reading.getSharedBookUrlServer,
    isParticipant && roomHasFile ? { sessionId } : "skip",
  );
  const [roomBookState, setRoomBookState] = useState<"idle" | "loading" | "error">("idle");
  const autoOpenedRef = useRef<string | null>(null);
  const passage = reading?.passage ?? null;
  const focus: FocusPassage | null =
    bookMatches && passage ? { section: passage.section, start: passage.start, end: passage.end } : null;
  const viewerIsReading = Boolean(reading?.viewerIsReading);
  const canMovePart = !isSessionEnded && (isHostOrMod || viewerIsReading);
  const blurOutside = Boolean(reading?.focusBlur) && Boolean(focus);

  const currentReader = queue.find((item) => item.status === "reading") ?? null;
  const nextReader = useMemo(() => {
    const waiting = queue
      .filter((item) => item.status === "waiting" && !item.isSkipped)
      .sort((a, b) => a.position - b.position);
    const after = currentReader ? waiting.find((item) => item.position > currentReader.position) : null;
    return after ?? waiting[0] ?? null;
  }, [queue, currentReader]);
  const viewerIsNext = Boolean(viewerUserId && nextReader?.userId === viewerUserId);

  // Turn everyone to the part whenever it starts somewhere new.
  const partKey = focus ? `${focus.section}:${focus.start}` : null;
  useEffect(() => {
    if (partKey) setJumpToken((token) => token + 1);
  }, [partKey]);

  const run = useCallback(async (label: string, action: () => Promise<unknown>, failure: string) => {
    setBusy(label);
    try {
      await action();
    } catch (error) {
      toast.error(errorText(error, failure));
    } finally {
      setBusy(null);
    }
  }, []);

  // A part that runs past a chapter's end is moved by the devices that may move it.
  // Every device works it out the same way from the same file, so writes agree.
  const handleNormalized = useCallback(
    (normalized: FocusPassage) => {
      if (!canMovePart || !passage) return;
      if (samePassage(normalized, passage)) return;
      void setPassage({ sessionId, ...normalized }).catch(() => {});
    },
    [canMovePart, passage, sessionId, setPassage],
  );

  const passageSize = reading?.passageSize ?? 1;

  const startHere = useCallback(async () => {
    const anchor = await readerRef.current?.getVisibleStart?.();
    if (!anchor) {
      toast.error("Open the room's book first, then turn to where the part should start.");
      return;
    }
    await run(
      "start",
      () =>
        setPassage({
          sessionId,
          section: anchor.section,
          start: anchor.start,
          end: anchor.start + passageSize - 1,
        }),
      "The part couldn't be moved.",
    );
  }, [passageSize, run, sessionId, setPassage]);

  /**
   * The host or a moderator shares the open book: the file is uploaded for this session,
   * so participants can read it here without their own copy.
   */
  const shareOpenedBook = useCallback(async () => {
    const book = readerRef.current?.getOpenBook();
    if (!book) return;
    setBusy("share");
    let shared = false;
    try {
      const uploadUrl = await generateUploadUrl({ sessionId });
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": MIME_TYPES[book.format] },
        body: book.data,
      });
      if (!response.ok) throw new Error("upload failed");
      const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
      await shareBook({
        sessionId,
        book: { name: book.name, size: book.size, format: book.format, storageId },
      });
      shared = true;
      autoOpenedRef.current = bookId(book);
      toast.success("The room can read this book now.");
    } catch (error) {
      toast.error(errorText(error, "The book couldn't be shared with the room. Try again."));
    } finally {
      setBusy(null);
    }
    if (!shared || (bookMatches && passage)) return;
    // Start the first part where the host is looking.
    const anchor = await readerRef.current?.getVisibleStart?.();
    if (anchor) {
      await setPassage({
        sessionId,
        section: anchor.section,
        start: anchor.start,
        end: anchor.start + passageSize - 1,
      }).catch(() => {});
    }
  }, [bookMatches, generateUploadUrl, passage, passageSize, sessionId, setPassage, shareBook]);

  /** Download the room's book and open it, for everyone who doesn't have it open yet. */
  const openRoomBook = useCallback(async () => {
    if (!sharedBook || !roomBookUrl) return;
    const id = bookId(sharedBook);
    autoOpenedRef.current = id;
    setRoomBookState("loading");
    try {
      const response = await fetch(roomBookUrl);
      if (!response.ok) throw new Error("download failed");
      const data = await response.arrayBuffer();
      const format = detectFormat(data, `${sharedBook.name}.${sharedBook.format}`);
      if (!format) throw new Error("not a book");
      const stored: StoredBook = {
        key: `room:${id}`,
        name: sharedBook.name,
        format,
        size: sharedBook.size,
        data,
      };
      readerRef.current?.openBook(stored);
      setRoomBookState("idle");
    } catch {
      setRoomBookState("error");
    }
  }, [roomBookUrl, sharedBook]);

  // Open the room's book by itself once per book, so readers see it as soon as they join.
  // Someone who closes it keeps it closed until they choose to open it again.
  const sharedId = sharedBook ? bookId(sharedBook) : null;
  useEffect(() => {
    if (!sharedId || !roomBookUrl || bookMatches) return;
    if (autoOpenedRef.current === sharedId) return;
    void openRoomBook();
  }, [bookMatches, openRoomBook, roomBookUrl, sharedId]);

  const saveWord = useCallback(
    async (selection: SelectedWord) => {
      await addWord({ sessionId, word: selection.word, context: selection.context || undefined });
    },
    [addWord, sessionId],
  );

  const wordsSavedCount = useMemo(() => {
    if (!words || !viewerUserId) return undefined;
    return words.filter((word) => word.userId === viewerUserId).length;
  }, [words, viewerUserId]);

  const formatLabel = sharedBook?.format === "pdf" ? "page" : "paragraph";
  const partLabel = focus
    ? sharedBook?.format === "pdf"
      ? focus.start === focus.end
        ? `Page ${focus.start}`
        : `Pages ${focus.start}–${focus.end}`
      : `${focus.end - focus.start + 1} ${focus.end === focus.start ? "paragraph" : "paragraphs"}`
    : null;

  const turnLine = currentReader
    ? viewerIsReading
      ? "Your turn to read"
      : `${currentReader.name} is reading`
    : "No one is reading yet";

  const canShare = isHostOrMod && !isSessionEnded && Boolean(openedBook);
  const shareLabel = !sharedBook
    ? "Share with the room"
    : !bookMatches
      ? "Switch the room to this book"
      : !sharedBook.hasFile
        ? "Share the file with the room"
        : null;

  const sessionBar = (
    <div className="flex flex-col gap-1.5 px-2 py-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <p
          className={cn(
            "rounded-full px-2.5 py-0.5 text-xs font-semibold",
            viewerIsReading ? "bg-[#ffd24a] text-black" : "bg-muted text-foreground",
          )}
          aria-live="polite"
        >
          {turnLine}
        </p>
        {nextReader ? (
          <p className="text-xs text-muted-foreground">
            Next: <span className="font-medium text-foreground">{viewerIsNext ? "you" : nextReader.name}</span>
          </p>
        ) : null}
        {partLabel ? <p className="text-xs text-muted-foreground">· {partLabel}</p> : null}

        <div className="ml-auto flex flex-wrap items-center gap-1">
          {focus ? (
            <Button type="button" size="sm" variant="outline" onClick={() => setJumpToken((t) => t + 1)}>
              <Crosshair aria-hidden="true" />
              Go to the part
            </Button>
          ) : null}

          {canMovePart && bookMatches ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => void startHere()}
            >
              {focus ? "Move the part here" : "Start the part here"}
            </Button>
          ) : null}

          {viewerIsReading && !isSessionEnded ? (
            <Button
              type="button"
              size="sm"
              disabled={busy !== null}
              onClick={() => void run("finish", () => finishMyTurn({ sessionId }), "Your turn couldn't be finished.")}
            >
              <Flag aria-hidden="true" />
              Finish my part
            </Button>
          ) : null}

          {isHostOrMod && !isSessionEnded ? (
            <Button
              type="button"
              size="sm"
              variant={viewerIsReading ? "outline" : "default"}
              disabled={busy !== null || (!currentReader && !nextReader)}
              onClick={() => void run("next", () => advanceQueue({ sessionId }), "The queue couldn't move on.")}
            >
              <SkipForward aria-hidden="true" />
              {currentReader ? "Next reader" : "Start reading"}
            </Button>
          ) : null}

          {canShare && shareLabel ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => void shareOpenedBook()}
            >
              {busy === "share" ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <BookCheck aria-hidden="true" />
              )}
              {busy === "share" ? "Sharing…" : shareLabel}
            </Button>
          ) : null}

          {isHostOrMod && !isSessionEnded && sharedBook ? (
            <>
              <div role="group" aria-label={`${formatLabel}s per turn`} className="flex items-center">
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`One ${formatLabel} less per turn`}
                  disabled={busy !== null || passageSize <= 1}
                  onClick={() =>
                    void run("size", () => setSettings({ sessionId, passageSize: passageSize - 1 }), "The part size couldn't change.")
                  }
                >
                  <Minus aria-hidden="true" />
                </Button>
                <span
                  className="min-w-[3.25rem] text-center text-xs tabular-nums"
                  title={`${passageSize} ${passageSize === 1 ? formatLabel : `${formatLabel}s`} a turn`}
                >
                  {passageSize} / turn
                </span>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={`One ${formatLabel} more per turn`}
                  disabled={busy !== null || passageSize >= 20}
                  onClick={() =>
                    void run("size", () => setSettings({ sessionId, passageSize: passageSize + 1 }), "The part size couldn't change.")
                  }
                >
                  <Plus aria-hidden="true" />
                </Button>
              </div>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-pressed={Boolean(reading?.focusBlur)}
                aria-label={reading?.focusBlur ? "Blur is on: turn it off" : "Blur is off: turn it on"}
                title={reading?.focusBlur ? "Blur on" : "Blur off"}
                disabled={busy !== null}
                onClick={() =>
                  void run("blur", () => setSettings({ sessionId, focusBlur: !reading?.focusBlur }), "The setting couldn't change.")
                }
              >
                {reading?.focusBlur ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {sharedBook && openedBook && !bookMatches ? (
        <p role="status" className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          The room is reading “{sharedBook.name}”.
          {roomBookUrl ? (
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => void openRoomBook()}
            >
              Open the room&apos;s book
            </button>
          ) : (
            " Open the same file to follow the part."
          )}
        </p>
      ) : null}
    </div>
  );

  // What the empty reader says depends on whether the room's file can be opened from here.
  const canOpenRoomBook = Boolean(sharedBook && roomBookUrl);
  const emptyTitle = canOpenRoomBook
    ? roomBookState === "loading"
      ? "Opening the room's book…"
      : roomBookState === "error"
        ? "The room's book couldn't be downloaded"
        : `This room reads “${sharedBook!.name}”`
    : sharedBook
      ? `This room reads “${sharedBook.name}”`
      : isHostOrMod
        ? "Open the book for this session"
        : "The host hasn't picked the book yet";
  const emptyDescription = canOpenRoomBook
    ? roomBookState === "error"
      ? "Check your connection and try again, or open your own copy."
      : "The host shared the book, so you can read it here without your own copy."
    : sharedBook
      ? sharedBook.hasFile && !isParticipant
        ? "Join the session to open the room's book here."
        : `Open your own copy of that ${sharedBook.format.toUpperCase()} file to follow the part.`
      : isHostOrMod
        ? "Open a PDF or EPUB, then choose “Share with the room”. Everyone in the session can then read it here, and the file is deleted when the session ends."
        : "You can still open one of your own and read along.";
  const emptyAction = canOpenRoomBook ? (
    <Button
      type="button"
      size="lg"
      disabled={roomBookState === "loading"}
      onClick={() => void openRoomBook()}
    >
      {roomBookState === "loading" ? (
        <Loader2 className="animate-spin" aria-hidden="true" />
      ) : roomBookState === "error" ? (
        <RotateCcw aria-hidden="true" />
      ) : (
        <CloudDownload aria-hidden="true" />
      )}
      {roomBookState === "loading"
        ? "Opening…"
        : roomBookState === "error"
          ? "Try again"
          : "Open the room's book"}
    </Button>
  ) : null;

  return (
    <BookReader
      compact
      fill
      className={className}
      currentReaderName={currentReader?.name ?? null}
      focus={focus}
      blurOutside={blurOutside}
      jumpToken={focus ? jumpToken : undefined}
      onFocusNormalized={handleNormalized}
      onBookChange={setOpenedBook}
      sessionBar={sessionBar}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyAction={emptyAction}
      onSaveWord={isParticipant && !isSessionEnded ? saveWord : undefined}
      wordsSavedCount={isParticipant ? wordsSavedCount : undefined}
      readerRef={readerRef}
    />
  );
}
