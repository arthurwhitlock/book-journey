"use client";

import { useEffect, useState } from "react";
import { BookmarkPlus, Check, ExternalLink, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { lookUpWord, type WordLookup } from "../lib/dictionary";
import type { SelectedWord } from "./types";
import { WordSounds } from "./WordSounds";

type WordPopupProps = {
  selection: SelectedWord | null;
  onClose: () => void;
  /** Saves the word to the room's word list. Left out on the solo reader. */
  onSave?: (selection: SelectedWord) => Promise<void>;
  /** How many words this person has saved in the session. */
  savedCount?: number;
  presenting?: boolean;
  reducedMotion?: boolean;
};

type SaveState = "idle" | "saving" | "saved" | "error";

export function WordPopup({
  selection,
  onClose,
  onSave,
  savedCount,
  presenting = false,
  reducedMotion = false,
}: WordPopupProps) {
  const [lookup, setLookup] = useState<WordLookup | null>(null);
  const [isLooking, setIsLooking] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");

  const word = selection?.word;
  const language = selection?.language;

  useEffect(() => {
    if (!word) return;
    let cancelled = false;
    setLookup(null);
    setSaveState("idle");
    setIsLooking(true);
    void lookUpWord(word, language)
      .then((result) => {
        if (!cancelled) setLookup(result);
      })
      .catch(() => {
        if (!cancelled) setLookup({ word, language: null, senses: [], source: null, sourceUrl: null });
      })
      .finally(() => {
        if (!cancelled) setIsLooking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [word, language]);

  useEffect(() => {
    if (!selection) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selection, onClose]);

  if (!selection) return null;

  const save = async () => {
    if (!onSave || saveState === "saving" || saveState === "saved") return;
    setSaveState("saving");
    try {
      await onSave(selection);
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  };

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label={`Meaning of ${selection.word}`}
      className={cn(
        "absolute right-3 top-3 z-30 flex max-h-[min(70vh,32rem)] w-[min(22rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-xl",
        !reducedMotion && "animate-in fade-in-0 slide-in-from-top-2 duration-200",
        presenting && "right-5 top-20 text-base",
      )}
    >
      <header className="flex items-start gap-2 border-b border-border px-4 py-3">
        <Sparkles className="mt-1 size-4 shrink-0 text-amber-500" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{selection.word}</p>
          {lookup?.senses[0]?.partOfSpeech ? (
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {lookup.senses[0].partOfSpeech}
              {lookup.language ? ` · ${lookup.language}` : ""}
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Close"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </header>

      <WordSounds
        word={selection.word}
        language={selection.language ?? lookup?.language ?? null}
        meaning={isLooking ? undefined : lookup?.senses[0]?.definition}
      />

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
        {isLooking ? (
          <p className="text-muted-foreground">Looking it up…</p>
        ) : lookup && lookup.senses.length > 0 ? (
          <ol className="space-y-2.5">
            {lookup.senses.map((sense, index) => (
              <li key={index} className="leading-relaxed">
                <span className="mr-1 font-semibold text-muted-foreground">{index + 1}.</span>
                {sense.definition}
                {sense.example ? (
                  <span className="mt-0.5 block italic text-muted-foreground">“{sense.example}”</span>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-muted-foreground">
            No meaning found for this word. You can still save it and talk about it together.
          </p>
        )}

        {selection.context ? (
          <p className="mt-3 border-l-2 border-amber-400/70 pl-2 text-xs leading-relaxed text-muted-foreground">
            {selection.context}
          </p>
        ) : null}
      </div>

      <footer className="flex items-center gap-2 border-t border-border px-4 py-2.5">
        {onSave ? (
          <Button
            type="button"
            size="sm"
            variant={saveState === "saved" ? "secondary" : "default"}
            onClick={() => void save()}
            disabled={saveState === "saving" || saveState === "saved"}
          >
            {saveState === "saved" ? <Check aria-hidden="true" /> : <BookmarkPlus aria-hidden="true" />}
            {saveState === "saved" ? "Saved" : saveState === "saving" ? "Saving…" : "Save to room words"}
          </Button>
        ) : null}
        {typeof savedCount === "number" ? (
          <span
            className="ml-auto flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-1 text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-300"
            title="Words you saved in this session"
          >
            <Sparkles className="size-3" aria-hidden="true" />
            {savedCount} {savedCount === 1 ? "word" : "words"}
          </span>
        ) : lookup?.sourceUrl ? (
          <a
            href={lookup.sourceUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="ml-auto flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
          >
            {lookup.source}
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        ) : lookup?.source ? (
          <span className="ml-auto text-xs text-muted-foreground">{lookup.source}</span>
        ) : null}
        {saveState === "error" ? (
          <p role="alert" className="w-full text-xs text-destructive">
            The word couldn&apos;t be saved. Try again.
          </p>
        ) : null}
      </footer>
    </aside>
  );
}
