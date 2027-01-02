"use client";

import {
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  File as FileIcon,
  FolderOpen,
  ListOrdered,
  Minus,
  Plus,
  RotateCcw,
  ScreenShare,
  ScreenShareOff,
  Type,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

import { COLOR_VISION } from "@/components/appearance/colorVision";
import { ColorVisionChoice } from "@/components/appearance/ColorVisionChoice";
import { useRootSetting } from "@/components/appearance/useRootSetting";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { OverlayContainerContext } from "@/hooks/useFullscreenElement";
import { cn } from "@/lib/utils";
import type { RoomPages } from "../lib/roomPages";
import {
  bookKeyFor,
  clearLastBook,
  DEFAULT_PREFS,
  detectFormat,
  HIGHLIGHT_COLORS,
  HIGHLIGHT_STRENGTHS,
  type HighlightColor,
  type HighlightStrength,
  highlightFill,
  highlightFor,
  highlightOutline,
  LINE_SPACINGS,
  loadLastBook,
  loadPrefs,
  loadTitle,
  MAX_BOOK_BYTES,
  PAGE_FONTS,
  PAGE_MARGINS,
  type PageLayout,
  pickHighlight,
  READER_THEME_COLORS,
  type ReaderPrefs,
  type ReaderTheme,
  saveLastBook,
  savePrefs,
  saveTitle,
  type StoredBook,
} from "../lib/readerStorage";
import { useTour } from "@/features/tour/useTour";
import { findChapterIndex } from "../lib/chapters";
import { HIDES_WHEN_IDLE, useIdleControls } from "./useIdleControls";
import type { FocusPassage, PassageAnchor } from "../lib/passage";
import { playReaderSound, setReaderSoundsEnabled } from "../lib/readerSounds";
import { BookSearch, FoundBar } from "./BookSearch";
import { ChapterPicker } from "./ChapterPicker";
import { PageMenu } from "./PageMenu";
import { ReadAloudControl } from "./ReadAloudControl";
import type { ReaderChapter, ReaderStatus, ReaderViewHandle, SelectedWord } from "./types";
import { useBookSearch } from "./useBookSearch";
import { type SendPages, usePagesRead } from "./usePagesRead";
import { useOpenWord, WordTools } from "./WordTools";

const PdfView = dynamic(() => import("./PdfView").then((m) => m.PdfView), {
  ssr: false,
});
const EpubView = dynamic(() => import("./EpubView").then((m) => m.EpubView), {
  ssr: false,
});

const RoomEpubView = dynamic(() => import("./RoomEpubView").then((m) => m.RoomEpubView), {
  ssr: false,
});

const THEMES: ReaderTheme[] = ["paper", "night", "contrast"];
const HIGHLIGHTS = Object.keys(HIGHLIGHT_COLORS) as HighlightColor[];
const STRENGTHS = Object.keys(HIGHLIGHT_STRENGTHS) as HighlightStrength[];
const LAYOUTS: { value: PageLayout; label: string; Icon: typeof FileIcon }[] = [
  { value: "single", label: "One page", Icon: FileIcon },
  { value: "spread", label: "Two pages", Icon: BookOpen },
];
const MIN_SCALE = 0.6;
const MAX_SCALE = 2.4;

export type OpenedBook = {
  name: string;
  size: number;
  format: "pdf" | "epub";
  /** The room's book, without its file: only the pages around the part are here. */
  inRoom?: boolean;
};

const NO_FILE = new ArrayBuffer(0);

/** What a session can ask of the reader: turn pages, and hand a book file in or out. */
export type BookReaderHandle = ReaderViewHandle & {
  /** The open book with its file, or null. Null too for a room's book, which has no file here. */
  getOpenBook: () => StoredBook | null;
  /** Show the pages of the room's book that `roomPages` has. */
  openRoomPages: (book: { name: string; size: number; format: "pdf" | "epub" }) => void;
  /** Open a book from a file that is already here, such as one from My Books. */
  openBook: (book: StoredBook, options?: { remember?: boolean }) => void;
};

export type BookReaderProps = {
  /** Start collapsed to a single "Open a book" row. */
  compact?: boolean;
  /** Fill the parent's height instead of using a fixed page height. The parent must set one. */
  fill?: boolean;
  className?: string;
  /** The part being read in a session; outside it the page can be blurred. */
  focus?: FocusPassage | null;
  /** EPUB: about how many words one reader's part has. */
  partWords?: number;
  blurOutside?: boolean;
  /** Changes when the page should turn to `focus`. */
  jumpToken?: number;
  onFocusNormalized?: (passage: FocusPassage) => void;
  /** Called with the open book (or null), so a session can check it is the room's book. */
  onBookChange?: (book: OpenedBook | null) => void;
  /** Session controls shown above the page, also in screen share view. */
  sessionBar?: ReactNode;
  /** Floats over the top of the page without moving the text, such as a short hint. */
  pageOverlay?: ReactNode;
  /** Extra line under the "Open a book" box, such as which book the room reads. */
  emptyHint?: ReactNode;
  /** Replace the "Open a book" box's heading and line, for a session's own wording. */
  emptyTitle?: ReactNode;
  emptyDescription?: ReactNode;
  /** A first button in the "Open a book" box, such as opening the room's book. */
  emptyAction?: ReactNode;
  /** Saves a looked-up word to the session. Without it the pop-up only explains. */
  onSaveWord?: (selection: SelectedWord) => Promise<void>;
  /** Why words can't be saved right now, shown in place of the save button. */
  saveWordHint?: string;
  /** The words this person has saved, as `wordKey` spells them. */
  savedWords?: ReadonlySet<string>;
  wordsSavedCount?: number;
  /** Lets a session ask where the page on screen starts, and open or read the book file. */
  readerRef?: RefObject<BookReaderHandle | null>;
  /** While true, a click on a paragraph or page picks where reading starts. */
  picking?: boolean;
  onPick?: (anchor: PassageAnchor) => void;
  onPickCancel?: () => void;
  /** The text of the part being read, as the open book has it. */
  onFocusText?: (paragraphs: string[] | null, language?: string) => void;
  /** Point this person to screen share view once, such as a host who is likely sharing their screen. */
  suggestShareView?: boolean;
  /** A panel that opens beside the page in screen share view, such as the turn queue. */
  sidePanel?: ReactNode;
  /** Name of that panel, used on its button and as its label. */
  sidePanelLabel?: string;
  /** A small number shown on the panel's button, such as how many are waiting. */
  sidePanelCount?: number;
  /**
   * Reading alone: the pages read today are counted, read aloud (Book Journey Plus) is offered
   * for EPUBs, and what isn't about reading moves into one menu.
   */
  alone?: boolean;
  /** Reading alone: takes the number of pages read to Aura, for someone who connected it. */
  sendPages?: SendPages;
  /** One more button in the top bar, before screen share view. */
  toolbarAction?: ReactNode;
  /** Reading alone: more entries for that menu. */
  menuItems?: ReactNode;
  /** The pages of the room's book, for someone without its file. They change as the room reads on. */
  roomPages?: RoomPages | null;
};

const SIDE_PANEL_KEY = "bj-present-side-panel";
const SIDE_PANEL_MS = 320;
const neverChanges = () => () => {};

function usePrefersReducedMotion() {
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

export function BookReader({
  compact = false,
  fill = false,
  className,
  focus,
  partWords,
  blurOutside = false,
  jumpToken,
  onFocusNormalized,
  onBookChange,
  sessionBar,
  pageOverlay,
  emptyHint,
  emptyTitle,
  emptyDescription,
  emptyAction,
  onSaveWord,
  saveWordHint,
  savedWords,
  wordsSavedCount,
  readerRef,
  picking = false,
  onPick,
  onPickCancel,
  onFocusText,
  suggestShareView = false,
  sidePanel,
  sidePanelLabel = "Queue",
  sidePanelCount,
  alone = false,
  sendPages,
  toolbarAction,
  menuItems,
  roomPages,
}: BookReaderProps) {
  const inputId = useId();
  const statusId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const viewRef = useRef<ReaderViewHandle>(null);
  const [book, setBook] = useState<(StoredBook & { inRoom?: boolean }) | null>(null);
  const [lastBook, setLastBook] = useState<StoredBook | null>(null);
  const [prefs, setPrefs] = useState<ReaderPrefs>(DEFAULT_PREFS);
  const [status, setStatus] = useState<ReaderStatus>({ label: "" });
  // What an EPUB calls itself. The file's own name still says which book this is to a room.
  const [ownTitle, setOwnTitle] = useState<{ key: string; title: string } | null>(null);
  const titleOf = (item: StoredBook) =>
    (ownTitle?.key === item.key ? ownTitle.title : item.format === "epub" ? loadTitle(item.key) : null) ?? item.name;
  const pagesRead = usePagesRead(alone && book ? book.key : null, status.onScreen, sendPages);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [presenting, setPresenting] = useState(false);
  // While presenting, menus and toasts are drawn inside the reader, which covers the page.
  const [presentRoot, setPresentRoot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setPresentRoot(presenting ? rootRef.current : null);
  }, [presenting]);
  const controlsIdle = useIdleControls(presenting, rootRef);
  const { seen: shareTipSeen, dismiss: dismissShareTip } = useTour("share-view");
  // After the room's own tour, so the two never point at things at the same time.
  const { seen: roomTourSeen } = useTour("session");
  // Phones don't share a book on Discord, and the tip would cover the page there.
  const isWide = useSyncExternalStore(neverChanges, () => window.matchMedia("(min-width: 1024px)").matches, () => false);
  const tipOpen = suggestShareView && !presenting && isWide && !shareTipSeen && roomTourSeen;
  const [pageInput, setPageInput] = useState("");
  const word = useOpenWord();
  const { select: selectWord, close: closeWord } = word;
  const wordOpen = word.open !== null;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const search = useBookSearch(viewRef, jumpToken);
  const { open: searchOpen, setOpen: setSearchOpen, reset: resetSearch } = search;
  const [chapters, setChapters] = useState<ReaderChapter[]>([]);
  const reducedMotion = usePrefersReducedMotion();
  const animationSwitchId = useId();
  const soundSwitchId = useId();
  const visionLabelId = useId();
  const sidePanelId = useId();
  const [sidePanelOpen, setSidePanelOpen] = useState(false);
  // True while the panel slides, so the page fades during the reflow instead of jumping.
  const [reflowing, setReflowing] = useState(false);
  const reflowTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    try {
      setSidePanelOpen(localStorage.getItem(SIDE_PANEL_KEY) === "open");
    } catch {
      // Storage can be off; the panel then starts closed.
    }
    return () => window.clearTimeout(reflowTimerRef.current);
  }, []);
  const bookRef = useRef<typeof book>(null);
  useEffect(() => {
    bookRef.current = book;
  }, [book]);
  // With no book open there is no part text to show.
  const onFocusTextRef = useRef(onFocusText);
  useEffect(() => {
    onFocusTextRef.current = onFocusText;
  }, [onFocusText]);
  useEffect(() => {
    if (!book) onFocusTextRef.current?.(null);
  }, [book]);

  useImperativeHandle(
    readerRef,
    () => ({
      next: () => viewRef.current?.next(),
      prev: () => viewRef.current?.prev(),
      getVisibleStart: () => viewRef.current?.getVisibleStart?.() ?? Promise.resolve(null),
      getOpenBook: () => (bookRef.current?.inRoom ? null : bookRef.current),
      openRoomPages: ({ name, size, format }) => {
        setError(null);
        setStatus({ label: "" });
        setChapters([]);
        setBook({ key: `room:${format}:${size}:${name}`, name, size, format, data: NO_FILE, inRoom: true });
      },
      openBook: (stored: StoredBook, options?: { remember?: boolean }) => {
        setError(null);
        setStatus({ label: "" });
        setChapters([]);
        setBook(stored);
        if (options?.remember) {
          setLastBook(stored);
          void saveLastBook(stored);
        }
      },
    }),
    [],
  );

  const onBookChangeRef = useRef(onBookChange);
  useEffect(() => {
    onBookChangeRef.current = onBookChange;
  }, [onBookChange]);

  const bookName = book?.name;
  const bookSize = book?.size;
  const bookFormat = book?.format;
  const bookInRoom = Boolean(book?.inRoom);
  useEffect(() => {
    onBookChangeRef.current?.(
      bookName !== undefined && bookSize !== undefined && bookFormat
        ? { name: bookName, size: bookSize, format: bookFormat, inRoom: bookInRoom }
        : null,
    );
    closeWord();
    resetSearch();
  }, [bookName, bookSize, bookFormat, bookInRoom, closeWord, resetSearch]);

  // When the session ends the server gives no more pages; the ones on screen stay until the
  // reader leaves.
  const [shownPages, setShownPages] = useState(roomPages ?? null);
  if (roomPages && roomPages !== shownPages) setShownPages(roomPages);
  const tellEdge = useCallback(() => {
    toast.info("The room is reading here. More pages open as it reads on.", { id: "room-edge" });
  }, []);

  const closePopovers = useCallback(() => {
    setSettingsOpen(false);
    setSearchOpen(false);
    return settingsOpen || searchOpen;
  }, [settingsOpen, searchOpen, setSearchOpen]);

  useEffect(() => {
    setPrefs(loadPrefs());
    void loadLastBook().then((stored) => setLastBook(stored));
  }, []);

  const [colorVision] = useRootSetting(COLOR_VISION);
  const highlight = highlightFor(prefs, colorVision);
  const extraMarks = colorVision !== "standard";

  const updatePrefs = useCallback((patch: Partial<ReaderPrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      savePrefs(next);
      return next;
    });
  }, []);

  useEffect(() => {
    setReaderSoundsEnabled(prefs.sounds);
  }, [prefs.sounds]);

  const soundsOn = prefs.sounds;
  /** A setting changed: save it and give a short click. */
  const changePref = useCallback(
    (patch: Partial<ReaderPrefs>) => {
      updatePrefs(patch);
      if (soundsOn) playReaderSound(patch.layout ? "layout" : "toggle");
    },
    [updatePrefs, soundsOn],
  );

  const setSounds = useCallback(
    (on: boolean) => {
      updatePrefs({ sounds: on });
      // Turning sounds on plays one, so the reader hears what they switched on.
      if (on) playReaderSound("toggle", { force: true });
    },
    [updatePrefs],
  );

  const openFile = useCallback(async (file: File) => {
    setError(null);
    if (file.size > MAX_BOOK_BYTES) {
      setError("This file is over 100 MB. Try a smaller copy of the book.");
      return;
    }
    setIsLoading(true);
    try {
      const data = await file.arrayBuffer();
      const format = detectFormat(data, file.name);
      if (!format) {
        setError("That file isn't a PDF or EPUB.");
        return;
      }
      const stored: StoredBook = {
        key: bookKeyFor(file),
        name: file.name.replace(/\.(pdf|epub)$/i, ""),
        format,
        size: file.size,
        data,
      };
      setStatus({ label: "" });
      setChapters([]);
      setBook(stored);
      setLastBook(stored);
      void saveLastBook(stored);
    } catch {
      setError("The file couldn't be read.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const closeBook = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    setPresenting(false);
    setBook(null);
    setStatus({ label: "" });
    setChapters([]);
  }, []);

  const forgetBook = useCallback(() => {
    void clearLastBook();
    setLastBook(null);
  }, []);

  const handleViewError = useCallback(
    (message: string) => {
      setError(message);
      setBook(null);
      setPresenting(false);
      if (lastBook && lastBook.key === bookRef.current?.key) {
        void clearLastBook();
        setLastBook(null);
      }
    },
    [lastBook],
  );

  // Present mode: fullscreen when the browser allows it, a full-window overlay otherwise.
  const togglePresent = useCallback(() => {
    if (presenting) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      setPresenting(false);
      return;
    }
    setPresenting(true);
    dismissShareTip();
    const root = rootRef.current;
    if (root && typeof root.requestFullscreen === "function") {
      void root.requestFullscreen().catch(() => {
        // Overlay mode still works without the Fullscreen API.
      });
    }
  }, [presenting, dismissShareTip]);

  const toggleSidePanel = useCallback(() => {
    setSidePanelOpen((open) => {
      const next = !open;
      try {
        localStorage.setItem(SIDE_PANEL_KEY, next ? "open" : "closed");
      } catch {
        // Not remembered when storage is off.
      }
      return next;
    });
    if (prefs.sounds) playReaderSound("toggle");
    if (reducedMotion) return;
    setReflowing(true);
    window.clearTimeout(reflowTimerRef.current);
    // The page re-flows after the slide ends (the views wait ~150 ms after the last resize).
    reflowTimerRef.current = window.setTimeout(() => setReflowing(false), SIDE_PANEL_MS + 380);
  }, [prefs.sounds, reducedMotion]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) setPresenting(false);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const handleKeys = useCallback(
    (event: KeyboardEvent | ReactKeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      // Up, Down, Home and End move through the chapters or the found places while they are open.
      if (event.key !== "Escape" && target?.closest?.("[data-own-keys]")) return;
      const view = viewRef.current;
      if (!view) return;
      switch (event.key) {
        case "ArrowRight":
        case "PageDown":
          event.preventDefault();
          view.next();
          break;
        case "ArrowLeft":
        case "PageUp":
          event.preventDefault();
          view.prev();
          break;
        case "Home":
          if (view.first) {
            event.preventDefault();
            view.first();
          }
          break;
        case "End":
          if (view.last) {
            event.preventDefault();
            view.last();
          }
          break;
        case "Escape":
          // Escape closes a word's meaning or the full-screen part first, when one is open.
          if (wordOpen || event.defaultPrevented) break;
          if (presenting && !document.fullscreenElement) {
            event.preventDefault();
            setPresenting(false);
          }
          break;
      }
    },
    [presenting, wordOpen],
  );

  // While presenting or reading alone, keys work wherever focus is. Nobody clicks a book first.
  const keysAnywhere = presenting || alone;
  useEffect(() => {
    if (!keysAnywhere) return;
    const onKey = (event: KeyboardEvent) => {
      // A menu that is open moves through its own entries.
      if (alone && (event.target as HTMLElement | null)?.closest?.('[role="menu"], [role="dialog"]')) return;
      handleKeys(event);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [alone, keysAnywhere, handleKeys]);

  const bookKey = book?.key;
  const keepTitle = useCallback(
    (title: string) => {
      if (!bookKey) return;
      setOwnTitle({ key: bookKey, title });
      saveTitle(bookKey, title);
    },
    [bookKey],
  );

  useEffect(() => {
    if (status.page) setPageInput(String(status.page));
  }, [status.page]);

  const onDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void openFile(file);
  };

  const colors = READER_THEME_COLORS[prefs.theme];
  const fileInput = (
    <input
      ref={fileInputRef}
      id={inputId}
      type="file"
      accept=".pdf,.epub,application/pdf,application/epub+zip"
      className="sr-only"
      tabIndex={-1}
      onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void openFile(file);
        event.target.value = "";
      }}
    />
  );

  if (!book) {
    return (
      <section
        aria-label="Book reader"
        className={cn(
          "bj-surface rounded-md border-2 border-dashed p-4 transition-colors duration-200 sm:p-5",
          isDragging ? "border-primary bg-primary/10" : "border-border",
          fill && "flex h-full min-h-0 flex-col items-center justify-center text-center",
          className,
        )}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDrop}
      >
        {fileInput}
        <div
          className={cn(
            "flex flex-col gap-4",
            compact && !fill ? "sm:flex-row sm:items-center sm:justify-between" : "",
            fill && "max-w-lg items-center",
          )}
        >
          <div className={cn("flex items-start gap-3", fill && "flex-col items-center")}>
            <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <BookOpen className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-foreground">
                {emptyTitle ?? "Read your book here"}
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {emptyDescription ??
                  "Open a PDF or EPUB, or drop it on this box. It stays on your device and is never uploaded."}
              </p>
            </div>
          </div>
          <div className={cn("flex flex-wrap items-center gap-2", fill && "justify-center")}>
            {emptyAction}
            <Button
              type="button"
              size="lg"
              variant={emptyAction ? "outline" : "default"}
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoading}
            >
              <Upload aria-hidden="true" />
              {isLoading ? "Opening…" : "Open PDF or EPUB"}
            </Button>
            {lastBook ? (
              <>
                <Button
                  type="button"
                  size="lg"
                  variant="outline"
                  onClick={() => {
                    setError(null);
                    setChapters([]);
                    setBook(lastBook);
                  }}
                >
                  <RotateCcw aria-hidden="true" />
                  <span className="max-w-[14rem] truncate">Continue {titleOf(lastBook)}</span>
                </Button>
                <Button
                  type="button"
                  size="icon-lg"
                  variant="ghost"
                  aria-label={`Remove ${titleOf(lastBook)} from this device`}
                  title="Remove from this device"
                  onClick={forgetBook}
                >
                  <X aria-hidden="true" />
                </Button>
              </>
            ) : null}
          </div>
        </div>
        {emptyHint ? <div className="mt-3 text-sm text-muted-foreground">{emptyHint}</div> : null}
        {error ? (
          <p role="alert" className="mt-3 text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
      </section>
    );
  }

  const title = titleOf(book);
  const View = book.format === "pdf" ? PdfView : book.inRoom ? RoomEpubView : EpubView;
  const scaleLabel = book.format === "pdf" ? "zoom" : "text size";
  const progressPercent =
    typeof status.progress === "number" ? Math.round(status.progress * 100) : null;
  const currentChapter = status.chapterHref;
  const canJump = progressPercent !== null && !presenting && !book.inRoom;

  const themeButtons = (
    <div role="group" aria-label="Page colors" className="flex items-center gap-1">
      {THEMES.map((theme) => (
        <Button
          key={theme}
          type="button"
          size={presenting ? "default" : "sm"}
          variant={prefs.theme === theme ? "default" : "outline"}
          aria-pressed={prefs.theme === theme}
          onClick={() => changePref({ theme })}
          className={presenting && prefs.theme !== theme ? "bg-transparent text-inherit" : undefined}
        >
          {READER_THEME_COLORS[theme].label}
        </Button>
      ))}
    </div>
  );

  const scaleButtons = (
    <div role="group" aria-label={`Change ${scaleLabel}`} className="flex items-center gap-1">
      <Button
        type="button"
        size={presenting ? "icon" : "icon-sm"}
        variant="outline"
        aria-label={`Smaller ${scaleLabel}`}
        disabled={prefs.scale <= MIN_SCALE}
        onClick={() => updatePrefs({ scale: Math.max(MIN_SCALE, +(prefs.scale - 0.15).toFixed(2)) })}
        className={presenting ? "bg-transparent text-inherit" : undefined}
      >
        <Minus aria-hidden="true" />
      </Button>
      <span className="w-12 text-center text-sm tabular-nums" aria-live="polite">
        {Math.round(prefs.scale * 100)}%
      </span>
      <Button
        type="button"
        size={presenting ? "icon" : "icon-sm"}
        variant="outline"
        aria-label={`Larger ${scaleLabel}`}
        disabled={prefs.scale >= MAX_SCALE}
        onClick={() => updatePrefs({ scale: Math.min(MAX_SCALE, +(prefs.scale + 0.15).toFixed(2)) })}
        className={presenting ? "bg-transparent text-inherit" : undefined}
      >
        <Plus aria-hidden="true" />
      </Button>
    </div>
  );

  const partFill = highlightFill(highlight, prefs.highlightStrength, prefs.theme);
  const highlightControls = (
    <div className="space-y-2">
      {highlight === "gray" ? null : (
        <div role="group" aria-label="Highlight color" className="flex items-start gap-1.5">
          {HIGHLIGHTS.map((color) => {
            const selected = highlight === color;
            const { label } = HIGHLIGHT_COLORS[color];
            return (
              <button
                key={color}
                type="button"
                aria-label={label}
                aria-pressed={selected}
                title={label}
                onClick={() => changePref(pickHighlight(prefs, colorVision, color))}
                className="group/swatch flex flex-col items-center gap-1 text-xs outline-none"
              >
                <span
                  className={cn(
                    "grid size-8 place-items-center rounded-full border border-border transition-shadow",
                    "group-focus-visible/swatch:ring-2 group-focus-visible/swatch:ring-ring group-focus-visible/swatch:ring-offset-2 group-focus-visible/swatch:ring-offset-background",
                    selected && "ring-2 ring-foreground ring-offset-2 ring-offset-background",
                  )}
                  style={{ background: highlightOutline(color, "strong", prefs.theme) }}
                >
                  {selected ? <Check className="size-4 text-black" aria-hidden="true" /> : null}
                </span>
                {/* Some of these look the same to people who mix up colors. */}
                {extraMarks ? <span className={cn("min-w-10", selected && "font-semibold")}>{label}</span> : null}
              </button>
            );
          })}
        </div>
      )}
      <div role="group" aria-label="Highlight strength" className="flex items-center gap-1">
        {STRENGTHS.map((strength) => (
          <Button
            key={strength}
            type="button"
            size="sm"
            variant={prefs.highlightStrength === strength ? "default" : "outline"}
            aria-pressed={prefs.highlightStrength === strength}
            onClick={() => changePref({ highlightStrength: strength })}
          >
            {HIGHLIGHT_STRENGTHS[strength].label}
          </Button>
        ))}
      </div>
      {/* How the part will look on the page colors chosen above. */}
      <p
        className="rounded-md px-3 py-2 text-sm"
        style={{ background: colors.background, color: colors.foreground }}
        aria-hidden="true"
      >
        <span
          className="rounded-[0.15em] px-0.5"
          style={{
            background: partFill,
            boxShadow: `0 0 0 0.2em ${partFill}${extraMarks ? `, -0.25em 0 0 0.2em ${colors.foreground}` : ""}`,
          }}
        >
          This is the part being read.
        </span>
      </p>
    </div>
  );

  const currentChapterIndex = findChapterIndex(chapters, currentChapter);
  const goToChapterAt = (index: number) => {
    const chapter = chapters[index];
    if (!chapter) return;
    playReaderSound("turn");
    viewRef.current?.goToChapter?.(chapter.href);
  };
  const chapterControls =
    chapters.length > 0 ? (
      <ChapterPicker
        chapters={chapters}
        currentIndex={currentChapterIndex}
        presenting={presenting}
        compact={alone && !presenting}
        onPick={goToChapterAt}
      />
    ) : null;

  const layoutButtons = (
    <div role="group" aria-label="Pages on screen" className="flex items-center gap-1">
      {LAYOUTS.map(({ value, label, Icon }) => (
        <Button
          key={value}
          type="button"
          size={presenting ? "default" : "sm"}
          variant={prefs.layout === value ? "default" : "outline"}
          aria-pressed={prefs.layout === value}
          onClick={() => {
            if (prefs.layout !== value) changePref({ layout: value });
          }}
          className={presenting && prefs.layout !== value ? "bg-transparent text-inherit" : undefined}
        >
          <Icon aria-hidden="true" />
          {label}
        </Button>
      ))}
    </div>
  );

  const motionAndSound = (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={animationSwitchId} className="text-sm">
          Page turn animation
          {reducedMotion ? (
            <span className="block text-xs text-muted-foreground">Off while your device asks for less motion</span>
          ) : null}
        </label>
        <Switch
          id={animationSwitchId}
          checked={prefs.pageAnimation}
          onCheckedChange={(on) => changePref({ pageAnimation: on })}
        />
      </div>
      <div className="flex items-center justify-between gap-4">
        <label htmlFor={soundSwitchId} className="flex items-center gap-1.5 text-sm">
          {prefs.sounds ? (
            <Volume2 className="size-4" aria-hidden="true" />
          ) : (
            <VolumeX className="size-4" aria-hidden="true" />
          )}
          Sounds
        </label>
        <Switch id={soundSwitchId} checked={prefs.sounds} onCheckedChange={setSounds} />
      </div>
    </div>
  );

  /** A row of choices that works like the page colors above. */
  const textChoice = <T extends string>(
    name: string,
    options: Record<T, { label: string }>,
    value: T,
    pick: (value: T) => Partial<ReaderPrefs>,
  ) => (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-muted-foreground">{name}</p>
      <div role="group" aria-label={name} className="flex items-center gap-1">
        {(Object.keys(options) as T[]).map((option) => (
          <Button
            key={option}
            type="button"
            size={presenting ? "default" : "sm"}
            variant={value === option ? "default" : "outline"}
            aria-pressed={value === option}
            onClick={() => changePref(pick(option))}
            className={presenting && value !== option ? "bg-transparent text-inherit" : undefined}
          >
            {options[option].label}
          </Button>
        ))}
      </div>
    </div>
  );

  const pageLook = (
    <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size={presenting ? "default" : "sm"}
          variant="ghost"
          aria-label="Page look"
          className={presenting ? "text-inherit hover:bg-white/10" : undefined}
        >
          <Type aria-hidden="true" />
          <span className={cn("tabular-nums", alone && !presenting && "hidden @3xl:inline")}>
            {Math.round(prefs.scale * 100)}%
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="max-h-(--radix-popover-content-available-height) w-auto space-y-3 overflow-y-auto p-3"
      >
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Page colors</p>
          {themeButtons}
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            {book.format === "pdf" ? "Zoom" : "Text size"}
          </p>
          {scaleButtons}
        </div>
        {book.format === "epub" ? (
          <>
            {textChoice("Font", PAGE_FONTS, prefs.font, (font) => ({ font }))}
            {textChoice("Line spacing", LINE_SPACINGS, prefs.spacing, (spacing) => ({ spacing }))}
            {alone && !presenting ? textChoice("Margins", PAGE_MARGINS, prefs.margins, (margins) => ({ margins })) : null}
          </>
        ) : null}
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">Pages</p>
          {layoutButtons}
          <p className="text-xs text-muted-foreground">Two pages show side by side when the reader is wide enough.</p>
        </div>
        {/* Reading alone, there is no part. */}
        {alone ? null : (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Highlight for the part being read</p>
            {highlightControls}
          </div>
        )}
        <div className="space-y-1.5">
          <p id={visionLabelId} className="text-xs font-medium text-muted-foreground">Color vision</p>
          <ColorVisionChoice labelledBy={visionLabelId} className="max-w-xs" />
        </div>
        <div className="space-y-1.5 border-t border-border pt-3">{motionAndSound}</div>
      </PopoverContent>
    </Popover>
  );

  const bookSearch = (
    <BookSearch
      search={search}
      presenting={presenting}
      inRoom={book.inRoom}
      getLanguage={() => viewRef.current?.getLanguage?.()}
      onOpenCard={(selection) => {
        setSearchOpen(false);
        selectWord(selection);
      }}
    />
  );

  const sidePanelButton = sidePanel ? (
    <Button
      type="button"
      size="default"
      variant={sidePanelOpen ? "secondary" : "ghost"}
      onClick={toggleSidePanel}
      aria-expanded={sidePanelOpen}
      aria-controls={sidePanelId}
      title={sidePanelOpen ? `Hide ${sidePanelLabel.toLowerCase()}` : `Show ${sidePanelLabel.toLowerCase()}`}
      className={sidePanelOpen ? undefined : "bg-transparent text-inherit"}
    >
      <ListOrdered aria-hidden="true" />
      {sidePanelLabel}
      {sidePanelCount ? (
        <span className="rounded-sm bg-[#ffd24a] px-1.5 text-xs font-bold tabular-nums text-black">
          {sidePanelCount}
        </span>
      ) : null}
    </Button>
  ) : null;

  const presentButton = (
    <Button
      type="button"
      size={presenting ? "default" : "sm"}
      variant={presenting ? "secondary" : "outline"}
      className={presenting ? undefined : "ml-auto @3xl:ml-0"}
      onClick={togglePresent}
      aria-pressed={presenting}
      aria-label={presenting ? "Exit screen share view" : "Screen share view"}
      title={presenting ? "Exit screen share view" : "Screen share view"}
    >
      {presenting ? <ScreenShareOff aria-hidden="true" /> : <ScreenShare aria-hidden="true" />}
      {presenting ? (
        "Exit screen share view"
      ) : (
        <>
          <span className="@md:hidden">Share view</span>
          <span className="hidden @md:inline">Screen share view</span>
        </>
      )}
    </Button>
  );

  return (
    <OverlayContainerContext.Provider value={presentRoot}>
    <section
      ref={rootRef}
      tabIndex={-1}
      aria-label={`Book reader: ${title}`}
      data-present={presenting ? "true" : undefined}
      data-idle={controlsIdle ? "true" : undefined}
      data-reader-theme={prefs.theme}
      className={cn(
        "group/reader relative flex flex-col overflow-hidden outline-none",
        presenting
          ? "fixed inset-0 z-[70] h-dvh w-screen data-[idle=true]:cursor-none"
          : "bj-surface rounded-md border border-border shadow-sm",
        fill && !presenting && "h-full min-h-0",
        className,
      )}
      style={presenting ? { background: colors.frame, color: colors.foreground } : undefined}
      onKeyDown={keysAnywhere ? undefined : handleKeys}
    >
      {fileInput}
      {/* Top bar */}
      <div
        className={cn(
          "flex shrink-0 flex-wrap items-center border-b",
          presenting ? "gap-2 border-white/15 px-4 py-3" : "@container gap-x-1.5 gap-y-0.5 border-border px-2 py-1.5",
        )}
        style={presenting ? { background: colors.frame } : undefined}
      >
        {search.shown ? (
          <FoundBar
            search={search}
            presenting={presenting}
            // The bar goes away with the pressed button in it; the arrow keys still have to turn pages.
            onLeave={() => rootRef.current?.focus({ preventScroll: true })}
          />
        ) : (
          <h2
            className={cn(
              "min-w-0 flex-1 truncate pl-1 font-semibold",
              presenting ? "text-xl" : "text-sm text-foreground",
              // On a phone the chapter needs the room; the title is in the menu there.
              alone && !presenting && "max-md:sr-only",
            )}
            title={title}
          >
            {title}
          </h2>
        )}

        {presenting ? (
          <div className={cn("flex flex-wrap items-center justify-end gap-2", HIDES_WHEN_IDLE)}>
            {chapterControls}
            {bookSearch}
            {pageLook}
            {sidePanelButton}
            {presentButton}
          </div>
        ) : (
          <>
            {/* The found place needs their room; the chapter's name is also under the page. */}
            {search.shown ? null : alone ? (
              // On a phone everything fits one row: the chapter takes what the buttons leave.
              <div className="flex min-w-0 max-md:flex-1 max-md:basis-32">{chapterControls}</div>
            ) : (
              chapterControls
            )}
            {/* In a narrow reader the buttons get a row of their own, so their text fits. */}
            {alone ? null : <span aria-hidden="true" className="h-0 basis-full @3xl:hidden" />}

            {bookSearch}
            {pageLook}
          </>
        )}

        {alone && !presenting && book.format === "epub" ? (
          <ReadAloudControl viewRef={viewRef} status={status} bookKey={book.key} title={title} />
        ) : null}

        {alone && !presenting ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" size="icon-sm" variant="ghost" aria-label="More" title="More">
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="truncate">{title}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={togglePresent}>
                <ScreenShare aria-hidden="true" />
                Screen share view
              </DropdownMenuItem>
              {menuItems}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                <FolderOpen aria-hidden="true" />
                Open another book
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={closeBook}>
                <X aria-hidden="true" />
                Close book
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        {!presenting && !alone ? (
          <>
            {toolbarAction}
            <Popover
              open={tipOpen}
              onOpenChange={(open) => {
                if (!open) dismissShareTip();
              }}
            >
              <PopoverAnchor asChild>{presentButton}</PopoverAnchor>
              <PopoverContent
                align="end"
                aria-label="Sharing your screen?"
                className="w-72 space-y-2 p-3"
                onOpenAutoFocus={(event) => event.preventDefault()}
                // The book and the sidebar take the focus by themselves; only a press closes the tip.
                onFocusOutside={(event) => event.preventDefault()}
              >
                <p className="text-sm font-semibold">Sharing your screen?</p>
                <p className="text-sm text-muted-foreground">
                  Screen share view fills the screen with the book and hides your buttons while you don&apos;t use them.
                </p>
                <div className="flex gap-2 pt-1">
                  <Button type="button" size="sm" onClick={togglePresent}>
                    Open it
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={dismissShareTip}>
                    Not now
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="Change book"
              title="Change book: open another PDF or EPUB"
              onClick={() => fileInputRef.current?.click()}
            >
              <FolderOpen aria-hidden="true" />
              <span className={cn("hidden", toolbarAction ? "@5xl:inline" : "@4xl:inline")}>Change book</span>
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label="Close book"
              title="Close book"
              onClick={closeBook}
            >
              <X aria-hidden="true" />
            </Button>
          </>
        ) : null}
      </div>

      {sessionBar ? (
        <div
          className={cn("shrink-0 border-b", presenting ? "border-white/15" : "border-border")}
          style={presenting ? { background: colors.frame } : undefined}
        >
          {sessionBar}
        </div>
      ) : null}

      {/* Page, with the side panel beside it in screen share view */}
      <div className={cn("flex min-w-0", presenting || fill ? "min-h-0 flex-1" : "shrink-0")}>
      <div
        // Outside present mode the page needs a set height: as a flex-1 child of a column with
        // no set height, the page sized itself to the book and the EPUB frame grew forever.
        // In `fill` mode the parent sets that height, so the page takes what is left.
        className={cn(
          "relative min-w-0 flex-1 overflow-hidden",
          presenting || fill ? "min-h-0" : "h-[min(78vh,960px)]",
        )}
        style={{ background: colors.frame }}
      >
        {pageOverlay ? (
          <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3">
            <div className="pointer-events-auto max-w-full">{pageOverlay}</div>
          </div>
        ) : null}
        <div
          className="absolute inset-0"
          style={
            reducedMotion
              ? undefined
              : {
                  opacity: reflowing ? 0.25 : 1,
                  filter: reflowing ? "blur(3px)" : "none",
                  transform: reflowing ? "scale(0.985)" : "none",
                  transition: "opacity 220ms ease, filter 220ms ease, transform 260ms ease",
                }
          }
        >
        {book.inRoom && !shownPages ? null : (
          <View
            controlRef={viewRef}
            data={book.data}
            bookKey={book.key}
            theme={prefs.theme}
            scale={prefs.scale}
            font={prefs.font}
            spacing={prefs.spacing}
            margins={alone ? prefs.margins : "narrow"}
            highlight={highlight}
            extraMarks={extraMarks}
            highlightStrength={prefs.highlightStrength}
            layout={prefs.layout}
            pageAnimation={prefs.pageAnimation}
            presenting={presenting}
            reducedMotion={reducedMotion}
            onStatus={setStatus}
            onError={handleViewError}
            focus={focus}
            partWords={partWords}
            blurOutside={blurOutside}
            jumpToken={jumpToken}
            onFocusNormalized={onFocusNormalized}
            onWordSelected={selectWord}
            onTitle={keepTitle}
            onChapters={setChapters}
            onFocusText={onFocusText}
            picking={picking}
            onPick={onPick}
            onPickCancel={onPickCancel}
            onPageInteract={closePopovers}
            roomPages={book.inRoom ? (shownPages ?? undefined) : undefined}
            onEdge={book.inRoom ? tellEdge : undefined}
          />
        )}
        </div>
      </div>
      {presenting && sidePanel ? (
        <aside
          id={sidePanelId}
          aria-label={sidePanelLabel}
          aria-hidden={!sidePanelOpen}
          inert={!sidePanelOpen}
          className="relative shrink-0 overflow-hidden border-white/15"
          style={{
            width: sidePanelOpen ? "min(22rem, 40vw)" : 0,
            borderLeftWidth: sidePanelOpen ? 1 : 0,
            background: colors.frame,
            transition: reducedMotion ? undefined : `width ${SIDE_PANEL_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          }}
        >
          {/* A fixed width inside, so the panel's own text never re-wraps while it slides. */}
          <div className="absolute inset-y-0 left-0 w-[min(22rem,40vw)]">{sidePanel}</div>
        </aside>
      ) : null}
      </div>

      <WordTools
        word={word}
        onSave={onSaveWord}
        saveHint={saveWordHint}
        savedWords={savedWords}
        savedCount={wordsSavedCount}
        presenting={presenting}
        reducedMotion={reducedMotion}
      />

      {/* Navigation. Kept in the middle: Discord puts the streamer's name over the bottom left
          corner of a shared screen, and its own button over the right one. */}
      <div
        className={cn("shrink-0 border-t", presenting ? "border-white/15 px-4 py-3" : "border-border px-2 py-1.5")}
        style={presenting ? { background: colors.frame } : undefined}
      >
      <div className="mx-auto flex w-full max-w-3xl items-center gap-2">
        <Button
          type="button"
          size={presenting ? "lg" : "sm"}
          variant={presenting ? "outline" : "ghost"}
          onClick={() => viewRef.current?.prev()}
          className={presenting ? cn("bg-transparent text-inherit", HIDES_WHEN_IDLE) : undefined}
        >
          <ChevronLeft aria-hidden="true" />
          <span className={alone && !presenting ? "max-sm:sr-only" : undefined}>Previous</span>
        </Button>

        <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
          {alone && !presenting ? (
            <PageMenu
              status={status}
              isPdf={book.format === "pdf"}
              read={pagesRead.count}
              goesToAura={sendPages !== undefined}
              onChangeRead={pagesRead.change}
              onGoToPage={(page) => viewRef.current?.goToPage?.(page)}
            />
          ) : (
            <p
              id={statusId}
              aria-live="polite"
              className={cn(
                "max-w-full truncate text-center font-semibold tabular-nums",
                presenting ? "text-2xl" : "text-xs text-foreground",
              )}
            >
              {status.label || "Loading…"}
            </p>
          )}
          {progressPercent !== null ? (
            <div
              role={canJump ? "slider" : "progressbar"}
              tabIndex={canJump ? 0 : undefined}
              aria-label={canJump ? "Jump to a point in the book" : "Progress through the book"}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPercent}
              title={canJump ? "Click to jump to that point in the book" : undefined}
              onClick={
                canJump
                  ? (event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      if (rect.width <= 0) return;
                      viewRef.current?.goToProgress?.((event.clientX - rect.left) / rect.width);
                    }
                  : undefined
              }
              onKeyDown={
                canJump
                  ? (event) => {
                      const step = event.shiftKey ? 0.1 : 0.01;
                      const now = status.progress ?? 0;
                      if (event.key === "ArrowRight" || event.key === "ArrowUp") {
                        event.preventDefault();
                        event.stopPropagation();
                        viewRef.current?.goToProgress?.(now + step);
                      } else if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
                        event.preventDefault();
                        event.stopPropagation();
                        viewRef.current?.goToProgress?.(now - step);
                      }
                    }
                  : undefined
              }
              className={cn(
                "w-full max-w-md overflow-hidden rounded-full",
                presenting ? "h-1.5 bg-white/20" : "h-1.5 cursor-pointer bg-muted",
              )}
            >
              <div
                className="h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-out"
                style={{
                  transform: `scaleX(${Math.max(0.01, progressPercent / 100)})`,
                  background: presenting ? "#ffd24a" : undefined,
                }}
              />
            </div>
          ) : null}
        </div>

        {status.pageCount && !presenting && !alone && !book.inRoom ? (
          <form
            className="hidden items-center gap-1.5 sm:flex"
            onSubmit={(event) => {
              event.preventDefault();
              const page = Number(pageInput);
              if (Number.isFinite(page)) viewRef.current?.goToPage?.(page);
            }}
          >
            <label htmlFor={`${statusId}-page`} className="text-xs text-muted-foreground">
              Page
            </label>
            <input
              id={`${statusId}-page`}
              inputMode="numeric"
              value={pageInput}
              onChange={(event) => setPageInput(event.target.value.replace(/[^0-9]/g, ""))}
              className="h-8 w-14 rounded-md border border-input bg-background px-2 text-center text-sm tabular-nums"
            />
            <Button type="submit" size="sm" variant="outline">
              Go
            </Button>
          </form>
        ) : null}

        <Button
          type="button"
          size={presenting ? "lg" : "sm"}
          variant={presenting ? "outline" : "ghost"}
          onClick={() => viewRef.current?.next()}
          className={presenting ? cn("bg-transparent text-inherit", HIDES_WHEN_IDLE) : undefined}
        >
          <span className={alone && !presenting ? "max-sm:sr-only" : undefined}>Next</span>
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      </div>

      {!presenting ? (
        <p className="sr-only">
          Use the left and right arrow keys to turn pages. Click a word in an EPUB to see what it
          means. Screen share view fills the screen with large page numbers, which reads well when
          shared on Discord.
        </p>
      ) : null}
    </section>
    </OverlayContainerContext.Provider>
  );
}
