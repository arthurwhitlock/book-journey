"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BookCheck, Crosshair, Eye, EyeOff, Flag, Minus, Plus, SkipForward, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { type FocusPassage, samePassage } from "../lib/passage";
import { BookReader, type OpenedBook } from "./BookReader";
import type { ReaderViewHandle, SelectedWord } from "./types";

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
};

function sameBook(a: OpenedBook | null, b: OpenedBook | null | undefined) {
  return Boolean(a && b && a.name === b.name && a.size === b.size && a.format === b.format);
}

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
}: SessionReaderProps) {
  const reading = useQuery(api.reading.getReadingStateServer, { sessionId });
  const words = useQuery(api.sessionWords.listWordsServer, isParticipant ? { sessionId } : "skip");
  const shareBook = useMutation(api.reading.shareBookServer);
  const setPassage = useMutation(api.reading.setPassageServer);
  const setSettings = useMutation(api.reading.setReadingSettingsServer);
  const advanceQueue = useMutation(api.queue.advanceQueueServer);
  const finishMyTurn = useMutation(api.queue.finishMyTurnServer);
  const addWord = useMutation(api.sessionWords.addWordServer);

  const readerRef = useRef<ReaderViewHandle | null>(null);
  const [openedBook, setOpenedBook] = useState<OpenedBook | null>(null);
  const [jumpToken, setJumpToken] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const sharedBook = reading?.sharedBook ?? null;
  const bookMatches = sameBook(openedBook, sharedBook);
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

  const shareOpenedBook = useCallback(async () => {
    if (!openedBook) return;
    await run("share", () => shareBook({ sessionId, book: openedBook }), "The book couldn't be set.");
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
  }, [openedBook, passageSize, run, sessionId, setPassage, shareBook]);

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

  const sessionBar = (
    <div className="flex flex-col gap-2 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p
          className={cn(
            "rounded-full px-3 py-1 font-semibold",
            viewerIsReading ? "bg-[#ffd24a] text-black" : "bg-muted text-foreground",
          )}
          aria-live="polite"
        >
          {turnLine}
        </p>
        {nextReader ? (
          <p className="text-muted-foreground">
            Next: <span className="font-medium text-foreground">{viewerIsNext ? "you" : nextReader.name}</span>
          </p>
        ) : null}
        {partLabel ? <p className="text-muted-foreground">· {partLabel}</p> : null}
        {reading?.roomName ? (
          <p className="ml-auto truncate text-xs text-muted-foreground" title="Reading room">
            {reading.roomName}
          </p>
        ) : null}
      </div>

      {sharedBook && openedBook && !bookMatches ? (
        <p role="status" className="flex items-start gap-1.5 text-amber-700 dark:text-amber-300">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          The room is reading “{sharedBook.name}”. Open the same file to follow the part.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        {focus ? (
          <Button type="button" size="sm" variant="outline" onClick={() => setJumpToken((t) => t + 1)}>
            <Crosshair aria-hidden="true" />
            Go to the part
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
          <>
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

            {openedBook && !bookMatches ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => void shareOpenedBook()}
              >
                <BookCheck aria-hidden="true" />
                {sharedBook ? "Switch the room to this book" : "Read this book in the room"}
              </Button>
            ) : null}
          </>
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

        {isHostOrMod && !isSessionEnded && sharedBook ? (
          <div className="ml-auto flex items-center gap-1.5">
            <div role="group" aria-label={`${formatLabel}s per turn`} className="flex items-center gap-1">
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label={`One ${formatLabel} less per turn`}
                disabled={busy !== null || passageSize <= 1}
                onClick={() =>
                  void run("size", () => setSettings({ sessionId, passageSize: passageSize - 1 }), "The part size couldn't change.")
                }
              >
                <Minus aria-hidden="true" />
              </Button>
              <span className="min-w-[5.5rem] text-center text-xs tabular-nums">
                {passageSize} {passageSize === 1 ? formatLabel : `${formatLabel}s`} a turn
              </span>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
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
              size="sm"
              variant="ghost"
              aria-pressed={Boolean(reading?.focusBlur)}
              disabled={busy !== null}
              onClick={() =>
                void run("blur", () => setSettings({ sessionId, focusBlur: !reading?.focusBlur }), "The setting couldn't change.")
              }
            >
              {reading?.focusBlur ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              {reading?.focusBlur ? "Blur on" : "Blur off"}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );

  const emptyHint = sharedBook ? (
    <p>
      This room reads <span className="font-medium text-foreground">“{sharedBook.name}”</span> (
      {sharedBook.format.toUpperCase()}). Open your own copy of that file to follow the part.
    </p>
  ) : isHostOrMod ? (
    <p>Open the book on your device, then choose “Read this book in the room” so everyone follows the same part.</p>
  ) : (
    <p>The host hasn&apos;t picked the room&apos;s book yet. You can still open one and read along.</p>
  );

  return (
    <BookReader
      compact
      currentReaderName={currentReader?.name ?? null}
      focus={focus}
      blurOutside={blurOutside}
      jumpToken={focus ? jumpToken : undefined}
      onFocusNormalized={handleNormalized}
      onBookChange={setOpenedBook}
      sessionBar={sessionBar}
      emptyHint={emptyHint}
      onSaveWord={isParticipant && !isSessionEnded ? saveWord : undefined}
      wordsSavedCount={isParticipant ? wordsSavedCount : undefined}
      readerRef={readerRef}
    />
  );
}
