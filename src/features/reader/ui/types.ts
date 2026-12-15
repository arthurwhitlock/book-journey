import type { RefObject } from "react";

import type { ReaderTheme } from "../lib/readerStorage";

export type ReaderStatus = {
  /** Short, human text such as "Page 12 of 240" or "Chapter 3 · 42%". */
  label: string;
  page?: number;
  pageCount?: number;
  /** 0..1 when known */
  progress?: number;
};

export type ReaderViewHandle = {
  next: () => void;
  prev: () => void;
  first?: () => void;
  last?: () => void;
  goToPage?: (page: number) => void;
};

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
};
