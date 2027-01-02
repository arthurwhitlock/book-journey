import type { RefObject } from "react";

import type { PageSpan } from "../lib/bookPages";
import type { FocusPassage, PassageAnchor } from "../lib/passage";
import type { RoomPages } from "../lib/roomPages";
import type { WordPlace } from "../lib/wordRole";
import type {
  HighlightInk,
  HighlightStrength,
  LineSpacing,
  PageFont,
  PageLayout,
  PageMargins,
  ReaderTheme,
} from "../lib/readerStorage";

export type ReaderStatus = {
  /** Short, human text such as "Page 12 of 240" or "Chapter 3 · 42%". */
  label: string;
  /** The page alone, such as "Page 12 of 240", once it is known. */
  pageLabel?: string;
  page?: number;
  pageCount?: number;
  /** EPUB: true when the numbers are those of the printed book. */
  printedPages?: boolean;
  /** The pages on screen, and how much of each. */
  onScreen?: PageSpan[];
  /** 0..1 when known */
  progress?: number;
  /** EPUB: the chapter on screen, as named in the book's contents. */
  chapterHref?: string;
};

/** One entry of an EPUB's table of contents. */
export type ReaderChapter = { label: string; href: string; depth: number };

/** One place in the book with the words somebody searched for. */
export type FoundPlace = {
  /** EPUB: the file in the book, and the paragraph in it. PDF: 0, and the page. */
  section: number;
  block: number;
  /** Which one it is when a paragraph or page has several, from 0. */
  nth: number;
  /** The chapter or page to show with it, such as "Chapter 3" or "Page 12". */
  where: string;
  /** The word as the book has it, and the text around it. */
  before: string;
  match: string;
  after: string;
  /** Pages from the page on screen to it: 0 on that page, below 0 before it. */
  away: number;
};

/** How many places a search lists. */
export const MAX_FOUND_PLACES = 200;

export type FoundPlaces = {
  /** In reading order. Of a word that is everywhere, only the places around the page on screen. */
  places: FoundPlace[];
  /** The places closest to the page on screen, the closest first. */
  near: number[];
  /** How many places in the book come before the first one listed. */
  first: number;
  total: number;
  /** True when a book has no fixed pages, so `away` is worked out from the length of the text. */
  estimated: boolean;
};

export type ReaderViewHandle = {
  next: () => void;
  prev: () => void;
  first?: () => void;
  last?: () => void;
  goToPage?: (page: number) => void;
  /** EPUB: open a chapter from the table of contents. */
  goToChapter?: (href: string) => void;
  /** Jump to a point in the book, 0..1. */
  goToProgress?: (progress: number) => void;
  /** Where the page on screen starts, for "Start the part here". */
  getVisibleStart?: () => Promise<PassageAnchor | null>;
  /** EPUB, read aloud: the words on the page on screen, in reading order. */
  getPageWords?: () => Promise<string[] | null>;
  /** EPUB, read aloud: marks the first `count` words of the page as read. */
  markReadWords?: (count: number) => void;
  /** EPUB: the book's language from its file, such as "en". */
  getLanguage?: () => string | undefined;
  /** Looks for words in the whole book. Stops early when `signal` is aborted. */
  findWords?: (words: string, signal: AbortSignal) => Promise<FoundPlaces>;
  /** Turns to a found place and marks it, and remembers the page from before the search. */
  showFound?: (place: FoundPlace, words: string) => void;
  /** Takes the mark away. With `goBack` it also returns to the page from before the search. */
  leaveFound?: (goBack: boolean) => void;
};

export type SelectedWord = {
  word: string;
  /** The sentence or paragraph around the word. */
  context: string;
  /** The paragraph on both sides of the word, to find the meaning that fits there. */
  place?: WordPlace;
  /** Book language from its metadata, such as "en" or "tr". */
  language?: string;
  /** Where the word is on screen, for the menu beside it. Without it the word card opens. */
  rect?: ScreenRect;
};

/** A place in the window, in CSS pixels. */
export type ScreenRect = { left: number; top: number; width: number; height: number };

export type ReaderViewProps = {
  data: ArrayBuffer;
  bookKey: string;
  theme: ReaderTheme;
  scale: number;
  /** EPUB: how the text is set. */
  font?: PageFont;
  spacing?: LineSpacing;
  margins?: PageMargins;
  presenting: boolean;
  reducedMotion: boolean;
  onStatus: (status: ReaderStatus) => void;
  onError: (message: string) => void;
  /** Plain prop (not `ref`) so it survives next/dynamic wrappers. */
  controlRef: RefObject<ReaderViewHandle | null>;
  /** The part being read in a session. */
  focus?: FocusPassage | null;
  /** EPUB: about how many words one reader's part has. */
  partWords?: number;
  /** Color and strength behind the part being read. */
  highlight?: HighlightInk;
  /** For people who mix up colors: also mark the part, the found word and links without color. */
  extraMarks?: boolean;
  highlightStrength?: HighlightStrength;
  /** One page, or two side by side when the frame is wide enough. */
  layout?: PageLayout;
  /** Slide the page when it turns. */
  pageAnimation?: boolean;
  /** Blur everything outside `focus`. */
  blurOutside?: boolean;
  /** Changes when the view should turn to `focus`. */
  jumpToken?: number;
  /** A part that runs past a chapter's end, moved to where it really is. */
  onFocusNormalized?: (passage: FocusPassage) => void;
  /** A word was clicked or right-clicked; null when the reader moved on from it. */
  onWordSelected?: (selection: SelectedWord | null) => void;
  /** EPUB: the book's own title, once it is read. */
  onTitle?: (title: string) => void;
  /** EPUB: the table of contents, once the book has one. */
  onChapters?: (chapters: ReaderChapter[]) => void;
  /** While true, a click or tap on a paragraph (EPUB) or page (PDF) picks where reading starts. */
  picking?: boolean;
  onPick?: (anchor: PassageAnchor) => void;
  onPickCancel?: () => void;
  /**
   * A click or tap on the page itself, such as closing a popover opened from the top bar.
   * True when it did close one, so the same click doesn't also ask about a word.
   */
  onPageInteract?: () => boolean | void;
  /**
   * The text of the part being read, one string per paragraph (EPUB) or page (PDF), and
   * the book's language when the file names it.
   */
  onFocusText?: (paragraphs: string[] | null, language?: string) => void;
  /**
   * The room's book, for someone who doesn't have its file: only the pages around the part,
   * which the server hands out as the room reads on. `data` is then not used.
   */
  roomPages?: RoomPages;
  /** The reader turned past the first or last page that is here. */
  onEdge?: () => void;
};
