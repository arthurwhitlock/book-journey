"use client";

import { useMutation, useQuery } from "convex/react";
import { useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BookCheck,
  Check,
  CloudDownload,
  Loader2,
  LocateFixed,
  Maximize2,
  Minus,
  MousePointerClick,
  Plus,
  RotateCcw,
  Settings2,
  SkipForward,
  TriangleAlert,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { canReadNext, nextInTurn } from "../../../../convex/lib/turnOrder";
import { type FocusPassage, type PassageAnchor, samePassage } from "../lib/passage";
import { DEFAULT_PART_WORDS } from "../lib/readingParts";
import type { StoredBook } from "../lib/readerStorage";
import { bookId, downloadRoomBook, sameBook } from "../lib/roomBook";
import { BookReader, type BookReaderHandle, type OpenedBook } from "./BookReader";
import {
  countWords,
  DEFAULT_READING_PACE,
  formatDuration,
  READING_PACES,
  type ReadingPace,
  requiredReadingMs,
} from "../lib/readingPace";
import { wordKey } from "../lib/wordSelection";
import { PresentQueuePanel } from "./PresentQueuePanel";
import { RelatedShelfBookButton, ShelfBookList, useShelfBookPicker } from "./ShelfBookPicker";
import { TurnFocusView } from "./TurnFocusView";
import type { SelectedWord } from "./types";
import { HIDES_WHEN_IDLE } from "./useIdleControls";
import { usePartFullScreen } from "./usePartFullScreen";

type QueueEntry = {
  userId: Id<"profiles">;
  name: string;
  status: "waiting" | "reading" | "done";
  isSkipped: boolean;
  isAway?: boolean;
  position: number;
};

type SessionReaderProps = {
  sessionId: Id<"sessions">;
  viewerUserId: Id<"profiles"> | null | undefined;
  isHostOrMod: boolean;
  isParticipant: boolean;
  isSessionEnded: boolean;
  queue: QueueEntry[];
  /** The session's book, so the matching book in My Books can be offered first. */
  bookTitle?: string;
  authorName?: string;
  className?: string;
};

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
  bookTitle,
  authorName,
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
  // The book the host's device already tried to upload, so it is uploaded once.
  const autoSharedRef = useRef<string | null>(null);
  const passage = reading?.passage ?? null;
  const focus: FocusPassage | null =
    bookMatches && passage
      ? {
          section: passage.section,
          start: passage.start,
          end: passage.end,
          startWord: passage.startWord,
          endWord: passage.endWord,
        }
      : null;
  const viewerIsReading = Boolean(reading?.viewerIsReading);
  const canMovePart = !isSessionEnded && (isHostOrMod || viewerIsReading);
  const blurOutside = Boolean(reading?.focusBlur) && Boolean(focus);
  const showEveryonePartFullScreen = Boolean(reading?.showEveryonePartFullScreen);
  // The host can turn the full-screen part off for the whole session.
  const allowPartFullScreen = reading?.allowPartFullScreen ?? true;

  const currentReader = queue.find((item) => item.status === "reading") ?? null;
  const nextReader = useMemo(() => nextInTurn(queue), [queue]);
  const waitingCount = queue.filter(canReadNext).length;
  const viewerIsNext = Boolean(viewerUserId && nextReader?.userId === viewerUserId);
  const reducedMotion = Boolean(useReducedMotion());

  // The reader's part as text, from their open book: shown whole on one screen, and
  // counted to set the least time before "Done reading" works.
  const [focusText, setFocusText] = useState<string[] | null>(null);
  const [bookLanguage, setBookLanguage] = useState<string | undefined>(undefined);
  const handleFocusText = useCallback((paragraphs: string[] | null, language?: string) => {
    setFocusText(paragraphs);
    setBookLanguage(language);
  }, []);
  const pace: ReadingPace = reading?.readingPace ?? DEFAULT_READING_PACE;
  const wordCount = useMemo(() => (focusText ? countWords(focusText) : 0), [focusText]);
  const requiredMs = viewerIsReading && !isSessionEnded ? requiredReadingMs(wordCount, pace) : 0;
  // Where the part starts. Several parts can start in one long paragraph.
  const focusKey = focus
    ? `${focus.section}:${focus.start}${focus.startWord ? `:${focus.startWord}` : ""}`
    : null;
  // One key per turn and part, so a reload keeps the time already spent reading.
  const turnKey =
    viewerIsReading && focus && viewerUserId
      ? `bj-turn:${sessionId}:${viewerUserId}:${focusKey}`
      : null;
  const [turnStartedAt, setTurnStartedAt] = useState<number | null>(null);
  useEffect(() => {
    if (!turnKey) {
      setTurnStartedAt(null);
      return;
    }
    let started = Date.now();
    try {
      const saved = Number(sessionStorage.getItem(turnKey));
      if (saved > 0 && saved <= started) started = saved;
      else sessionStorage.setItem(turnKey, String(started));
    } catch {
      // Without storage the time starts again on reload.
    }
    setTurnStartedAt(started);
  }, [turnKey]);
  const [now, setNow] = useState(() => Date.now());
  const unlocksAt = turnStartedAt !== null && requiredMs > 0 ? turnStartedAt + requiredMs : null;
  useEffect(() => {
    if (unlocksAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= unlocksAt) window.clearInterval(timer);
    }, 500);
    return () => window.clearInterval(timer);
  }, [unlocksAt]);
  const remainingMs = unlocksAt === null ? 0 : Math.max(0, unlocksAt - now);
  const doneLocked = remainingMs > 0;

  // The part opens full screen for the reader at the start of each turn, and for
  // everyone when the host turns that on. Closing it keeps it closed for that turn
  // and part, and the bar's button opens it again. It never opens when the host turned
  // it off for the session, or for someone who turned it off for themselves.
  const [ownPartFullScreen, setOwnPartFullScreen] = usePartFullScreen();
  const partFullScreenOn = allowPartFullScreen && ownPartFullScreen;
  const [closedTurnViewKey, setClosedTurnViewKey] = useState<string | null>(null);
  const hasFocusText = Boolean(focusText && focusText.length > 0);
  const ownTurnViewKey =
    !isSessionEnded && turnKey && hasFocusText ? `own:${turnKey}` : null;
  const sharedTurnViewKey =
    !isSessionEnded && showEveryonePartFullScreen && hasFocusText && focusKey && currentReader
      ? `shared:${sessionId}:${currentReader.userId}:${focusKey}`
      : null;
  const turnViewKey = ownTurnViewKey ?? sharedTurnViewKey;
  // Kept open, the page stays from turn to turn and only the reader and the text change.
  // It is this device's own choice, so a host can share it while others read in the book.
  const stayOpenKey = `bj-part-open:${sessionId}`;
  const [stayOpen, setStayOpen] = useState(false);
  useEffect(() => {
    try {
      setStayOpen(sessionStorage.getItem(stayOpenKey) === "yes");
    } catch {
      // Without storage the page has to be kept open again after a reload.
    }
  }, [stayOpenKey]);
  const changeStayOpen = useCallback(
    (next: boolean) => {
      setStayOpen(next);
      try {
        if (next) sessionStorage.setItem(stayOpenKey, "yes");
        else sessionStorage.removeItem(stayOpenKey);
      } catch {
        // Not remembered when storage is off.
      }
    },
    [stayOpenKey],
  );

  const showTurnView =
    partFullScreenOn &&
    !isSessionEnded &&
    ((turnViewKey !== null && closedTurnViewKey !== turnViewKey) || (stayOpen && bookMatches));
  const canShowTurnView = partFullScreenOn && !isSessionEnded && hasFocusText;

  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    if (showTurnView) setSettingsOpen(false);
  }, [showTurnView]);

  useEffect(() => {
    if (!showEveryonePartFullScreen && closedTurnViewKey?.startsWith("shared:")) {
      setClosedTurnViewKey(null);
    }
  }, [showEveryonePartFullScreen, closedTurnViewKey]);

  // Turn everyone to the part whenever it starts somewhere new.
  const partKey = focusKey;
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

  const closeTurnView = useCallback(() => {
    changeStayOpen(false);
    if (turnViewKey) setClosedTurnViewKey(turnViewKey);
  }, [changeStayOpen, turnViewKey]);
  const changePartFullScreen = (on: boolean) => {
    // Turned on again, it waits for the button or the next turn instead of opening at once.
    closeTurnView();
    setOwnPartFullScreen(on);
  };
  /** Back to the full-screen part. Where it wouldn't open by itself, it is kept open. */
  const openTurnView = () => {
    if (turnViewKey) setClosedTurnViewKey(null);
    else changeStayOpen(true);
  };

  const finishTurn = useCallback(() => {
    if (busy !== null) return;
    if (doneLocked) {
      toast.info(`Keep reading for ${formatDuration(remainingMs)} more.`, {
        id: "reading-time",
        description: "Done reading works once the time for your part has passed.",
      });
      return;
    }
    void run("finish", () => finishMyTurn({ sessionId }), "Your turn couldn't be finished.");
  }, [busy, doneLocked, finishMyTurn, remainingMs, run, sessionId]);

  // Where a part ends, and a part that runs past a chapter's end, is worked out by the
  // devices that may move it, because only they have the text.
  // Every device works it out the same way from the same file, so writes agree.
  const handleNormalized = useCallback(
    (normalized: FocusPassage) => {
      if (!canMovePart || !passage) return;
      if (samePassage(normalized, passage)) return;
      void setPassage({
        sessionId,
        ...normalized,
        startWord: normalized.startWord ?? 0,
        workedOutFrom: {
          section: passage.section,
          start: passage.start,
          startWord: passage.startWord ?? 0,
        },
      }).catch(() => {});
    },
    [canMovePart, passage, sessionId, setPassage],
  );

  const passageSize = reading?.passageSize ?? 1;
  const partWords = reading?.passageWords ?? DEFAULT_PART_WORDS;
  const isPdf = sharedBook?.format === "pdf";
  // For an EPUB the devices work out the end from the length in words.
  const endFrom = useCallback((start: number, pdf: boolean) => (pdf ? start + passageSize - 1 : start), [passageSize]);

  // The host or reader picks the paragraph (EPUB) or page (PDF) where reading starts.
  const [picking, setPicking] = useState(false);
  const canPick = canMovePart && bookMatches;
  useEffect(() => {
    if (!canPick) setPicking(false);
  }, [canPick]);
  useEffect(() => {
    if (!picking) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPicking(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking]);
  const cancelPick = useCallback(() => setPicking(false), []);
  const pickStart = useCallback(
    (anchor: PassageAnchor) => {
      setPicking(false);
      void run(
        "start",
        async () => {
          await setPassage({
            sessionId,
            section: anchor.section,
            start: anchor.start,
            startWord: 0,
            end: endFrom(anchor.start, isPdf),
          });
          toast.success("Reading starts there.", { id: "pick-start" });
        },
        "The starting point couldn't be set.",
      );
    },
    [endFrom, isPdf, run, sessionId, setPassage],
  );

  /**
   * The host or a moderator shares the open book: the file is uploaded for this session,
   * so participants can read it here without their own copy.
   */
  const shareOpenedBook = useCallback(async () => {
    const book = readerRef.current?.getOpenBook();
    if (!book) return;
    autoSharedRef.current = bookId(book);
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
      toast.success("Everyone in the room can open this book now.");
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
        startWord: 0,
        end: endFrom(anchor.start, book.format === "pdf"),
      }).catch(() => {});
    }
  }, [bookMatches, generateUploadUrl, passage, endFrom, sessionId, setPassage, shareBook]);

  /** Open a book from My Books; the host's goes to the room like any opened file. */
  const openShelfBook = useCallback((book: StoredBook) => {
    readerRef.current?.openBook(book);
  }, []);

  /** Download the room's book and open it, for everyone who doesn't have it open yet. */
  const openRoomBook = useCallback(async () => {
    if (!sharedBook || !roomBookUrl) return;
    autoOpenedRef.current = bookId(sharedBook);
    setRoomBookState("loading");
    try {
      readerRef.current?.openBook(await downloadRoomBook(roomBookUrl, sharedBook));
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

  // The host's book goes to the room by itself: when no book is shared yet, or the
  // shared book is this one but its file isn't uploaded. A different book is only
  // switched when the host asks, from the settings menu.
  const openedId = openedBook ? bookId(openedBook) : null;
  const needsUpload =
    isHostOrMod &&
    !isSessionEnded &&
    reading !== undefined &&
    Boolean(openedBook) &&
    (!sharedBook || (bookMatches && !sharedBook.hasFile));
  useEffect(() => {
    if (!needsUpload || !openedId || busy !== null) return;
    if (autoSharedRef.current === openedId) return;
    void shareOpenedBook();
  }, [busy, needsUpload, openedId, shareOpenedBook]);

  const saveWord = useCallback(
    async (selection: SelectedWord) => {
      await addWord({ sessionId, word: selection.word, context: selection.context || undefined });
    },
    [addWord, sessionId],
  );

  const ownWords = useMemo(
    () => (words && viewerUserId ? words.filter((word) => word.userId === viewerUserId) : undefined),
    [words, viewerUserId],
  );
  const wordsSavedCount = ownWords?.length;
  const savedWords = useMemo(() => new Set(ownWords?.map((word) => wordKey(word.word))), [ownWords]);
  const saveWordHint = isSessionEnded
    ? "This session has ended, so words can't be saved."
    : !isParticipant
      ? "Join the session to save words."
      : undefined;

  const partLabel = focus
    ? isPdf
      ? focus.start === focus.end
        ? `Page ${focus.start}`
        : `Pages ${focus.start}–${focus.end}`
      : wordCount > 0
        ? `${wordCount} ${wordCount === 1 ? "word" : "words"}`
        : null
    : null;
  // One step shorter or longer for each reader's part: pages for a PDF, words for an EPUB.
  const partSize = isPdf
    ? { now: passageSize, step: 1, min: 1, max: 20, unit: "page" }
    : { now: partWords, step: 50, min: 50, max: 600, unit: "word" };
  const partSizeText = `${isPdf ? "" : "About "}${partSize.now} ${partSize.unit}${partSize.now === 1 ? "" : "s"} per turn`;
  const partStepText = isPdf ? "One page" : `${partSize.step} words`;
  const changePartSize = (direction: -1 | 1) => {
    const size = Math.min(partSize.max, Math.max(partSize.min, partSize.now + direction * partSize.step));
    void run(
      "size",
      () => setSettings({ sessionId, ...(isPdf ? { passageSize: size } : { passageWords: size }) }),
      "The part size couldn't change.",
    );
  };

  const canShare = isHostOrMod && !isSessionEnded && Boolean(openedBook);
  const shareLabel = !sharedBook
    ? "Share the book with the room"
    : !bookMatches
      ? "Switch the room to this book"
      : !sharedBook.hasFile
        ? "Upload the book for the room"
        : null;

  // One clear action: the reader says they are done; otherwise the host moves the turn on.
  const primaryAction =
    isSessionEnded
      ? null
      : viewerIsReading
        ? {
            label: doneLocked ? `Done reading · ${formatDuration(remainingMs)}` : "Done reading",
            busyKey: "finish",
            icon: <Check aria-hidden="true" />,
            disabled: false,
            locked: doneLocked,
            onClick: finishTurn,
          }
        : isHostOrMod
          ? {
              label: currentReader ? "Next reader" : "Start reading",
              busyKey: "next",
              icon: <SkipForward aria-hidden="true" />,
              disabled: !currentReader && !nextReader,
              locked: false,
              onClick: () =>
                void run("next", () => advanceQueue({ sessionId }), "The queue couldn't move on."),
            }
          : null;

  // Every reader has a setting of their own once there is a part to show.
  const showSettings = !isSessionEnded && (isHostOrMod || (canMovePart && bookMatches) || hasFocusText);
  const keepOpen = (event: Event) => event.preventDefault();

  const sessionBar = (
    <div className="@container flex flex-col gap-1.5 px-2 py-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <div
          className={cn(
            "flex min-w-0 items-center gap-2.5 rounded-md border-l-4 px-3 py-1.5",
            viewerIsReading
              ? "border-[#c99700] bg-[#ffd24a] text-black"
              : "border-primary/50 bg-muted/70 text-foreground group-data-[present=true]/reader:border-[#c99700] group-data-[present=true]/reader:bg-[#ffd24a] group-data-[present=true]/reader:text-black",
          )}
          aria-live="polite"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-2 shrink-0 rounded-full",
              currentReader
                ? viewerIsReading
                  ? "bg-black"
                  : "bg-primary motion-safe:animate-pulse group-data-[present=true]/reader:bg-black"
                : "bg-muted-foreground/50",
            )}
          />
          <div className="min-w-0 leading-tight">
            <p
              className={cn(
                "truncate text-[11px] font-semibold uppercase tracking-wide",
                viewerIsReading ? "text-black/70" : "text-muted-foreground group-data-[present=true]/reader:text-black/70",
              )}
            >
              {currentReader ? (viewerIsReading ? `Your turn, ${currentReader.name}` : "Reading now") : "Waiting to start"}
            </p>
            <p className="truncate text-base font-bold">
              {currentReader ? (viewerIsReading ? "Read the highlighted part" : currentReader.name) : "No one is reading yet"}
            </p>
          </div>
          {partLabel ? (
            <span
              className={cn(
                "hidden shrink-0 rounded-sm px-2 py-0.5 text-xs font-medium sm:inline",
                viewerIsReading ? "bg-black/10" : "bg-background/70 group-data-[present=true]/reader:bg-black/10",
              )}
            >
              {partLabel}
            </span>
          ) : null}
        </div>

        {nextReader ? (
          <p className="min-w-0 truncate text-xs text-muted-foreground">
            Up next:{" "}
            {/* The name also for the viewer: people watching a shared screen would read "you" as themselves. */}
            <span className="font-semibold text-foreground">{nextReader.name}</span>
            {viewerIsNext ? " (you)" : null}
          </p>
        ) : null}

        <div className={cn("ml-auto flex flex-wrap items-center justify-end gap-1", HIDES_WHEN_IDLE)}>
          {focus ? (
            <Button
              type="button"
              variant="ghost"
              title="Turn the book to the part being read"
              onClick={() => setJumpToken((t) => t + 1)}
            >
              <LocateFixed aria-hidden="true" />
              Go to the part
            </Button>
          ) : null}

          {canPick ? (
            <Button
              type="button"
              variant={picking ? "secondary" : "ghost"}
              aria-pressed={picking}
              title="Pick where reading starts"
              disabled={busy !== null}
              onClick={() => setPicking((value) => !value)}
            >
              <MousePointerClick aria-hidden="true" />
              {picking ? "Picking…" : "Pick start"}
            </Button>
          ) : null}

          {canShowTurnView && !showTurnView ? (
            <Button
              type="button"
              variant="ghost"
              aria-label="Show the part full screen"
              title="Show the part full screen"
              onClick={openTurnView}
            >
              <Maximize2 aria-hidden="true" />
              <span className="@3xl:hidden">Full screen</span>
              <span className="hidden @3xl:inline">Show the part full screen</span>
            </Button>
          ) : null}

          {primaryAction ? (
            <Button
              type="button"
              disabled={busy !== null || primaryAction.disabled}
              aria-disabled={primaryAction.locked || undefined}
              title={primaryAction.locked ? "Read your whole part first" : undefined}
              className={cn("tabular-nums", primaryAction.locked && "cursor-not-allowed opacity-60")}
              onClick={primaryAction.onClick}
            >
              {busy === primaryAction.busyKey ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                primaryAction.icon
              )}
              {primaryAction.label}
            </Button>
          ) : null}

          {showSettings ? (
            // The menu would sit under the full-screen part and block it, so it closes first.
            <DropdownMenu open={settingsOpen && !showTurnView} onOpenChange={setSettingsOpen}>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label="Reading settings"
                  title="Reading settings"
                >
                  {busy === "share" ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Settings2 aria-hidden="true" />
                  )}
                  <span className="hidden @3xl:inline">Settings</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-72"
                onCloseAutoFocus={(event) => {
                  if (showTurnView) event.preventDefault();
                }}
              >
                {canPick ? (
                  <DropdownMenuItem disabled={busy !== null} onSelect={() => setPicking(true)}>
                    <MousePointerClick aria-hidden="true" />
                    Pick where reading starts
                  </DropdownMenuItem>
                ) : null}

                {canShare && shareLabel ? (
                  <DropdownMenuItem disabled={busy !== null} onSelect={() => void shareOpenedBook()}>
                    <BookCheck aria-hidden="true" />
                    {busy === "share" ? "Uploading…" : shareLabel}
                  </DropdownMenuItem>
                ) : null}

                {isHostOrMod && sharedBook ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>
                      {partSizeText}
                    </DropdownMenuLabel>
                    <DropdownMenuItem
                      disabled={busy !== null || partSize.now <= partSize.min}
                      onSelect={(event) => {
                        keepOpen(event);
                        changePartSize(-1);
                      }}
                    >
                      <Minus aria-hidden="true" />
                      {partStepText} less
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={busy !== null || partSize.now >= partSize.max}
                      onSelect={(event) => {
                        keepOpen(event);
                        changePartSize(1);
                      }}
                    >
                      <Plus aria-hidden="true" />
                      {partStepText} more
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuCheckboxItem
                      checked={Boolean(reading?.focusBlur)}
                      disabled={busy !== null}
                      onSelect={keepOpen}
                      onCheckedChange={(checked) =>
                        void run(
                          "blur",
                          () => setSettings({ sessionId, focusBlur: checked }),
                          "The setting couldn't change.",
                        )
                      }
                    >
                      Blur outside the part
                    </DropdownMenuCheckboxItem>
                    <DropdownMenuCheckboxItem
                      checked={allowPartFullScreen}
                      disabled={busy !== null}
                      onSelect={keepOpen}
                      onCheckedChange={(checked) =>
                        void run(
                          "allow-fullscreen",
                          () => setSettings({ sessionId, allowPartFullScreen: checked }),
                          "The setting couldn't change.",
                        )
                      }
                    >
                      Allow the part full screen
                    </DropdownMenuCheckboxItem>
                    <DropdownMenuCheckboxItem
                      checked={allowPartFullScreen && showEveryonePartFullScreen}
                      disabled={busy !== null || !allowPartFullScreen}
                      onSelect={keepOpen}
                      onCheckedChange={(checked) =>
                        void run(
                          "everyone-fullscreen",
                          () =>
                            setSettings({
                              sessionId,
                              showEveryonePartFullScreen: checked,
                            }),
                          "The setting couldn't change.",
                        )
                      }
                    >
                      Show everyone&apos;s part full screen
                    </DropdownMenuCheckboxItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel>Reading time before Done reading</DropdownMenuLabel>
                    <DropdownMenuRadioGroup
                      value={pace}
                      onValueChange={(value) =>
                        void run(
                          "pace",
                          () => setSettings({ sessionId, readingPace: value as ReadingPace }),
                          "The reading time couldn't change.",
                        )
                      }
                    >
                      {READING_PACES.map((level) => (
                        <DropdownMenuRadioItem
                          key={level.value}
                          value={level.value}
                          disabled={busy !== null}
                          onSelect={keepOpen}
                          className="flex-col items-start gap-0"
                        >
                          <span className="font-medium">{level.label}</span>
                          <span className="text-xs text-muted-foreground">{level.hint}</span>
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </>
                ) : null}

                {hasFocusText ? (
                  <>
                    {canPick || isHostOrMod ? <DropdownMenuSeparator /> : null}
                    <DropdownMenuLabel>Only for you</DropdownMenuLabel>
                    <DropdownMenuCheckboxItem
                      checked={partFullScreenOn}
                      disabled={!allowPartFullScreen}
                      onSelect={keepOpen}
                      onCheckedChange={changePartFullScreen}
                      className="flex-col items-start gap-0"
                    >
                      Show the part full screen
                      {allowPartFullScreen ? null : (
                        <span className="text-xs text-muted-foreground">
                          {isHostOrMod ? "Off for this session" : "The host turned it off for this session"}
                        </span>
                      )}
                    </DropdownMenuCheckboxItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>


      {sharedBook && openedBook && !bookMatches ? (
        <p
          role="status"
          className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted px-2.5 py-1.5 text-xs text-foreground"
        >
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          The room is reading “{sharedBook.name}”.
          {roomBookUrl ? (
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => void openRoomBook()}
            >
              Open the room&apos;s book
            </button>
          ) : isHostOrMod ? (
            " Switch the room to this book from the settings menu."
          ) : (
            " Open the same file to follow the part."
          )}
        </p>
      ) : null}
    </div>
  );

  // What the empty reader says depends on whether the room's file can be opened from here.
  const canOpenRoomBook = Boolean(sharedBook && roomBookUrl);
  // Without the room's file, the viewer's own books (My Books) can be opened in one tap:
  // the session's book first, then the others kept on this device or on the server.
  const shelfPicker = useShelfBookPicker({
    enabled: !openedBook && !canOpenRoomBook,
    bookTitle,
    authorName,
    file: sharedBook,
    onOpen: openShelfBook,
  });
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
        ? "Open a PDF or EPUB. It is uploaded once, so everyone in the session can read it here without their own copy. The file is deleted when the session ends."
        : "You can still open one of your own and read along.";
  const emptyAction = !canOpenRoomBook ? (
    <RelatedShelfBookButton picker={shelfPicker} primary />
  ) : (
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
  );
  const emptyHint = !canOpenRoomBook ? <ShelfBookList picker={shelfPicker} /> : null;

  return (
    <>
    <BookReader
      compact
      fill
      className={className}
      suggestShareView={isHostOrMod && !isSessionEnded && Boolean(currentReader)}
      focus={focus}
      partWords={partWords}
      blurOutside={blurOutside}
      jumpToken={focus ? jumpToken : undefined}
      onFocusNormalized={handleNormalized}
      onBookChange={setOpenedBook}
      sessionBar={sessionBar}
      pageOverlay={
        picking ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md border border-[#e0a800]/70 bg-[#fff4cc] py-1.5 pl-3 pr-1.5 text-sm text-[#3d2f00] shadow-md"
          >
            <MousePointerClick className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0">
              {sharedBook?.format === "pdf"
                ? "Tap the page where reading starts"
                : "Tap the paragraph where reading starts"}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-[#3d2f00] hover:bg-[#3d2f00]/10"
              onClick={cancelPick}
            >
              Cancel
            </Button>
          </div>
        ) : null
      }
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyAction={emptyAction}
      emptyHint={emptyHint}
      onSaveWord={saveWordHint ? undefined : saveWord}
      saveWordHint={saveWordHint}
      savedWords={savedWords}
      wordsSavedCount={isParticipant ? wordsSavedCount : undefined}
      readerRef={readerRef}
      sidePanel={<PresentQueuePanel queue={queue} viewerUserId={viewerUserId} />}
      sidePanelLabel="Queue"
      sidePanelCount={waitingCount}
      onFocusText={handleFocusText}
      picking={picking}
      onPick={pickStart}
      onPickCancel={cancelPick}
    />
    {showTurnView ? (
      <TurnFocusView
        paragraphs={focusText}
        partLabel={isPdf ? partLabel : null}
        wordCount={wordCount}
        requiredMs={requiredMs}
        remainingMs={remainingMs}
        reader={currentReader ? { name: currentReader.name, isViewer: viewerIsReading } : null}
        nextReaderName={nextReader?.name ?? null}
        viewerIsNext={viewerIsNext}
        stayOpen={stayOpen}
        busy={busy === "finish"}
        moveOn={
          primaryAction && !viewerIsReading
            ? {
                label: primaryAction.label,
                busy: busy === primaryAction.busyKey,
                disabled: busy !== null || primaryAction.disabled,
                onClick: primaryAction.onClick,
              }
            : null
        }
        reducedMotion={reducedMotion}
        language={bookLanguage}
        wordsSavedCount={isParticipant ? wordsSavedCount : undefined}
        onSaveWord={saveWordHint ? undefined : saveWord}
        saveWordHint={saveWordHint}
        savedWords={savedWords}
        onStayOpenChange={changeStayOpen}
        onDone={finishTurn}
        onClose={closeTurnView}
      />
    ) : null}
    </>
  );
}
