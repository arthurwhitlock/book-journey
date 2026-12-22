import type { RefObject } from "react";

import type { FocusPassage, PassageAnchor } from "../lib/passage";
import type { HighlightColor, HighlightStrength, PageLayout, ReaderTheme } from "../lib/readerStorage";

export type ReaderStatus = {
  /** Short, human text such as "Page 12 of 240" or "Chapter 3 · 42%". */
  label: string;
  page?: number;
  pageCount?: number;
  /** 0..1 when known */
  progress?: number;
  /** EPUB: the chapter on screen, as named in the book's contents. */
  chapterHref?: string;
};

/** One entry of an EPUB's table of contents. */
export type ReaderChapter = { label: string; href: string; depth: number };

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
};

export type SelectedWord = {
  word: string;
  /** The sentence or paragraph around the word. */
  context: string;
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
  highlight?: HighlightColor;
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
  /** A word was selected or right-clicked; null when the reader moved on from it. */
  onWordSelected?: (selection: SelectedWord | null) => void;
  /** EPUB: the table of contents, once the book has one. */
  onChapters?: (chapters: ReaderChapter[]) => void;
  /** While true, a click or tap on a paragraph (EPUB) or page (PDF) picks where reading starts. */
  picking?: boolean;
  onPick?: (anchor: PassageAnchor) => void;
  onPickCancel?: () => void;
  /** A click or tap on the page itself, such as closing a popover opened from the top bar. */
  onPageInteract?: () => void;
  /**
   * The text of the part being read, one string per paragraph (EPUB) or page (PDF), and
   * the book's language when the file names it.
   */
  onFocusText?: (paragraphs: string[] | null, language?: string) => void;
};
