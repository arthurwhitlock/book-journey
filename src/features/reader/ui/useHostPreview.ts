"use client";

import { useReducedMotion } from "framer-motion";
import { type RefObject, useCallback, useEffect, useMemo, useState } from "react";

import type { ParticipantListItem } from "@/features/participants/types";
import type { QueueItem } from "@/features/queue/types";
import {
  addToEnd,
  moveBack,
  nextPart,
  partAt,
  previewPeople,
  previewQueue,
  putInOrder,
  sendToEnd,
  takeOut,
} from "../lib/hostPreview";
import type { FocusPassage, PassageAnchor } from "../lib/passage";
import { countWords } from "../lib/readingPace";
import { DEFAULT_PART_WORDS } from "../../../../convex/lib/readingParts";
import type { BookReaderHandle } from "./BookReader";

/** How often a page without text, such as a cover, is asked again where reading could start. */
const LOOK_AGAIN_MS = 400;

/** What a session keeps on the server, kept here instead, for the host view on the Reader page. */
export function useHostPreview({
  on,
  reader,
  bookKey,
  isPdf,
}: {
  on: boolean;
  reader: RefObject<BookReaderHandle | null>;
  /** Changes with the open book; null without one. */
  bookKey: string | null;
  isPdf: boolean;
}) {
  const [people] = useState<ParticipantListItem[]>(() => previewPeople(Date.now()));
  const [queue, setQueue] = useState<QueueItem[]>(() => previewQueue(Date.now()));
  const [part, setPart] = useState<FocusPassage | null>(null);
  const [partWords, setPartWords] = useState(DEFAULT_PART_WORDS);
  const [partPages, setPartPages] = useState(1);
  const [blur, setBlur] = useState(true);
  const [picking, setPicking] = useState(false);
  const [jumpToken, setJumpToken] = useState(0);
  const [partText, setPartText] = useState<string[] | null>(null);
  const [language, setLanguage] = useState<string | undefined>(undefined);
  const [partFullScreen, setPartFullScreen] = useState(false);
  const [partStaysOpen, setPartStaysOpen] = useState(false);
  const reducedMotion = Boolean(useReducedMotion());
  const pages = isPdf ? partPages : null;

  // Another book, or the view opened again, starts over.
  const shows = on ? bookKey : null;
  const [showed, setShowed] = useState(shows);
  if (showed !== shows) {
    setShowed(shows);
    setPart(null);
    setPartPages(1);
    setPicking(false);
    setPartFullScreen(false);
  }

  /** Someone starts reading a new part: the book turns to it. */
  const turnTo = useCallback((next: FocusPassage | ((current: FocusPassage | null) => FocusPassage | null)) => {
    setPart(next);
    setJumpToken((token) => token + 1);
  }, []);

  // The first part starts on the page that is open, once there is text on it.
  const waitsForStart = on && bookKey !== null && part === null;
  useEffect(() => {
    if (!waitsForStart) return;
    let stopped = false;
    let timer: number | undefined;
    const look = async () => {
      const start = await reader.current?.getVisibleStart?.().catch(() => null);
      if (stopped) return;
      if (start) turnTo(partAt({ ...start, ...start.sentence }, isPdf ? 1 : null));
      else timer = window.setTimeout(() => void look(), LOOK_AGAIN_MS);
    };
    void look();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [isPdf, reader, turnTo, waitsForStart]);

  useEffect(() => {
    if (!picking) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPicking(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking]);

  const nextReader = useCallback(() => {
    setQueue((current) => sendToEnd(current, current[0]?.userId));
    turnTo((current) => current && nextPart(current, pages));
    if (!partStaysOpen) setPartFullScreen(false);
  }, [pages, partStaysOpen, turnTo]);
  /** Skipping the one who reads leaves their part to the next reader, as in a session. */
  const skip = useCallback((userId: string) => setQueue((current) => sendToEnd(current, userId)), []);
  const postpone = useCallback((userId: string) => setQueue((current) => moveBack(current, userId)), []);
  const reorder = useCallback((userIds: string[]) => setQueue((current) => putInOrder(current, userIds)), []);
  const remove = useCallback((userId: string) => setQueue((current) => takeOut(current, userId)), []);
  const add = useCallback(
    async (userId: string) => {
      const person = people.find((entry) => entry.userId === userId);
      if (person) setQueue((current) => addToEnd(current, person, Date.now()));
    },
    [people],
  );

  const setPartSize = useCallback(
    (size: number) => {
      if (!isPdf) {
        setPartWords(size);
        return;
      }
      setPartPages(size);
      setPart((current) => current && partAt(current, size));
    },
    [isPdf],
  );
  const pickStart = useCallback(
    (start: PassageAnchor) => {
      setPicking(false);
      turnTo(partAt(start, pages));
    },
    [pages, turnTo],
  );
  const cancelPick = useCallback(() => setPicking(false), []);
  const takeText = useCallback((paragraphs: string[] | null, textLanguage?: string) => {
    setPartText(paragraphs);
    setLanguage(textLanguage);
  }, []);

  const wordCount = useMemo(() => (partText ? countWords(partText) : 0), [partText]);
  const partLabel = !part
    ? null
    : isPdf
      ? part.start === part.end
        ? `Page ${part.start}`
        : `Pages ${part.start}–${part.end}`
      : wordCount > 0
        ? `${wordCount} ${wordCount === 1 ? "word" : "words"}`
        : null;

  return {
    isPdf,
    people,
    queue,
    partLabel,
    partText,
    wordCount,
    language,
    reducedMotion,
    partSize: isPdf ? partPages : partWords,
    setPartSize,
    blur,
    setBlur,
    picking,
    togglePick: () => setPicking((current) => !current),
    cancelPick,
    goToPart: part ? () => setJumpToken((token) => token + 1) : undefined,
    showPart: partText && partText.length > 0 ? () => setPartFullScreen(true) : undefined,
    partFullScreen,
    closePart: () => {
      setPartStaysOpen(false);
      setPartFullScreen(false);
    },
    partStaysOpen,
    setPartStaysOpen,
    nextReader,
    skip,
    postpone,
    reorder,
    remove,
    add,
    /** What the book itself needs, as a session gives it. */
    readerProps: {
      focus: part,
      partWords,
      blurOutside: blur && part !== null,
      jumpToken: part ? jumpToken : undefined,
      onFocusNormalized: setPart,
      onFocusText: takeText,
      picking,
      onPick: pickStart,
      onPickCancel: cancelPick,
    },
  };
}

export type HostPreview = ReturnType<typeof useHostPreview>;
