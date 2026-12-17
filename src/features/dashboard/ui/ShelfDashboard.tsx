"use client";

import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invalidate } from "@react-three/fiber";
import { BookOpen, BookX, ChevronLeft, ChevronRight, LayoutList, Undo2, Volume2, VolumeX, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";

import { useBackgroundTheme } from "@/components/background/BackgroundProvider";
import { SUPPORT_URL } from "@/components/support/SupportBookJourneyCard";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CreateSessionModal } from "@/features/sessions/ui/CreateSessionModal";
import {
  buildSessionInviteUrl,
  buildSessionPathFromSessionId,
  buildSoloReadPathFromSessionId,
} from "@/features/sessions/lib/inviteLinks";
import { bookSeedFromSession, type BookSeed } from "@/features/sessions/lib/bookSeed";
import {
  playRoomSound,
  readRoomSoundOn,
  saveRoomSoundOn,
  startRoomAmbience,
  stopRoomAmbience,
} from "../lib/roomSounds";
import { loadBookInside, type BookInsideText } from "../lib/bookInside";
import type { ShelfBookItem, ShelfId, ShelfInside, ShelfZoom } from "../three/ShelfStage";
import { layoutInsidePages } from "../three/shelfTextures";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** three.js and the shelves load only when the 3D dashboard is used. */
const ShelfStage = lazy(() => import("../three/ShelfStage"));

const MAX_PER_SHELF = 40;
/** How close the camera starts to a bookcase you look at (0 far, 1 close). */
const FOCUS_ZOOM = 0.55;
const ZOOM_STEP = 0.2;

function hashSeed(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

/** The list queries send the whole session; these are the parts that say where its book file is. */
type BookFileFields = {
  sharedBook?: { format: "epub" | "pdf"; storageId?: string };
  passage?: { section: number; start: number; end: number };
};

function bookFileOf(session: object) {
  const fields = session as BookFileFields;
  const passage = fields.passage;
  return {
    format: fields.sharedBook?.storageId ? fields.sharedBook.format : undefined,
    passage: passage ? { section: passage.section, start: passage.start, end: passage.end } : undefined,
  };
}

const TIPS_ID = "extra:tips";
const SUPPORT_ID = "extra:support";
const CREATE_ID = "create:new";

/** What you can do with any session's book, next to entering its room. */
const BOOK_BUTTONS = [
  { id: "new-session", label: "New session" },
  { id: "read-alone", label: "Read by myself" },
];

/**
 * The dashboard as a room: sessions are books on two bookcases. The 3D part is
 * drawn by ShelfStage inside the room; this component holds the state and the
 * few plain controls on top (what you point at, what you hold, sound, list view).
 */
export function ShelfDashboard({ onUseList, isGuest }: { onUseList: () => void; isGuest: boolean | undefined }) {
  const router = useRouter();
  const { setStage } = useBackgroundTheme();
  const reducedMotion = useReducedMotion();
  const mine = useQuery(api.sessions.listMySessionsServer);
  const joined = useQuery(api.sessions.listJoinedSessionsServer);
  const live = useQuery(api.sessions.listPublicSessionsServer);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  // The dashboard opens at your own shelf, close enough to read the spines.
  const [focusShelf, setFocusShelf] = useState<ShelfId | null>("mine");
  const [zoom] = useState<ShelfZoom>(() => ({ goal: FOCUS_ZOOM, value: 0 }));
  const [createOpen, setCreateOpen] = useState(false);
  /** The book the new session starts with; null for the blank notebook. */
  const [createBook, setCreateBook] = useState<BookSeed | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const soundRef = useRef(true);
  soundRef.current = soundOn;

  useEffect(() => {
    setSoundOn(readRoomSoundOn());
  }, []);

  // The room tone may only start after a click or key press.
  useEffect(() => {
    const start = () => startRoomAmbience(soundRef.current);
    window.addEventListener("pointerdown", start, { once: true });
    window.addEventListener("keydown", start, { once: true });
    return () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
      stopRoomAmbience();
    };
  }, []);

  const books = useMemo<ShelfBookItem[]>(() => {
    const list: ShelfBookItem[] = [
      {
        id: CREATE_ID,
        shelf: "mine",
        kind: "create",
        title: "New session",
        seed: 1,
        color: "#efe4cc",
        page: { heading: "New session", lines: [], buttons: [] },
      },
    ];
    const mineSorted = [...(mine ?? [])].sort((a, b) =>
      a.status === b.status ? b.createdAt - a.createdAt : a.status === "active" ? -1 : 1,
    );
    for (const session of mineSorted.slice(0, MAX_PER_SHELF)) {
      const active = session.status === "active";
      const readers = session.participantCount;
      list.push({
        id: `mine:${session._id}`,
        shelf: "mine",
        kind: "session",
        title: session.title || session.bookTitle,
        subtitle: session.authorName ? `by ${session.authorName}` : undefined,
        coverUrl: session.bookCoverUrl,
        live: active,
        seed: hashSeed(session._id),
        source: {
          sessionId: session._id,
          ...bookFileOf(session),
          synopsis: session.synopsis,
          member: true,
          ended: !active,
        },
        page: {
          heading: active ? "You host this · live" : "You hosted this · ended",
          lines: [
            session.title && session.title !== session.bookTitle ? `Book: ${session.bookTitle}` : "",
            `${readers} ${readers === 1 ? "reader" : "readers"} joined`,
            active && session.currentReaderName ? `Reading now: ${session.currentReaderName}` : "",
            active && session.activeQueueCount ? `${session.activeQueueCount} in the turn order` : "",
            active && bookFileOf(session).passage ? "The marked lines on the right are being read now." : "",
          ].filter(Boolean),
          buttons: [
            { id: "enter", label: active ? "Enter the room" : "Open the room", primary: true },
            ...BOOK_BUTTONS,
            ...(active ? [{ id: "invite", label: "Copy invite link" }] : []),
            { id: "back", label: "Put it back" },
          ],
        },
      });
    }

    const seen = new Set<string>((mine ?? []).map((s) => s._id as string));
    const joinBooks: ShelfBookItem[] = [];
    for (const session of joined ?? []) {
      if (session.status !== "active" || seen.has(session._id)) continue;
      seen.add(session._id);
      joinBooks.push({
        id: `join:${session._id}`,
        shelf: "join",
        kind: "session",
        title: session.title || session.bookTitle,
        subtitle: session.authorName ? `by ${session.authorName}` : undefined,
        coverUrl: session.bookCoverUrl,
        live: true,
        seed: hashSeed(session._id),
        source: {
          sessionId: session._id,
          ...bookFileOf(session),
          synopsis: session.synopsis,
          member: true,
        },
        page: {
          heading: "You joined this · live",
          lines: [
            session.hostName ? `Hosted by ${session.hostName}` : "",
            session.title && session.title !== session.bookTitle ? `Book: ${session.bookTitle}` : "",
            bookFileOf(session).passage ? "The marked lines on the right are being read now." : "",
          ].filter(Boolean),
          buttons: [
            { id: "enter", label: "Enter the room", primary: true },
            ...BOOK_BUTTONS,
            { id: "back", label: "Put it back" },
          ],
        },
      });
    }
    for (const session of live ?? []) {
      if (seen.has(session.id)) continue;
      seen.add(session.id);
      joinBooks.push({
        id: `join:${session.id}`,
        shelf: "join",
        kind: "session",
        title: session.title || session.bookTitle,
        subtitle: session.authorName ? `by ${session.authorName}` : undefined,
        coverUrl: session.bookCoverUrl,
        live: true,
        seed: hashSeed(session.id),
        source: { sessionId: session.id, member: false },
        page: {
          heading: session.isPasscodeProtected ? "Live · needs a passcode" : "Live · open to join",
          lines: [
            `Hosted by ${session.hostName}`,
            `${session.memberCount} ${session.memberCount === 1 ? "reader" : "readers"} inside`,
          ],
          buttons: [
            { id: "enter", label: "Join this session", primary: true },
            ...BOOK_BUTTONS,
            { id: "back", label: "Put it back" },
          ],
        },
      });
    }
    list.push(...joinBooks.slice(0, MAX_PER_SHELF));

    list.push(
      {
        id: TIPS_ID,
        shelf: "mine",
        lowShelf: true,
        kind: "extra",
        title: "Quick tips",
        seed: 2,
        page: {
          heading: "Quick tips",
          lines: [
            "Share the invite link to bring readers in.",
            "The turn order updates live for everyone.",
            isGuest
              ? "Guest sessions are deleted when you sign out."
              : "Ended sessions are deleted after 7 days.",
          ],
          buttons: [{ id: "back", label: "Put it back" }],
        },
      },
      {
        id: SUPPORT_ID,
        shelf: "mine",
        lowShelf: true,
        kind: "extra",
        title: "Support BookJourney",
        seed: 3,
        color: "#b8893a",
        page: {
          heading: "Support",
          lines: ["BookJourney is free. A small tip keeps the rooms open."],
          buttons: [
            { id: "support", label: "Buy me a coffee", primary: true },
            { id: "back", label: "Put it back" },
          ],
        },
      },
    );
    return list;
  }, [mine, joined, live, isGuest]);

  const seedBySessionId = useMemo(
    () =>
      new Map<string, BookSeed>([
        ...(live ?? []).map((s) => [s.id, bookSeedFromSession({ ...s, _id: s.id })] as const),
        ...[...(joined ?? []), ...(mine ?? [])].map((s) => [s._id, bookSeedFromSession(s)] as const),
      ]),
    [mine, joined, live],
  );
  const bookById = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const selected = selectedId ? bookById.get(selectedId) ?? null : null;
  const hovered = hoveredId ? bookById.get(hoveredId) ?? null : null;
  const loading = mine === undefined || joined === undefined || live === undefined;
  const joinCount = books.filter((b) => b.shelf === "join").length;

  // The text inside the book in your hands: its shared file, read from where the group is.
  const source = selected?.source;
  const fileUrl = useQuery(
    api.reading.getSharedBookUrlServer,
    source?.member && source.format && !source.ended ? { sessionId: source.sessionId as Id<"sessions"> } : "skip",
  );
  const passageKey = source?.passage ? `${source.passage.section}:${source.passage.start}:${source.passage.end}` : "";
  const [insideText, setInsideText] = useState<{ key: string; text: BookInsideText | null; failed: boolean } | null>(
    null,
  );
  const insideKey = fileUrl && source?.format ? `${source.sessionId}|${passageKey}` : "";
  useEffect(() => {
    if (!insideKey || !fileUrl || !source?.format) return;
    let cancelled = false;
    loadBookInside(fileUrl, source.format, source.passage)
      .then((text) => {
        if (!cancelled) setInsideText({ key: insideKey, text, failed: false });
      })
      .catch(() => {
        if (!cancelled) setInsideText({ key: insideKey, text: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // passageKey stands for source.passage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insideKey, fileUrl]);

  const srcId = source?.sessionId;
  const srcMember = source?.member ?? false;
  const srcEnded = source?.ended ?? false;
  const srcFormat = source?.format;
  const srcSynopsis = source?.synopsis;
  const insideLayout = useMemo((): { pages: ShelfInside["pages"]; first: number; note?: string[] } | null => {
    if (!selectedId) return null;
    if (!srcId) return { pages: [{ lines: [] }], first: 0 };
    if (!srcMember) return { pages: [], first: 0, note: ["Join the session", "to read the book inside."] };
    if (srcEnded) return { pages: [], first: 0, note: ["This reading has ended,", "so its book is closed now."] };
    if (!srcFormat) {
      if (!srcSynopsis) return { pages: [], first: 0, note: ["The host hasn't added", "the book file yet."] };
      const about = layoutInsidePages([
        { text: "About this book", heading: true },
        { text: srcSynopsis },
        { text: "The host hasn't added the book file yet." },
      ]);
      return { pages: about.pages, first: 0 };
    }
    if (fileUrl === null) return { pages: [], first: 0, note: ["The book file isn't", "shared right now."] };
    const ready = insideText && insideText.key === insideKey ? insideText : null;
    if (!ready) return { pages: [], first: 0, note: ["Opening the book…"] };
    if (ready.failed || !ready.text || ready.text.paragraphs.length === 0) {
      return { pages: [], first: 0, note: ["This book couldn't be opened here.", "It still opens in the room."] };
    }
    const laid = layoutInsidePages(ready.text.paragraphs);
    return { pages: laid.pages, first: laid.firstCurrentPage };
  }, [selectedId, srcId, srcMember, srcEnded, srcFormat, srcSynopsis, insideText, insideKey, fileUrl]);

  const [insideIndex, setInsideIndex] = useState(0);
  const insideCount = insideLayout?.note ? 0 : insideLayout?.pages.length ?? 0;
  const insideCountRef = useRef(0);
  insideCountRef.current = insideCount;
  // A new book, or new text, opens where the group is reading.
  useEffect(() => {
    setInsideIndex(insideLayout?.first ?? 0);
  }, [insideLayout]);

  const inside = useMemo<ShelfInside | null>(
    () =>
      insideLayout
        ? { pages: insideLayout.pages, index: insideIndex, note: insideLayout.note }
        : null,
    [insideLayout, insideIndex],
  );

  const turnPage = useCallback((step: 1 | -1) => {
    setInsideIndex((prev) => {
      const next = Math.max(0, Math.min(insideCountRef.current - 1, prev + step));
      if (next !== prev) playRoomSound("page", soundRef.current);
      return next;
    });
  }, []);

  // A book that went away (session deleted) is put back.
  useEffect(() => {
    if (selectedId && !bookById.has(selectedId)) {
      setSelectedId(null);
      setOpened(false);
    }
  }, [selectedId, bookById]);

  const handleHover = useCallback((id: string | null) => {
    setHoveredId((prev) => {
      if (id && id !== prev) playRoomSound("hover", soundRef.current);
      return id;
    });
  }, []);

  const putBack = useCallback(() => {
    setSelectedId((prev) => {
      if (prev) playRoomSound("close", soundRef.current);
      return null;
    });
    setOpened(false);
  }, []);

  const handleSelect = useCallback(
    (id: string) => {
      if (id === CREATE_ID) {
        playRoomSound("open", soundRef.current);
        setCreateBook(null);
        setCreateOpen(true);
        return;
      }
      const book = bookById.get(id);
      if (!book) return;
      playRoomSound("slide", soundRef.current);
      setSelectedId(id);
      setOpened(false);
      setHoveredId(null);
      setFocusShelf(book.shelf);
    },
    [bookById],
  );

  const toggleOpen = useCallback(() => {
    setOpened((prev) => {
      playRoomSound(prev ? "close" : "open", soundRef.current);
      return !prev;
    });
  }, []);

  const handleAction = useCallback(
    (bookId: string, actionId: string) => {
      const sessionId = bookId.includes(":") && !bookId.startsWith("extra:") ? bookId.split(":")[1]! : null;
      if (actionId === "back") {
        putBack();
      } else if (actionId === "enter" && sessionId) {
        playRoomSound("open", soundRef.current);
        router.push(buildSessionPathFromSessionId(sessionId));
      } else if (actionId === "read-alone" && sessionId) {
        playRoomSound("open", soundRef.current);
        router.push(buildSoloReadPathFromSessionId(sessionId));
      } else if (actionId === "new-session" && sessionId) {
        const seed = seedBySessionId.get(sessionId);
        if (!seed) return;
        playRoomSound("open", soundRef.current);
        setCreateBook(seed);
        setCreateOpen(true);
      } else if (actionId === "invite" && sessionId) {
        const url = buildSessionInviteUrl(window.location.origin, sessionId);
        void navigator.clipboard
          .writeText(url)
          .then(() => toast.success("Invite link copied"))
          .catch(() => toast.error("The invite link couldn't be copied."));
      } else if (actionId === "support") {
        window.open(SUPPORT_URL, "_blank", "noopener,noreferrer");
      } else if (actionId === "page-next") {
        turnPage(1);
      } else if (actionId === "page-prev") {
        turnPage(-1);
      }
    },
    [putBack, router, seedBySessionId, turnPage],
  );

  const handleFocusShelf = useCallback((shelf: ShelfId | null) => {
    setFocusShelf(shelf);
    zoom.goal = shelf ? FOCUS_ZOOM : 0;
    invalidate();
    if (!shelf) {
      setSelectedId(null);
      setOpened(false);
    }
  }, [zoom]);

  const zoomBy = useCallback(
    (direction: 1 | -1) => {
      if (selectedId) return;
      if (direction > 0 && !focusShelf) {
        handleFocusShelf("mine");
        return;
      }
      if (direction < 0 && focusShelf && zoom.goal <= 0.001) {
        handleFocusShelf(null);
        return;
      }
      zoom.goal = Math.min(1, Math.max(0, zoom.goal + direction * ZOOM_STEP));
      invalidate();
    },
    [selectedId, focusShelf, handleFocusShelf, zoom],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // The Escape that closes a dialog has been used up by then.
      if (createOpen || event.defaultPrevented) return;
      const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable]");
      if (!typing && !event.metaKey && !event.ctrlKey && (event.key === "+" || event.key === "=")) {
        zoomBy(1);
        return;
      }
      if (!typing && !event.metaKey && !event.ctrlKey && (event.key === "-" || event.key === "_")) {
        zoomBy(-1);
        return;
      }
      if (!typing && opened && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
        event.preventDefault();
        turnPage(event.key === "ArrowRight" ? 1 : -1);
        return;
      }
      if (event.key !== "Escape") return;
      if (opened) toggleOpen();
      else if (selectedId) putBack();
      else if (focusShelf) setFocusShelf(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [opened, selectedId, focusShelf, createOpen, toggleOpen, putBack, zoomBy, turnPage]);

  const emptyJoinText = !loading && joinCount === 0 ? ["No live sessions", "right now"] : null;

  useEffect(() => {
    setStage(({ palette, isDark }) => (
      <Suspense fallback={null}>
        <ShelfStage
          palette={palette}
          isDark={isDark}
          books={books}
          emptyJoinText={emptyJoinText}
          hoveredId={hoveredId}
          selectedId={selectedId}
          opened={opened}
          inside={inside}
          focusShelf={focusShelf}
          reducedMotion={reducedMotion}
          onHover={handleHover}
          onSelect={handleSelect}
          onToggleOpen={toggleOpen}
          onAction={handleAction}
          onFocusShelf={handleFocusShelf}
          zoom={zoom}
        />
      </Suspense>
    ));
  }, [
    setStage,
    books,
    emptyJoinText,
    hoveredId,
    selectedId,
    opened,
    inside,
    focusShelf,
    reducedMotion,
    handleHover,
    handleSelect,
    toggleOpen,
    handleAction,
    handleFocusShelf,
    zoom,
  ]);

  useEffect(() => () => setStage(null), [setStage]);

  function toggleSound() {
    const next = !soundOn;
    setSoundOn(next);
    saveRoomSoundOn(next);
    if (next) startRoomAmbience(true);
  }

  const caption = hovered
    ? hovered.kind === "create"
      ? { title: "New session", hint: "Click the notebook to start a new reading" }
      : { title: hovered.title, hint: "Click to take it off the shelf" }
    : null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 flex flex-col items-center gap-3 px-4 pb-5">
      {/* What you point at */}
      {caption && !selected ? (
        <div className="rounded-md border border-border bg-card/92 px-4 py-2 text-center shadow-sm backdrop-blur-sm">
          <p className="font-display text-lg leading-tight text-foreground">{caption.title}</p>
          <p className="text-xs text-muted-foreground">{caption.hint}</p>
        </div>
      ) : null}

      {/* The book in your hands */}
      {selected ? (
        <div
          role="region"
          aria-label={`${selected.title}, taken off the shelf`}
          className="pointer-events-auto flex max-w-6xl flex-wrap items-center justify-center gap-2 rounded-md border border-border bg-card/94 px-3 py-2 shadow-md backdrop-blur-sm"
        >
          <div className="mr-1 min-w-0 max-w-64">
            <p className="truncate font-display text-base leading-tight text-foreground">{selected.title}</p>
            <p className="truncate text-xs text-muted-foreground">
              {opened
                ? insideCount > 1
                  ? `Page ${insideIndex + 1} of ${insideCount} · arrow keys turn the page`
                  : "Press a button on the page, or here"
                : "Drag the book to turn it, click it to open"}
            </p>
          </div>
          {selected.page.buttons
            .filter((button) => button.id !== "back")
            .map((button) => (
              <Button
                key={button.id}
                type="button"
                size="sm"
                variant={button.primary ? "default" : "outline"}
                onClick={() => handleAction(selected.id, button.id)}
              >
                {button.label}
              </Button>
            ))}
          {opened && insideCount > 1 ? (
            <>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={() => turnPage(-1)}
                disabled={insideIndex === 0}
                aria-label="Previous page"
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={() => turnPage(1)}
                disabled={insideIndex >= insideCount - 1}
                aria-label="Next page"
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </>
          ) : null}
          <Button type="button" size="sm" variant="ghost" onClick={toggleOpen} aria-pressed={opened}>
            {opened ? <BookX aria-hidden="true" /> : <BookOpen aria-hidden="true" />}
            {opened ? "Close book" : "Open book"}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={putBack}>
            <Undo2 aria-hidden="true" />
            Put back
          </Button>
        </div>
      ) : null}

      {/* Shelves, list view and sound */}
      <div className="pointer-events-auto flex w-full max-w-5xl items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-md border border-border bg-card/92 p-1 shadow-sm backdrop-blur-sm">
          <Button
            type="button"
            size="sm"
            variant={focusShelf === null ? "secondary" : "ghost"}
            onClick={() => handleFocusShelf(null)}
          >
            Whole room
          </Button>
          <Button
            type="button"
            size="sm"
            variant={focusShelf === "mine" ? "secondary" : "ghost"}
            onClick={() => handleFocusShelf("mine")}
          >
            My sessions
            <span className="tabular-nums text-muted-foreground">{mine?.length ?? "…"}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={focusShelf === "join" ? "secondary" : "ghost"}
            onClick={() => handleFocusShelf("join")}
          >
            Join a session
            <span className="tabular-nums text-muted-foreground">{loading ? "…" : joinCount}</span>
          </Button>
        </div>
        <div className="flex items-center gap-1 rounded-md border border-border bg-card/92 p-1 shadow-sm backdrop-blur-sm">
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            onClick={() => zoomBy(-1)}
            disabled={Boolean(selectedId) || !focusShelf}
            aria-label="Step back from the shelf"
            title="Step back (scroll down or press -)"
          >
            <ZoomOut aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            onClick={() => zoomBy(1)}
            disabled={Boolean(selectedId)}
            aria-label="Move closer to the shelf"
            title="Move closer (scroll up or press +)"
          >
            <ZoomIn aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            onClick={toggleSound}
            aria-pressed={soundOn}
            aria-label={soundOn ? "Turn room sounds off" : "Turn room sounds on"}
            title={soundOn ? "Room sounds on" : "Room sounds off"}
          >
            {soundOn ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onUseList}>
            <LayoutList aria-hidden="true" />
            List view
          </Button>
        </div>
      </div>

      {/* The same books for the keyboard and screen readers */}
      <nav aria-label="Books on the shelves" className="sr-only focus-within:not-sr-only pointer-events-auto">
        <ul className="flex max-w-5xl flex-wrap gap-1 rounded-md border border-border bg-card/94 p-2">
          {books.map((book) => (
            <li key={book.id}>
              <button
                type="button"
                className={cn(
                  "rounded-sm px-2 py-1 text-xs text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                  selectedId === book.id && "bg-muted",
                )}
                onFocus={() => {
                  setHoveredId(book.id);
                  setFocusShelf(book.shelf);
                }}
                onBlur={() => setHoveredId(null)}
                onClick={() => handleSelect(book.id)}
              >
                {book.kind === "create"
                  ? "Start a new session"
                  : `${book.shelf === "mine" ? "My shelf" : "Join shelf"}: ${book.title}${book.live ? " (live)" : ""}`}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <CreateSessionModal open={createOpen} onOpenChange={setCreateOpen} hideTrigger initialBook={createBook} />
    </div>
  );
}
