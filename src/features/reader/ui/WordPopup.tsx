"use client";

import { BookmarkPlus, Check, ExternalLink, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { WordLookup, WordSense } from "../lib/dictionary";
import { baseLanguage } from "../lib/language";
import type { SelectedWord } from "./types";
import type { SaveWordState } from "./useSaveWord";
import type { WordSoundsState } from "./useWordSounds";
import { SenseOrigin } from "./SenseOrigin";
import { WordSounds } from "./WordSounds";

type WordPopupProps = {
  selection: SelectedWord;
  /** Null while the word is being looked up. */
  lookup: WordLookup | null;
  sounds: WordSoundsState;
  onClose: () => void;
  /** Left out where words can't be saved, such as on the solo reader. */
  saving?: SaveWordState;
  /** Why the word can't be saved right now, such as not having joined. */
  saveHint?: string;
  /** How many words this person has saved in the session. */
  savedCount?: number;
  presenting: boolean;
  reducedMotion: boolean;
};

function Meaning({ sense }: { sense: WordSense }) {
  return (
    <>
      <SenseOrigin sense={sense} />
      <p>{sense.definition}</p>
      {sense.explains ? (
        <p className="mt-0.5 text-muted-foreground">
          <span className="font-medium text-foreground">{sense.explains.word}:</span> {sense.explains.definition}
        </p>
      ) : null}
      {sense.example ? <p className="mt-0.5 italic text-muted-foreground">“{sense.example}”</p> : null}
    </>
  );
}

/** Everything about one word: its meanings, its sounds, and saving it. */
export function WordPopup({
  selection,
  lookup,
  sounds,
  onClose,
  saving,
  saveHint,
  savedCount,
  presenting,
  reducedMotion,
}: WordPopupProps) {
  const saved = saving?.status === "saved";
  const others = lookup?.senses.slice(1) ?? [];

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label={`Meaning of ${selection.word}`}
      className={cn(
        "absolute right-3 top-3 z-30 flex max-h-[min(70vh,32rem,calc(100%-1.5rem))] w-[min(22rem,calc(100%-1.5rem))] flex-col overflow-hidden rounded-md border border-border bg-popover text-popover-foreground shadow-xl",
        !reducedMotion && "animate-in fade-in-0 slide-in-from-top-2 duration-200",
        presenting && "right-5 top-20 max-h-[min(70vh,32rem,calc(100%-6.5rem))] text-base",
      )}
    >
      <header className="flex items-start gap-2 border-b border-border px-4 py-3">
        <Sparkles className="mt-1 size-4 shrink-0 text-amber-500" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{selection.word}</p>
          {/* Only said when it is another language than the book's. */}
          {lookup?.language && lookup.language !== (baseLanguage(selection.language) ?? "en") ? (
            <p className="text-xs uppercase tracking-wide text-muted-foreground">{lookup.language}</p>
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

      <WordSounds sounds={sounds} meaning={lookup?.senses[0]?.definition} />

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm" aria-live="polite">
        {lookup === null ? (
          <p className="text-muted-foreground">Looking it up…</p>
        ) : lookup.senses.length > 0 ? (
          <div className="space-y-3 leading-relaxed">
            <section aria-label={selection.place ? "In this sentence" : "First meaning"} className="rounded-md bg-amber-400/15 px-3 py-2">
              {others.length > 0 ? (
                <h3 className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                  {selection.place ? "Best guess for this sentence" : "First meaning"}
                </h3>
              ) : null}
              <Meaning sense={lookup.senses[0]!} />
            </section>
            {others.length > 0 ? (
              <section>
                <h3 className="text-xs font-semibold text-muted-foreground">Other meanings</h3>
                <ul className="mt-1.5 space-y-2.5">
                  {others.map((sense, index) => (
                    <li key={index}>
                      <Meaning sense={sense} />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        ) : (
          <p className="text-muted-foreground">
            No meaning found for this word.{saving ? " You can still save it and talk about it together." : null}
          </p>
        )}

        {selection.context ? (
          <p className="mt-3 border-l-2 border-amber-400/70 pl-2 text-xs leading-relaxed text-muted-foreground">
            {selection.context}
          </p>
        ) : null}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-4 py-2.5">
        {saving ? (
          <Button
            type="button"
            size="sm"
            variant={saved ? "secondary" : "default"}
            onClick={saving.save}
            disabled={saved || saving.busy}
          >
            {saved ? <Check aria-hidden="true" /> : <BookmarkPlus aria-hidden="true" />}
            {saved ? "Saved" : saving.busy ? "Saving…" : "Save to room words"}
          </Button>
        ) : saveHint ? (
          <p className="text-xs text-muted-foreground">{saveHint}</p>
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
        {saving?.message ? (
          <p role="alert" className="w-full text-xs text-destructive">
            {saving.message}
          </p>
        ) : null}
      </footer>
    </aside>
  );
}
