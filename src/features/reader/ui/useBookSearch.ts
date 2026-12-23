"use client";

import { type RefObject, useCallback, useEffect, useState } from "react";

import { searchWords } from "../lib/bookSearch";
import type { FoundPlaces, ReaderViewHandle } from "./types";

const TYPING_PAUSE_MS = 250;

/** `found` is null when the book couldn't be read. */
type SearchResult = { words: string; found: FoundPlaces | null };
type ShownPlace = { words: string; found: FoundPlaces; index: number; jumpToken: number | undefined };

/** Looking for words in the open book, and stepping through the places that have them. */
export function useBookSearch(viewRef: RefObject<ReaderViewHandle | null>, jumpToken: number | undefined) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [place, setPlace] = useState<ShownPlace | null>(null);
  const words = searchWords(typed);

  // Also when it opens again: other places may be the close ones by then.
  useEffect(() => {
    if (!words || !open) return;
    const stop = new AbortController();
    const timer = window.setTimeout(() => {
      void Promise.resolve(viewRef.current?.findWords?.(words, stop.signal))
        .catch(() => null)
        .then((found) => {
          if (!stop.signal.aborted) setResult({ words, found: found ?? null });
        });
    }, TYPING_PAUSE_MS);
    return () => {
      window.clearTimeout(timer);
      stop.abort();
    };
  }, [words, open, viewRef]);

  // Turning to the part being read ends the search; the view has taken its mark away by then.
  const shown = place && place.jumpToken === jumpToken ? place : null;

  const show = (words: string, found: FoundPlaces, index: number) => {
    const target = found.places[index];
    if (!target) return;
    setPlace({ words, found, index, jumpToken });
    setOpen(false);
    viewRef.current?.showFound?.(target, words);
  };

  const changeOpen = (next: boolean) => {
    if (next) setResult(null);
    setOpen(next);
  };

  const leave = (goBack: boolean) => {
    setPlace(null);
    viewRef.current?.leaveFound?.(goBack);
  };

  /** Another book was opened. */
  const reset = useCallback(() => {
    setOpen(false);
    setTyped("");
    setResult(null);
    setPlace(null);
  }, []);

  return {
    open,
    setOpen: changeOpen,
    typed,
    setTyped,
    words,
    /** The places for what is typed now, or null while the book is being searched. */
    result: result && result.words === words ? result : null,
    shown,
    show,
    leave,
    reset,
  };
}

export type BookSearchState = ReturnType<typeof useBookSearch>;
