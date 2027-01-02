import { useCallback, useEffect, useRef, useState } from "react";

import type { PageSpan } from "../lib/bookPages";
import { dayFrom, type DayOfReading, dayOf, pagesRead, PageWatch, unsentPages, withSent } from "../lib/readPages";
import { loadDayOfReading, saveDayOfReading } from "../lib/readerStorage";

const TICK_MS = 1000;

/** Tells Aura that `by` more pages were read on `day`. Rejects when that didn't arrive. */
export type SendPages = (day: string, by: number) => Promise<unknown>;

/**
 * Counts the pages of a book read today, on this device. Time only goes by while the page is
 * on the screen; another tab or a locked phone stops it. With `send`, the number goes to Aura.
 */
export function usePagesRead(bookKey: string | null, onScreen: PageSpan[] | undefined, send?: SendPages) {
  const [day, setDay] = useState<DayOfReading | null>(null);
  const dayRef = useRef<DayOfReading | null>(null);
  const spansRef = useRef(onScreen);
  const bookRef = useRef(bookKey);
  useEffect(() => {
    spansRef.current = onScreen;
  }, [onScreen]);

  useEffect(() => {
    bookRef.current = bookKey;
    if (bookKey === null) return;
    let watch: PageWatch | null = null;
    const keep = (next: DayOfReading) => {
      dayRef.current = next;
      setDay(next);
    };
    /** Takes up today's count; at midnight a new one begins. */
    const today = () => {
      const date = dayOf(new Date());
      const current = dayRef.current;
      if (current?.day === date && watch) return { current, watch };
      const next = dayFrom(loadDayOfReading(bookKey), date);
      watch = new PageWatch(new Set(next.pages));
      keep(next);
      return { current: next, watch };
    };
    today();
    let before = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      // A computer that slept doesn't count the night.
      const passed = Math.min(now - before, TICK_MS * 2);
      before = now;
      const spans = spansRef.current;
      if (document.visibilityState !== "visible" || !spans?.length) return;
      const { current, watch: pages } = today();
      const done = pages.pass(spans, passed);
      if (done.length === 0) return;
      const next = { ...current, pages: [...current.pages, ...done] };
      saveDayOfReading(bookKey, next);
      keep(next);
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
      dayRef.current = null;
      setDay(null);
    };
  }, [bookKey]);

  // One at a time: what was read meanwhile goes with the next one. After a failure the next
  // page, or the next time the book is open today, tries again.
  const sendingRef = useRef(false);
  useEffect(() => {
    if (!send || !day || bookKey === null || sendingRef.current) return;
    const by = unsentPages(day);
    if (by === 0) return;
    sendingRef.current = true;
    send(day.day, by).then(
      () => {
        sendingRef.current = false;
        // The book may be closed by now, or the day over.
        const kept = withSent(loadDayOfReading(bookKey), day.day, by);
        if (!kept) return;
        saveDayOfReading(bookKey, kept);
        if (bookRef.current !== bookKey) return;
        dayRef.current = kept;
        setDay(kept);
      },
      () => {
        sendingRef.current = false;
      },
    );
  }, [bookKey, day, send]);

  /** Puts the count right by hand. */
  const change = useCallback(
    (by: number) => {
      const current = dayRef.current;
      if (!current || bookKey === null) return;
      const next = { ...current, change: Math.max(-current.pages.length, current.change + by) };
      saveDayOfReading(bookKey, next);
      dayRef.current = next;
      setDay(next);
    },
    [bookKey],
  );

  return { count: day ? pagesRead(day) : 0, change };
}
