"use client";

import { useConvex, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  BookCheck,
  BookOpen,
  Check,
  Loader2,
  LocateFixed,
  Maximize2,
  MousePointerClick,
  RotateCcw,
  SkipForward,
  TriangleAlert,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { canReadNext, nextInTurn } from "../../../../convex/lib/turnOrder";
import { type FocusPassage, type PassageAnchor, samePassage } from "../lib/passage";
import { DEFAULT_PART_WORDS } from "../../../../convex/lib/readingParts";
import type { StoredBook } from "../lib/readerStorage";
import { bookId, downloadBook, sameBook } from "../lib/roomBook";
import type { RoomPages } from "../lib/roomPages";
import { RoomBookSupply, shareWithRoom } from "../lib/sendRoomBook";
import { findOwnCopy } from "../lib/serverBookFile";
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
import { PartSettings } from "./PartSettings";
import { PresentQueuePanel } from "./PresentQueuePanel";
import { RelatedShelfBookButton, ShelfBookList, useShelfBookPicker } from "./ShelfBookPicker";
import { keepOpen, PartItems, PickHint, type TurnAction, TurnBar } from "./TurnBar";
import { TurnFocusView } from "./TurnFocusView";
import type { SelectedWord } from "./types";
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
  /** Where the room has places for what belongs to the book but isn't on its page. */
  slots: {
    /** The one main button, beside the cards. */
    action: HTMLElement | null;
    /** The book's tools, in the "Book" sheet. */
    bookTools: HTMLElement | null;
    /** How the room reads, in the "Room" sheet. */
    partSettings: HTMLElement | null;
  };
  /** The reader went back to the page, so an open sheet can go away. */
  onLeaveTools: () => void;
};

/** How long the host's first page is waited for before the room's first part is set there. */
const START_TRIES = 40;
const START_GAP_MS = 250;

function errorText(error: unknown, fallback: string) {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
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
  slots,
  onLeaveTools,
}: SessionReaderProps) {
  const reading = useQuery(api.reading.getReadingStateServer, { sessionId });
  const words = useQuery(api.sessionWords.listWordsServer, isParticipant ? { sessionId } : "skip");
  const convex = useConvex();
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
  // Someone without the file gets the pages around the part, which move on with the room.
  const inRoomNow = isParticipant && !isSessionEnded;
  const pages = useQuery(
    api.roomBook.getRoomPagesServer,
    inRoomNow && sharedBook?.hasPages ? { sessionId } : "skip",
  );
  const look = useQuery(
    api.roomBook.getRoomBookLookServer,
    pages ? { sessionId, roomBookId: pages.roomBookId } : "skip",
  );
  const roomPages = useMemo<RoomPages | null>(
    () => (pages && look ? { title: sharedBook?.name ?? "", look, pages } : null),
    [look, pages, sharedBook?.name],
  );
  // A Free book is in the public domain: everyone in the room can open all of it.
  const freeBookUrl = useQuery(
    api.roomBook.getFreeBookUrlServer,
    inRoomNow && sharedBook?.isFree ? { sessionId } : "skip",
  );
  const canOpenRoomBook = Boolean(sharedBook && (freeBookUrl || roomPages));
  const [roomBookState, setRoomBookState] = useState<"idle" | "loading" | "error">("idle");
  const autoOpenedRef = useRef<string | null>(null);
  // The book the host's device already tried to share, so it is shared once.
  const autoSharedRef = useRef<string | null>(null);
  const passage = reading?.passage ?? null;
  const hasPartRef = useRef(false);
  useEffect(() => {
    hasPartRef.current = bookMatches && passage !== null;
  }, [bookMatches, passage]);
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
   * The host or a moderator shares the open book. Its file stays on this device; the room
   * gets the pages around the part being read, so participants need no copy of their own.
   */
  const shareOpenedBook = useCallback(async () => {
    const book = readerRef.current?.getOpenBook();
    if (!book) return;
    autoSharedRef.current = bookId(book);
    setBusy("share");
    let shared = false;
    try {
      await shareWithRoom(convex, sessionId, book);
      shared = true;
      autoOpenedRef.current = bookId(book);
      toast.success("Everyone in the room can read along now.");
    } catch (error) {
      toast.error(errorText(error, "The book couldn't be shared with the room. Try again."));
    } finally {
      setBusy(null);
    }
    if (!shared || (bookMatches && passage)) return;
    // Start the first part where the host is looking. Sharing can be done before the host's
    // own first page is drawn, so give that a moment; a start picked meanwhile stays.
    let anchor: PassageAnchor | null = null;
    for (let tries = 0; !anchor && tries < START_TRIES; tries += 1) {
      if (tries > 0) await new Promise((resolve) => setTimeout(resolve, START_GAP_MS));
      if (readerRef.current?.getOpenBook() !== book) return;
      anchor = (await readerRef.current.getVisibleStart?.().catch(() => null)) ?? null;
    }
    if (anchor && !hasPartRef.current) {
      await setPassage({
        sessionId,
        section: anchor.section,
        start: anchor.start,
        startWord: 0,
        end: endFrom(anchor.start, book.format === "pdf"),
      }).catch(() => {});
    }
  }, [bookMatches, convex, passage, endFrom, sessionId, setPassage]);

  // While the host has the room's book open here, this device sends the pages it still misses.
  const suppliesRoom = isHostOrMod && !isSessionEnded && bookMatches && !openedBook?.inRoom && Boolean(sharedBook?.hasPages);
  const needs = useQuery(api.roomBook.getRoomBookNeedsServer, suppliesRoom ? { sessionId } : "skip");
  const supplyRef = useRef<RoomBookSupply | null>(null);
  useEffect(() => {
    const book = suppliesRoom ? readerRef.current?.getOpenBook() : null;
    if (!book) return;
    const supply = new RoomBookSupply(convex, book);
    supplyRef.current = supply;
    return () => {
      supply.close();
      supplyRef.current = null;
    };
  }, [convex, suppliesRoom]);
  useEffect(() => {
    if (needs !== undefined) supplyRef.current?.update(needs);
  }, [needs, suppliesRoom]);

  /** Open a book from My Books; the host's goes to the room like any opened file. */
  const openShelfBook = useCallback(
    (book: StoredBook) => {
      // The host's is kept as the last book, so a reload finds its file again.
      readerRef.current?.openBook(book, { remember: isHostOrMod });
    },
    [isHostOrMod],
  );

  /**
   * Open the room's book, for everyone who doesn't have it open yet: their own copy when this
   * device has one, since that is the whole book, else what the room gives them.
   */
  const openRoomBook = useCallback(async () => {
    if (!sharedBook) return;
    autoOpenedRef.current = bookId(sharedBook);
    setRoomBookState("loading");
    try {
      const own = await findOwnCopy(sharedBook, () => convex.query(api.books.listMyBooksServer, {})).catch(() => null);
      if (own) readerRef.current?.openBook(own);
      else if (freeBookUrl) readerRef.current?.openBook(await downloadBook(freeBookUrl, sharedBook));
      else readerRef.current?.openRoomPages(sharedBook);
      setRoomBookState("idle");
    } catch {
      setRoomBookState("error");
    }
  }, [convex, freeBookUrl, sharedBook]);

  // Open the room's book by itself once per book, so readers see it as soon as they join.
  // Someone who closes it keeps it closed until they choose to open it again.
  const sharedId = sharedBook ? bookId(sharedBook) : null;
  useEffect(() => {
    if (!sharedId || !canOpenRoomBook || bookMatches) return;
    if (autoOpenedRef.current === sharedId) return;
    void openRoomBook();
  }, [bookMatches, canOpenRoomBook, openRoomBook, sharedId]);

  // The host's book goes to the room by itself: when no book is shared yet, or the
  // shared book is this one but the room has no pages of it. A different book is only
  // switched when the host asks, from the settings menu.
  const openedId = openedBook ? bookId(openedBook) : null;
  const hasFileHere = Boolean(openedBook) && !openedBook?.inRoom;
  const roomCanRead = Boolean(sharedBook?.hasPages || sharedBook?.isFree);
  const needsSharing =
    isHostOrMod && !isSessionEnded && reading !== undefined && hasFileHere && (!sharedBook || (bookMatches && !roomCanRead));
  useEffect(() => {
    if (!needsSharing || !openedId || busy !== null) return;
    if (autoSharedRef.current === openedId) return;
    void shareOpenedBook();
  }, [busy, needsSharing, openedId, shareOpenedBook]);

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
  const changePartSize = (size: number) =>
    void run(
      "size",
      () => setSettings({ sessionId, ...(isPdf ? { passageSize: size } : { passageWords: size }) }),
      "The part size couldn't change.",
    );

  const canShare = isHostOrMod && !isSessionEnded && hasFileHere;
  const shareLabel = !sharedBook
    ? "Share the book with the room"
    : !bookMatches
      ? "Switch the room to this book"
      : !roomCanRead
        ? "Share the book with the room"
        : null;

  // One clear action: the reader says they are done; otherwise the host moves the turn on.
  const primaryAction: TurnAction | null =
    isSessionEnded
      ? null
      : viewerIsReading
        ? {
            label: doneLocked ? `Done reading · ${formatDuration(remainingMs)}` : "Done reading",
            busy: busy === "finish",
            icon: <Check aria-hidden="true" />,
            disabled: busy !== null,
            locked: doneLocked,
            onClick: finishTurn,
          }
        : isHostOrMod
          ? {
              label: currentReader ? "Next reader" : "Start reading",
              busy: busy === "next",
              icon: <SkipForward aria-hidden="true" />,
              disabled: busy !== null || (!currentReader && !nextReader),
              onClick: () =>
                void run("next", () => advanceQueue({ sessionId }), "The queue couldn't move on."),
            }
          : null;

  // Every reader has a setting of their own once there is a part to show.
  const showSettings = !isSessionEnded && (isHostOrMod || (canMovePart && bookMatches) || hasFocusText);

  const settingsItems = (
    <>
      {canPick ? (
        <DropdownMenuItem disabled={busy !== null} onSelect={() => setPicking(true)}>
          <MousePointerClick aria-hidden="true" />
          Pick where reading starts
        </DropdownMenuItem>
      ) : null}

      {canShare && shareLabel ? (
        <DropdownMenuItem disabled={busy !== null} onSelect={() => void shareOpenedBook()}>
          <BookCheck aria-hidden="true" />
          {busy === "share" ? "Sharing…" : shareLabel}
        </DropdownMenuItem>
      ) : null}

      {isHostOrMod && sharedBook ? (
        <>
          <DropdownMenuSeparator />
          <PartItems
            isPdf={isPdf}
            size={isPdf ? passageSize : partWords}
            blur={Boolean(reading?.focusBlur)}
            disabled={busy !== null}
            onSize={changePartSize}
            onBlur={(checked) =>
              void run(
                "blur",
                () => setSettings({ sessionId, focusBlur: checked }),
                "The setting couldn't change.",
              )
            }
          />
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
    </>
  );

  const notices = (
    <>
      {sharedBook && openedBook && !bookMatches ? (
        <p
          role="status"
          className="flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-muted px-2.5 py-1.5 text-xs text-foreground"
        >
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          The room is reading “{sharedBook.name}”.
          {canOpenRoomBook ? (
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => void openRoomBook()}
            >
              Open the room&apos;s book
            </button>
          ) : isHostOrMod ? (
            " Switch the room to this book under Book."
          ) : (
            " Open the same file to follow the part."
          )}
        </p>
      ) : null}
      {/* A PDF's pages come from the host's device, so without the file the room runs out of them. */}
      {isHostOrMod && !isSessionEnded && openedBook?.inRoom && isPdf ? (
        <p role="status" className="flex items-center gap-1.5 rounded-md border border-border bg-muted px-2.5 py-1.5 text-xs text-foreground">
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          New pages reach the room from a device that has this PDF. Keep it open on yours, or open it here with Change book.
        </p>
      ) : null}
    </>
  );

  // In screen share view the cards are out of sight, so the turn stands above the page.
  const sessionBar = (
    <TurnBar
      reader={currentReader ? { name: currentReader.name, isViewer: viewerIsReading } : null}
      next={nextReader ? { name: nextReader.name, isViewer: viewerIsNext } : null}
      partLabel={partLabel}
      onGoToPart={focus ? () => setJumpToken((token) => token + 1) : undefined}
      pick={
        canPick
          ? { picking, disabled: busy !== null, onToggle: () => setPicking((value) => !value) }
          : undefined
      }
      onShowPart={canShowTurnView && !showTurnView ? openTurnView : undefined}
      action={primaryAction}
      settings={
        showSettings
          ? {
              // The menu would sit under the full-screen part and block it, so it closes first.
              open: settingsOpen && !showTurnView,
              onOpenChange: setSettingsOpen,
              busy: busy === "share",
              keepFocus: showTurnView,
              items: settingsItems,
            }
          : undefined
      }
    >
      {notices}
    </TurnBar>
  );

  // What the empty reader says depends on whether the room's book can be opened from here.
  // Without it, the viewer's own books (My Books) can be opened in one tap:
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
        ? "The room's book couldn't be opened"
        : `This room reads “${sharedBook!.name}”`
    : sharedBook
      ? `This room reads “${sharedBook.name}”`
      : isHostOrMod
        ? "Open the book for this session"
        : "The host hasn't picked the book yet";
  const emptyDescription = canOpenRoomBook
    ? roomBookState === "error"
      ? "Check your connection and try again, or open your own copy."
      : "You can read along here without your own copy. You see the pages around the part being read."
    : sharedBook
      ? roomCanRead && !isParticipant
        ? "Join the session to open the room's book here."
        : `Open your own copy of that ${sharedBook.format.toUpperCase()} file to follow the part.`
      : isHostOrMod
        ? "Open a PDF or EPUB you have the right to share. The file stays on your device. People in the session see the pages around the part being read, and those are deleted when it ends."
        : "You can still open one of your own and read along.";
  const emptyAction = !canOpenRoomBook ? (
    shelfPicker.choices?.related ? <RelatedShelfBookButton picker={shelfPicker} primary /> : null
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
        <BookOpen aria-hidden="true" />
      )}
      {roomBookState === "loading"
        ? "Opening…"
        : roomBookState === "error"
          ? "Try again"
          : "Open the room's book"}
    </Button>
  );
  const emptyHint = !canOpenRoomBook ? <ShelfBookList picker={shelfPicker} /> : null;

  const changeSetting = (label: string, patch: Omit<Parameters<typeof setSettings>[0], "sessionId">) =>
    void run(label, () => setSettings({ sessionId, ...patch }), "The setting couldn't change.");

  const mainButton = primaryAction ? (
    <button
      type="button"
      data-turn={viewerIsReading || undefined}
      disabled={primaryAction.disabled}
      aria-disabled={primaryAction.locked || undefined}
      title={primaryAction.locked ? "Read your whole part first" : undefined}
      onClick={primaryAction.onClick}
    >
      {primaryAction.busy ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
      {primaryAction.label}
    </button>
  ) : null;

  const moreTools = (
    <>
      {canPick ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy !== null}
          onClick={() => {
            setPicking(true);
            onLeaveTools();
          }}
        >
          <MousePointerClick aria-hidden="true" />
          Pick where reading starts
        </Button>
      ) : null}
      {canShowTurnView && !showTurnView ? (
        <Button type="button" size="sm" variant="ghost" onClick={openTurnView}>
          <Maximize2 aria-hidden="true" />
          Show the part full screen
        </Button>
      ) : null}
      {canShare && shareLabel ? (
        <Button type="button" size="sm" disabled={busy !== null} onClick={() => void shareOpenedBook()}>
          <BookCheck aria-hidden="true" />
          {busy === "share" ? "Sharing…" : shareLabel}
        </Button>
      ) : null}
    </>
  );

  const pageFoot = (
    <>
      {partLabel ? <span className="hidden text-[13px] text-muted-foreground sm:inline">· part: {partLabel}</span> : null}
      {focus ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          title="Turn the book to the part being read"
          onClick={() => setJumpToken((token) => token + 1)}
        >
          <LocateFixed aria-hidden="true" />
          Go to the part
        </Button>
      ) : null}
    </>
  );

  return (
    <>
    {slots.action && mainButton ? createPortal(mainButton, slots.action) : null}
    {slots.bookTools && !openedBook
      ? createPortal(<p>No book is open yet. Once it lies on the table, its chapters and page look are here.</p>, slots.bookTools)
      : null}
    {slots.partSettings && showSettings
      ? createPortal(
          <PartSettings
            room={
              isHostOrMod && sharedBook
                ? {
                    isPdf,
                    size: isPdf ? passageSize : partWords,
                    blur: Boolean(reading?.focusBlur),
                    allowFullScreen: allowPartFullScreen,
                    everyoneFullScreen: showEveryonePartFullScreen,
                    pace,
                    disabled: busy !== null,
                    onSize: changePartSize,
                    onChange: changeSetting,
                  }
                : null
            }
            own={
              hasFocusText
                ? { isOn: partFullScreenOn, isAllowed: allowPartFullScreen, onChange: changePartFullScreen }
                : null
            }
          />,
          slots.partSettings,
        )
      : null}
    <BookReader
      table={{ tools: slots.bookTools, moreTools, pageFoot, onLeaveTools }}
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
        picking ? <PickHint isPdf={isPdf} onCancel={cancelPick} /> : notices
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
      roomPages={roomPages}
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
                busy: primaryAction.busy,
                disabled: primaryAction.disabled,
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
