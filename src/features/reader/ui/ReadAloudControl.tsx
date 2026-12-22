"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { Mic, MicOff } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "../../../../convex/_generated/api";
import { advance, normalizeWord, pageDone, spokenWords } from "../lib/readAloud";
import type { ReaderStatus, ReaderViewHandle } from "./types";

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function recognitionClass(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/**
 * Book Journey Plus, read aloud: while you read the page out loud, the words
 * you have read turn green, and the page turns once you reach its end. Pages,
 * words and time are saved to your Plus totals for this book.
 */
export function ReadAloudControl({
  viewRef,
  status,
  bookKey,
  title,
}: {
  viewRef: RefObject<ReaderViewHandle | null>;
  status: ReaderStatus | null;
  bookKey: string;
  title: string;
}) {
  const { isAuthenticated } = useConvexAuth();
  const plus = useQuery(api.plus.getMyPlus, isAuthenticated ? {} : "skip");
  const totals = useQuery(api.readAloud.getMineServer, isAuthenticated && plus?.active ? { bookKey } : "skip");
  const record = useMutation(api.readAloud.recordServer);
  const [listening, setListening] = useState(false);
  const [open, setOpen] = useState(false);
  const [sessionPages, setSessionPages] = useState(0);

  const recognitionRef = useRef<Recognition | null>(null);
  const listeningRef = useRef(false);
  const pageRef = useRef<{ words: string[]; read: number; done: boolean }>({ words: [], read: 0, done: false });
  const pendingRef = useRef({ words: 0, pages: 0, since: 0 });

  const flush = useCallback(
    (finished = false) => {
      const pending = pendingRef.current;
      const seconds = pending.since ? (Date.now() - pending.since) / 1000 : 0;
      if (pending.words === 0 && pending.pages === 0 && seconds < 5 && !finished) return;
      void record({ bookKey, title, words: pending.words, pages: pending.pages, seconds, finished }).catch(() => {});
      pendingRef.current = { words: 0, pages: 0, since: listeningRef.current ? Date.now() : 0 };
    },
    [bookKey, record, title],
  );

  const loadPage = useCallback(async () => {
    const words = (await viewRef.current?.getPageWords?.()) ?? [];
    pageRef.current = { words: words.map(normalizeWord), read: 0, done: false };
    viewRef.current?.markReadWords?.(0);
  }, [viewRef]);

  // A new page on screen, turned by us or by the reader: follow along from its start.
  useEffect(() => {
    if (listeningRef.current) void loadPage();
  }, [status?.label, status?.progress, loadPage]);

  const onHeard = useCallback(
    (transcript: string, final: boolean) => {
      const page = pageRef.current;
      if (page.done || page.words.length === 0) return;
      const read = advance(page.words, page.read, spokenWords(transcript));
      if (final) page.read = read;
      viewRef.current?.markReadWords?.(read);
      if (!pageDone(read, page.words.length)) return;
      page.done = true;
      pendingRef.current.words += page.words.length;
      pendingRef.current.pages += 1;
      setSessionPages((count) => count + 1);
      const finished = (status?.progress ?? 0) >= 0.995;
      flush(finished);
      if (finished) {
        toast.success("You read this book to the end. Well done!");
        return;
      }
      window.setTimeout(() => viewRef.current?.next(), 600);
    },
    [flush, status?.progress, viewRef],
  );

  const stop = useCallback(() => {
    listeningRef.current = false;
    setListening(false);
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    viewRef.current?.markReadWords?.(0);
    flush();
    pendingRef.current.since = 0;
  }, [flush, viewRef]);

  const start = useCallback(async () => {
    const Klass = recognitionClass();
    if (!Klass) {
      toast.error("This browser can't turn speech into text. Try Chrome, Edge or Safari.");
      return;
    }
    const recognition = new Klass();
    recognition.lang = viewRef.current?.getLanguage?.() || navigator.language || "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i]!;
        onHeard(result[0].transcript, result.isFinal);
      }
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        toast.error("Allow the microphone for this site to read aloud.");
        stop();
      }
    };
    // Browsers end recognition after a pause; keep listening until the reader stops.
    recognition.onend = () => {
      if (listeningRef.current && recognitionRef.current === recognition) {
        try {
          recognition.start();
        } catch {
          stop();
        }
      }
    };
    recognitionRef.current = recognition;
    listeningRef.current = true;
    pendingRef.current = { words: 0, pages: 0, since: Date.now() };
    setListening(true);
    setOpen(false);
    await loadPage();
    try {
      recognition.start();
    } catch {
      stop();
    }
  }, [loadPage, onHeard, stop, viewRef]);

  useEffect(() => () => stop(), [stop]);

  const minutes = totals ? Math.round(totals.seconds / 60) : 0;

  if (listening) {
    return (
      <Button type="button" size="sm" variant="secondary" onClick={stop} aria-pressed title="Stop reading aloud">
        <MicOff aria-hidden="true" />
        Stop{sessionPages ? ` · ${sessionPages} ${sessionPages === 1 ? "page" : "pages"}` : ""}
      </Button>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" size="sm" variant="ghost" aria-label="Read aloud" title="Read aloud (Plus)">
          <Mic aria-hidden="true" />
          <span className="hidden @5xl:inline">Read aloud</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-3 text-sm">
        <p className="font-medium">✦ Read aloud</p>
        <p className="text-muted-foreground">
          Read the page out loud. The words you read turn green, and the page turns when you reach its end. Your
          pages, words and time are kept for this book.
        </p>
        {plus?.active ? (
          <>
            <p className="text-xs text-muted-foreground">
              Your browser turns your voice into text: in Chrome and Edge that happens on Google&apos;s or
              Microsoft&apos;s servers, in Safari on Apple&apos;s or on your device. BookJourney never receives your
              audio, only the counts.
            </p>
            {totals ? (
              <p className="text-xs">
                So far in this book: {totals.pages} pages, {totals.words.toLocaleString()} words, {minutes} min
                {totals.finishedAt ? " · finished" : ""}
              </p>
            ) : null}
            <Button type="button" size="sm" onClick={() => void start()} className="w-full">
              <Mic aria-hidden="true" />
              Start and allow the microphone
            </Button>
          </>
        ) : (
          <Button asChild size="sm" className="w-full">
            <Link href="/plus">Read aloud comes with Plus</Link>
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
