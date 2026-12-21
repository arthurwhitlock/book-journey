"use client";

import { useConvex, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invalidate } from "@react-three/fiber";
import { BookOpen, BookX, ChevronLeft, ChevronRight, Library, Pencil, Plus, Trash2, Undo2, Volume2, VolumeX, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";

import { useBackgroundTheme } from "@/components/background/BackgroundProvider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  bookKeyFor,
  detectFormat,
  listLibraryFileIds,
  MAX_BOOK_BYTES,
  removeLibraryFile,
  saveLibraryFile,
} from "@/features/reader/lib/readerStorage";
import { loadOrDownloadLibraryFile } from "@/features/reader/lib/serverBookFile";
import { CreateSessionModal } from "@/features/sessions/ui/CreateSessionModal";
import {
  buildSessionInviteUrl,
  buildSessionPathFromSessionId,
  buildSoloReadPathFromSessionId,
} from "@/features/sessions/lib/inviteLinks";
import type { BookSeed } from "@/features/sessions/lib/bookSeed";
import {
  hoverRoomBook,
  playRoomSound,
  readRoomSoundOn,
  saveRoomSoundOn,
  startRoomAmbience,
  stopRoomAmbience,
} from "../lib/roomSounds";
import { loadBookInside, titlesMatch, type BookInsideText } from "../lib/bookInside";
import { collectMyBooks, collectSessions, type MyBook } from "../lib/myBooks";
import { placeBooks } from "../lib/shelfLayout";
import type { ShelfBookItem, ShelfId, ShelfInside, ShelfZoom } from "../three/ShelfStage";
import { layoutInsidePages } from "../three/shelfTextures";
import { AddBookDialog } from "./AddBookDialog";
import { userErrorMessage } from "@/lib/errorMessage";
import { SessionNotebook, type BookDetails } from "./SessionNotebook";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** three.js and the shelves load only when the 3D dashboard is used. */
const ShelfStage = lazy(() => import("../three/ShelfStage"));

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

const TIPS_ID = "extra:tips";
const PLUS_ID = "extra:plus";
const ADD_ID = "create:add";
const BOOK_PREFIX = "book:";

function seedOf(book: MyBook): BookSeed {
  return {
    bookTitle: book.title,
    authorName: book.authorName,
    bookCoverUrl: book.coverUrl,
    synopsis: book.synopsis,
  };
}

/** Where the text inside a book comes from: its file on this device, or a room you are in. */
type InsideSource =
  | { kind: "local"; libraryId: string }
  | { kind: "session"; sessionId: string; format: "epub" | "pdf"; passage?: { section: number; start: number; end: number } };

/**
 * The dashboard as a room: My Books stand on two bookcases. The 3D part is drawn by
 * ShelfStage inside the room; this component holds the state and the plain controls
 * on top: the sessions notebook that slides out from the left, the book in your
 * hands and sound. List view lives in the top bar; `onUseList` stays for callers.
 */
export function ShelfDashboard({ isGuest }: { onUseList?: () => void; isGuest: boolean | undefined }) {
  const router = useRouter();
  const { setStage } = useBackgroundTheme();
  const reducedMotion = useReducedMotion();
  const mine = useQuery(api.sessions.listMySessionsServer);
  const joined = useQuery(api.sessions.listJoinedSessionsServer);
  const live = useQuery(api.sessions.listPublicSessionsServer);
  const convex = useConvex();
  const library = useQuery(api.books.listMyBooksServer);
  const addBook = useMutation(api.books.addBookServer);
  const removeBook = useMutation(api.books.removeBookServer);
  const setBookFile = useMutation(api.books.setBookFileServer);
  const updateBook = useMutation(api.books.updateBookServer);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  // The dashboard opens at the left bookcase, close enough to read the spines.
  const [focusShelf, setFocusShelf] = useState<ShelfId | null>("mine");
  const [zoom] = useState<ShelfZoom>(() => ({ goal: FOCUS_ZOOM, value: 0 }));
  const [addOpen, setAddOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  /** The book the new session starts with; null for a blank one. */
  const [createBook, setCreateBook] = useState<BookSeed | null>(null);
  const [notebookOpen, setNotebookOpen] = useState(false);
  /** The book whose delete waits for a yes in the notebook. */
  const [deleteAsk, setDeleteAsk] = useState<string | null>(null);
  /** The book whose details are being edited in the notebook. */
  const [editAsk, setEditAsk] = useState<string | null>(null);
  const [localFiles, setLocalFiles] = useState<Set<string>>(() => new Set());
  const [soundOn, setSoundOn] = useState(true);
  const soundRef = useRef(true);
  soundRef.current = soundOn;

  useEffect(() => {
    setSoundOn(readRoomSoundOn());
    void listLibraryFileIds().then((ids) => setLocalFiles(new Set(ids)));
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

  const sessions = useMemo(() => collectSessions(mine, joined, live), [mine, joined, live]);
  const liveSessions = useMemo(
    () => sessions.filter((s) => s.live).sort((a, b) => (a.role === b.role ? b.at - a.at : a.role === "host" ? -1 : b.role === "host" ? 1 : a.role === "member" ? -1 : 1)),
    [sessions],
  );
  const myBooks = useMemo(() => collectMyBooks(library, mine, joined, sessions), [library, mine, joined, sessions]);
  const myBookById = useMemo(() => new Map(myBooks.map((b) => [BOOK_PREFIX + b.key, b])), [myBooks]);

  const books = useMemo<ShelfBookItem[]>(() => {
    const list: ShelfBookItem[] = [
      {
        id: ADD_ID,
        shelf: "mine",
        kind: "create",
        title: "Add a book",
        seed: 1,
        color: "#efe4cc",
        page: { heading: "Add a book", lines: [], buttons: [] },
      },
    ];
    for (const book of myBooks) {
      const liveHere = book.sessions.filter((s) => s.live);
      const hosting = liveHere.find((s) => s.role === "host");
      const hasFile = Boolean(book.libraryId && (localFiles.has(book.libraryId) || book.hasServerFile));
      list.push({
        id: BOOK_PREFIX + book.key,
        shelf: "mine",
        kind: "book",
        title: book.title,
        subtitle: book.authorName ? `by ${book.authorName}` : undefined,
        coverUrl: book.coverUrl,
        live: liveHere.length > 0,
        seed: hashSeed(book.key),
        page: {
          heading: hosting ? "You're hosting it · live" : liveHere.length ? "Being read together · live" : "My Books",
          lines: [
            book.authorName ? `by ${book.authorName}` : "",
            liveHere.length
              ? `${liveHere.length} live ${liveHere.length === 1 ? "session" : "sessions"} · see the notebook`
              : "",
            hasFile ? "Its file is on this device." : book.file ? "Its file is on another device." : "",
          ].filter(Boolean),
          buttons: [
            { id: "read-alone", label: "Read by myself", primary: true },
            { id: "new-session", label: "Start a session" },
            { id: "back", label: "Put it back" },
          ],
        },
      });
    }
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
            "Add a book with the notebook on the top shelf.",
            "Sessions live in the notebook on the left.",
            isGuest
              ? "Guest shelves are cleared when you sign out."
              : "Ended sessions are deleted after 7 days; your books stay.",
          ],
          buttons: [{ id: "back", label: "Put it back" }],
        },
      },
      {
        id: PLUS_ID,
        shelf: "mine",
        lowShelf: true,
        kind: "extra",
        title: "Book Journey Plus",
        seed: 3,
        color: "#b8893a",
        page: {
          heading: "Book Journey Plus",
          lines: ["BookJourney is free. Plus adds 4 streak shields and a ✦ mark by your name."],
          buttons: [
            { id: "plus", label: "See Plus", primary: true },
            { id: "back", label: "Put it back" },
          ],
        },
      },
    );
    // Which bookcase each book ends up on, so the camera can walk to it.
    const places = placeBooks(list);
    return list
      .filter((item) => places.has(item.id))
      .map((item) => ({ ...item, shelf: places.get(item.id)!.shelf }));
  }, [myBooks, localFiles, isGuest]);

  const bookById = useMemo(() => new Map(books.map((b) => [b.id, b])), [books]);
  const selected = selectedId ? bookById.get(selectedId) ?? null : null;
  const selectedBook = selectedId ? myBookById.get(selectedId) ?? null : null;
  const hovered = hoveredId ? bookById.get(hoveredId) ?? null : null;
  const loading = mine === undefined || joined === undefined || live === undefined || library === undefined;

  // Where the open book's text comes from: your own file first, else a room you are in.
  const insideSource = useMemo<InsideSource | null>(() => {
    if (!selectedBook) return null;
    if (selectedBook.libraryId && (localFiles.has(selectedBook.libraryId) || selectedBook.hasServerFile)) {
      return { kind: "local", libraryId: selectedBook.libraryId };
    }
    const room = selectedBook.sessions.find((s) => s.live && s.role !== "open" && s.format);
    return room?.format ? { kind: "session", sessionId: room.id, format: room.format, passage: room.passage } : null;
  }, [selectedBook, localFiles]);
  const canRead = insideSource !== null;

  const roomFileUrl = useQuery(
    api.reading.getSharedBookUrlServer,
    insideSource?.kind === "session" ? { sessionId: insideSource.sessionId as Id<"sessions"> } : "skip",
  );
  const [localUrl, setLocalUrl] = useState<{ id: string; url: string; format: "epub" | "pdf" } | null>(null);
  const localId = insideSource?.kind === "local" ? insideSource.libraryId : null;
  const selectedServerFile = selectedBook ? { file: selectedBook.file, hasServerFile: selectedBook.hasServerFile } : null;
  const selectedServerFileRef = useRef(selectedServerFile);
  selectedServerFileRef.current = selectedServerFile;
  useEffect(() => {
    if (!localId) return;
    let url: string | null = null;
    let cancelled = false;
    // This device's copy, else the one kept on the server (Free books).
    loadOrDownloadLibraryFile(localId, selectedServerFileRef.current, () =>
      convex.query(api.books.getBookFileUrlServer, { bookId: localId as Id<"books"> }),
    )
      .catch(() => null)
      .then((stored) => {
        if (cancelled || !stored) return;
        url = URL.createObjectURL(new Blob([stored.data]));
        setLocalUrl({ id: localId, url, format: stored.format });
        setLocalFiles((prev) => (prev.has(localId) ? prev : new Set(prev).add(localId)));
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [convex, localId]);

  const fileUrl =
    insideSource?.kind === "local"
      ? localUrl?.id === insideSource.libraryId
        ? localUrl.url
        : undefined
      : insideSource?.kind === "session"
        ? roomFileUrl
        : undefined;
  const fileFormat = insideSource?.kind === "local" ? localUrl?.format : insideSource?.format;
  const passage = insideSource?.kind === "session" ? insideSource.passage : undefined;
  const passageKey = passage ? `${passage.section}:${passage.start}:${passage.end}` : "";
  const [insideText, setInsideText] = useState<{ key: string; text: BookInsideText | null; failed: boolean } | null>(
    null,
  );
  const insideKey = fileUrl && fileFormat ? `${fileUrl}|${passageKey}` : "";
  useEffect(() => {
    if (!insideKey || !fileUrl || !fileFormat) return;
    let cancelled = false;
    loadBookInside(fileUrl, fileFormat, passage)
      .then((text) => {
        if (!cancelled) setInsideText({ key: insideKey, text, failed: false });
      })
      .catch(() => {
        if (!cancelled) setInsideText({ key: insideKey, text: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
    // passageKey stands for passage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insideKey]);

  const synopsis = selectedBook?.synopsis;
  const sourceKind = insideSource?.kind ?? null;
  const insideLayout = useMemo((): { pages: ShelfInside["pages"]; first: number; note?: string[] } | null => {
    if (!selectedId) return null;
    if (!selectedBook) return { pages: [{ lines: [] }], first: 0 };
    if (!sourceKind) {
      if (!synopsis) return { pages: [], first: 0, note: ["Add its file in the notebook", "to read it here."] };
      const about = layoutInsidePages([
        { text: "About this book", heading: true },
        { text: synopsis },
        { text: "Add its file in the notebook to read it here." },
      ]);
      return { pages: about.pages, first: 0 };
    }
    if (fileUrl === null) return { pages: [], first: 0, note: ["The book file isn't", "shared right now."] };
    const ready = insideText && insideText.key === insideKey ? insideText : null;
    if (!ready) return { pages: [], first: 0, note: ["Opening the book…"] };
    if (ready.failed || !ready.text || ready.text.paragraphs.length === 0) {
      return { pages: [], first: 0, note: ["This book couldn't be opened here.", "It still opens in the reader."] };
    }
    // Say so when the file holds another book, so a mix-up shows at once.
    const fileTitle = ready.text.fileTitle;
    const otherBook = fileTitle && !titlesMatch(fileTitle, selectedBook.title);
    const laid = layoutInsidePages(
      otherBook
        ? [
            { text: `This file is “${fileTitle}”`, heading: true },
            { text: `It doesn't look like “${selectedBook.title}”. Add the right file in the notebook.` },
            ...ready.text.paragraphs,
          ]
        : ready.text.paragraphs,
    );
    return { pages: laid.pages, first: laid.firstCurrentPage };
  }, [selectedId, selectedBook, sourceKind, synopsis, insideText, insideKey, fileUrl]);

  // Two pages to a spread: spread 0 is the cover's inside and page 1.
  const [spread, setSpread] = useState(0);
  const pageCount = insideLayout?.note ? 0 : insideLayout?.pages.length ?? 0;
  const spreadCount = Math.floor(pageCount / 2) + 1;
  const spreadCountRef = useRef(1);
  spreadCountRef.current = spreadCount;
  // A new book, or new text, opens at the spread where the group is reading.
  useEffect(() => {
    setSpread(Math.ceil((insideLayout?.first ?? 0) / 2));
  }, [insideLayout]);

  const inside = useMemo<ShelfInside | null>(
    () => (insideLayout ? { pages: insideLayout.pages, index: spread, note: insideLayout.note } : null),
    [insideLayout, spread],
  );

  const turnPage = useCallback((step: 1 | -1) => {
    setSpread((prev) => {
      const next = Math.max(0, Math.min(spreadCountRef.current - 1, prev + step));
      if (next !== prev) playRoomSound("page", soundRef.current);
      return next;
    });
  }, []);

  // A book that went away (taken off the shelves) is put back.
  useEffect(() => {
    if (selectedId && !bookById.has(selectedId)) {
      setSelectedId(null);
      setOpened(false);
    }
  }, [selectedId, bookById]);

  const hoveredRef = useRef<string | null>(null);
  const handleHover = useCallback((id: string | null) => {
    if (id !== hoveredRef.current) {
      hoveredRef.current = id;
      hoverRoomBook(id, soundRef.current);
    }
    setHoveredId(id);
  }, []);

  const putBack = useCallback(() => {
    setSelectedId((prev) => {
      if (prev) playRoomSound("close", soundRef.current);
      return null;
    });
    setOpened(false);
  }, []);

  const openAddBook = useCallback(() => {
    playRoomSound("open", soundRef.current);
    setAddOpen(true);
  }, []);

  const handleSelect = useCallback(
    (id: string) => {
      if (id === ADD_ID) {
        openAddBook();
        return;
      }
      const book = bookById.get(id);
      if (!book) return;
      playRoomSound("slide", soundRef.current);
      setSelectedId(id);
      setOpened(false);
      setHoveredId(null);
      setFocusShelf(book.shelf);
      // The notebook comes out with a book from My Books, ready to start or join a session.
      if (id.startsWith(BOOK_PREFIX)) setNotebookOpen(true);
    },
    [bookById, openAddBook],
  );

  const toggleOpen = useCallback(() => {
    setOpened((prev) => {
      playRoomSound(prev ? "close" : "open", soundRef.current);
      return !prev;
    });
  }, []);

  const enterSession = useCallback(
    (sessionId: string) => {
      playRoomSound("open", soundRef.current);
      router.push(buildSessionPathFromSessionId(sessionId));
    },
    [router],
  );

  const copyInvite = useCallback((sessionId: string) => {
    const url = buildSessionInviteUrl(window.location.origin, sessionId);
    void navigator.clipboard
      .writeText(url)
      .then(() => toast.success("Invite link copied"))
      .catch(() => toast.error("The invite link couldn't be copied."));
  }, []);

  const startSession = useCallback((book: MyBook | null) => {
    playRoomSound("open", soundRef.current);
    setCreateBook(book ? seedOf(book) : null);
    setCreateOpen(true);
  }, []);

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

  const readAlone = useCallback(
    (book: MyBook) => {
      playRoomSound("open", soundRef.current);
      if (book.libraryId && (localFiles.has(book.libraryId) || book.hasServerFile)) {
        router.push(`/read?book=${encodeURIComponent(book.libraryId)}`);
        return;
      }
      const room = book.sessions.find((s) => s.live && s.role !== "open" && s.format);
      if (room) {
        router.push(buildSoloReadPathFromSessionId(room.id));
        return;
      }
      void ensureLibraryRow(book)
        .then((id) => router.push(`/read?book=${encodeURIComponent(id)}`))
        .catch(() => toast.error("The book couldn't be opened."));
    },
    [ensureLibraryRow, localFiles, router],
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
        setLocalFiles((prev) => new Set(prev).add(id));
        toast.success(`The file is with “${book.title}” on this device`);
      } catch {
        toast.error("That file couldn't be added.");
      }
    },
    [ensureLibraryRow, setBookFile],
  );

  const askDelete = useCallback((book: MyBook) => {
    setEditAsk(null);
    setDeleteAsk(book.key);
    setNotebookOpen(true);
  }, []);

  const askEdit = useCallback((book: MyBook) => {
    setDeleteAsk(null);
    setEditAsk(book.key);
    setNotebookOpen(true);
  }, []);

  const saveEdit = useCallback(
    async (book: MyBook, details: BookDetails) => {
      try {
        const id = await ensureLibraryRow(book);
        const saved = await updateBook({
          bookId: id as Id<"books">,
          title: details.title,
          authorName: details.authorName,
          coverUrl: details.coverUrl,
          synopsis: details.synopsis,
        });
        setEditAsk(null);
        // A new title or author gives the book a new key: keep it in your hands.
        setSelectedId((prev) => (prev === BOOK_PREFIX + book.key ? BOOK_PREFIX + saved.key : prev));
        toast.success(`“${details.title.trim()}” is updated`);
        return true;
      } catch (error) {
        toast.error(userErrorMessage(error, "The book couldn't be saved. Please try again."));
        return false;
      }
    },
    [ensureLibraryRow, updateBook],
  );

  const deleteBook = useCallback(
    (book: MyBook) => {
      setDeleteAsk(null);
      putBack();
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
    [putBack, removeBook],
  );

  const handleAction = useCallback(
    (bookId: string, actionId: string) => {
      const book = myBookById.get(bookId);
      if (actionId === "back") {
        putBack();
      } else if (actionId === "read-alone" && book) {
        readAlone(book);
      } else if (actionId === "new-session" && book) {
        startSession(book);
      } else if (actionId === "plus") {
        router.push("/plus");
      } else if (actionId === "page-next") {
        turnPage(1);
      } else if (actionId === "page-prev") {
        turnPage(-1);
      }
    },
    [myBookById, putBack, readAlone, router, startSession, turnPage],
  );

  const handleFocusShelf = useCallback(
    (shelf: ShelfId | null) => {
      setFocusShelf(shelf);
      zoom.goal = shelf ? FOCUS_ZOOM : 0;
      invalidate();
      if (!shelf) {
        setSelectedId(null);
        setOpened(false);
      }
    },
    [zoom],
  );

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
      if (createOpen || addOpen || event.defaultPrevented) return;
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
      if (!typing && selectedBook && (event.key === "Delete" || event.key === "Backspace")) {
        event.preventDefault();
        askDelete(selectedBook);
        return;
      }
      if (event.key !== "Escape") return;
      if (deleteAsk) setDeleteAsk(null);
      else if (editAsk) setEditAsk(null);
      else if (opened) toggleOpen();
      else if (selectedId) putBack();
      else if (notebookOpen) setNotebookOpen(false);
      else if (focusShelf) setFocusShelf(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    opened,
    selectedId,
    selectedBook,
    deleteAsk,
    editAsk,
    focusShelf,
    createOpen,
    addOpen,
    notebookOpen,
    toggleOpen,
    putBack,
    zoomBy,
    turnPage,
    askDelete,
  ]);

  const emptyText = useMemo(
    () => (!loading && myBooks.length === 0 ? ["Your shelves are empty.", "Click the notebook to add a book."] : null),
    [loading, myBooks.length],
  );

  useEffect(() => {
    setStage(({ palette, isDark }) => (
      <Suspense fallback={null}>
        <ShelfStage
          palette={palette}
          isDark={isDark}
          books={books}
          emptyText={emptyText}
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
    emptyText,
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
      ? { title: "Add a book", hint: "Click the notebook to put a book on your shelves" }
      : { title: hovered.title, hint: hovered.subtitle ? `${hovered.subtitle} · click to take it off the shelf` : "Click to take it off the shelf" }
    : null;

  return (
    <>
      <SessionNotebook
        open={notebookOpen}
        onOpenChange={setNotebookOpen}
        book={selectedBook}
        canRead={canRead}
        liveSessions={liveSessions}
        loading={loading}
        onEnter={enterSession}
        onInvite={copyInvite}
        onStartSession={startSession}
        onReadAlone={readAlone}
        onAddFile={(book, file) => void addFile(book, file)}
        deleteAsked={Boolean(selectedBook && deleteAsk === selectedBook.key)}
        onAskDelete={askDelete}
        onCancelDelete={() => setDeleteAsk(null)}
        onDelete={deleteBook}
        editAsked={Boolean(selectedBook && editAsk === selectedBook.key)}
        onAskEdit={askEdit}
        onCancelEdit={() => setEditAsk(null)}
        onSaveEdit={saveEdit}
        onAddBook={openAddBook}
      />

      <div
        data-book-avoid="bottom"
        className="bj-rise pointer-events-none fixed inset-x-0 bottom-0 z-10 flex flex-col items-center gap-3 px-4 pb-5 transition-[padding] duration-300 [--bj-i:2]"
        // With the notebook out, the bars centre in the room to its right instead of sliding under it.
        style={notebookOpen ? { paddingLeft: "calc(var(--bj-notebook-width) + 1.25rem)" } : undefined}
      >
        {/* What you point at */}
        {caption && !selected ? (
          <div className="bj-paper bj-paper-bar px-4 py-2 text-center">
            <p className="font-display text-lg leading-tight">{caption.title}</p>
            <p className="text-xs text-[var(--paper-soft)]">{caption.hint}</p>
          </div>
        ) : null}

        {/* The book in your hands */}
        {selected ? (
          <div
            role="region"
            aria-label={`${selected.title}, taken off the shelf`}
            className="bj-paper bj-paper-bar pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 px-3 py-2"
          >
            <div className="mr-1 min-w-0 max-w-64">
              <p className="truncate font-display text-base leading-tight">{selected.title}</p>
              <p className="truncate text-xs text-[var(--paper-soft)]">
                {opened
                  ? pageCount > 1
                    ? `${spread === 0 ? "Page 1" : spread * 2 + 1 <= pageCount ? `Pages ${spread * 2}–${spread * 2 + 1}` : `Page ${spread * 2}`} of ${pageCount} · arrow keys turn`
                    : "Press a button on the page"
                  : "Drag to tilt it, click to open"}
              </p>
            </div>
            {opened && spreadCount > 1 ? (
              <>
                <button
                  type="button"
                  className="bj-paper-button inline-flex size-8 items-center justify-center"
                  onClick={() => turnPage(-1)}
                  disabled={spread === 0}
                  aria-label="Previous pages"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="bj-paper-button inline-flex size-8 items-center justify-center"
                  onClick={() => turnPage(1)}
                  disabled={spread >= spreadCount - 1}
                  aria-label="Next pages"
                >
                  <ChevronRight className="size-4" aria-hidden="true" />
                </button>
              </>
            ) : null}
            {selected.kind === "extra" ? (
              selected.page.buttons
                .filter((button) => button.id !== "back")
                .map((button) => (
                  <button
                    key={button.id}
                    type="button"
                    data-primary={button.primary ? "true" : undefined}
                    className="bj-paper-button px-3 py-1.5 text-sm"
                    onClick={() => handleAction(selected.id, button.id)}
                  >
                    {button.label}
                  </button>
                ))
            ) : !notebookOpen ? (
              <button type="button" className="bj-paper-button px-3 py-1.5 text-sm" onClick={() => setNotebookOpen(true)}>
                Sessions for this book
              </button>
            ) : null}
            <button type="button" className="bj-paper-button inline-flex items-center gap-1.5 px-3 py-1.5 text-sm" onClick={toggleOpen} aria-pressed={opened}>
              {opened ? <BookX className="size-4" aria-hidden="true" /> : <BookOpen className="size-4" aria-hidden="true" />}
              {opened ? "Close" : "Open"}
            </button>
            <button type="button" className="bj-paper-button inline-flex items-center gap-1.5 px-3 py-1.5 text-sm" onClick={putBack}>
              <Undo2 className="size-4" aria-hidden="true" />
              Put back
            </button>
            {selectedBook ? (
              <button
                type="button"
                className="bj-paper-button inline-flex items-center gap-1.5 px-3 py-1.5 text-sm"
                onClick={() => askEdit(selectedBook)}
                aria-label={`Edit ${selectedBook.title}`}
              >
                <Pencil className="size-4" aria-hidden="true" />
                Edit
              </button>
            ) : null}
            {selectedBook ? (
              <button
                type="button"
                data-danger="true"
                className="bj-paper-button inline-flex items-center gap-1.5 px-3 py-1.5 text-sm"
                onClick={() => askDelete(selectedBook)}
                aria-label={`Delete ${selectedBook.title}`}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Delete
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Bookcases, zoom and sound */}
        <div className="pointer-events-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2">
          <div className="bj-paper bj-paper-bar flex items-center gap-0.5 p-1">
            {(
              [
                [null, "Whole room"],
                ["mine", "My Books"],
                ["join", "More books"],
              ] as const
            ).map(([shelf, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => handleFocusShelf(shelf)}
                aria-pressed={focusShelf === shelf}
                className="bj-tool whitespace-nowrap px-3 py-1.5 text-sm"
              >
                {label}
                {shelf === "mine" ? (
                  <span className="ml-1.5 tabular-nums text-[var(--paper-soft)]">{loading ? "…" : myBooks.length}</span>
                ) : null}
              </button>
            ))}
            <span className="bj-bar-rule" aria-hidden="true" />
            <button
              type="button"
              onClick={openAddBook}
              className="bj-tool inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-sm"
            >
              <Plus className="size-4" aria-hidden="true" />
              Add a book
            </button>
            <Link
              href="/books"
              className="bj-tool inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 text-sm"
            >
              <Library className="size-4" aria-hidden="true" />
              Free books
            </Link>
          </div>
          <div className="bj-paper bj-paper-bar flex items-center gap-0.5 p-1">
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
                  {book.kind === "create" ? "Add a book" : `${book.title}${book.live ? " (live)" : ""}`}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <AddBookDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          onAdded={(id, hasFile) => {
            if (hasFile) setLocalFiles((prev) => new Set(prev).add(id));
          }}
        />
        <CreateSessionModal open={createOpen} onOpenChange={setCreateOpen} hideTrigger initialBook={createBook} />
      </div>
    </>
  );
}
