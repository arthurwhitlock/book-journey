"use client";

import { useCallback, useEffect, useState } from "react";

import { lookUpWord, type WordLookup } from "../lib/dictionary";
import { baseLanguage } from "../lib/language";
import { wordKey } from "../lib/wordSelection";
import type { SelectedWord } from "./types";
import { useSaveWord } from "./useSaveWord";
import { useWordSounds } from "./useWordSounds";
import { WordMenu } from "./WordMenu";
import { WordPopup } from "./WordPopup";

type OpenWord = { selection: SelectedWord; view: "menu" | "card" };

/** The word a reader asked about, and whether its menu or its card is open. */
export function useOpenWord() {
  const [open, setOpen] = useState<OpenWord | null>(null);
  /** A new word opens the menu beside it. Null closes the menu, but leaves an open card alone. */
  const select = useCallback((selection: SelectedWord | null) => {
    setOpen((current) =>
      selection ? { selection, view: selection.rect ? "menu" : "card" } : current?.view === "menu" ? null : current,
    );
  }, []);
  const openCard = useCallback(() => setOpen((current) => current && { ...current, view: "card" }), []);
  const close = useCallback(() => setOpen(null), []);
  return { open, select, openCard, close };
}

type WordToolsProps = {
  word: ReturnType<typeof useOpenWord>;
  /** Saves the word to the room's word list. Left out on the solo reader. */
  onSave?: (selection: SelectedWord) => Promise<void>;
  /** Why there is no saving right now, for a session where there usually is. */
  saveHint?: string;
  /** The words this person has saved, as `wordKey` spells them. */
  savedWords?: ReadonlySet<string>;
  /** How many words this person has saved in the session. */
  savedCount?: number;
  presenting?: boolean;
  reducedMotion?: boolean;
};

/** The menu beside a word, and the card with everything about it. */
export function WordTools({ word, ...props }: WordToolsProps) {
  if (!word.open) return null;
  const { selection } = word.open;
  return (
    <OpenWordTools
      // Another word starts afresh: no sound, no "Saved" and no meaning left from the last one.
      // The same word farther on can mean something else, so its place counts too.
      key={`${selection.language ?? ""}:${selection.word}:${selection.place?.before ?? ""}`}
      open={word.open}
      onOpenCard={word.openCard}
      onClose={word.close}
      {...props}
    />
  );
}

function OpenWordTools({
  open: { selection, view },
  onOpenCard,
  onClose,
  onSave,
  saveHint,
  savedWords,
  savedCount,
  presenting = false,
  reducedMotion = false,
}: Omit<WordToolsProps, "word"> & { open: OpenWord; onOpenCard: () => void; onClose: () => void }) {
  const { word, language, rect, place } = selection;
  const [lookup, setLookup] = useState<WordLookup | null>(null);

  useEffect(() => {
    let cancelled = false;
    void lookUpWord(word, language, place)
      .catch((): WordLookup => ({ word, language: null, senses: [], source: null, sourceUrl: null }))
      .then((result) => {
        if (!cancelled) setLookup(result);
      });
    return () => {
      cancelled = true;
    };
  }, [word, language, place]);

  const sounds = useWordSounds(word, baseLanguage(language) ?? lookup?.language ?? null);
  const saving = useSaveWord(selection, onSave, savedWords?.has(wordKey(word)) ?? false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (view === "menu" && rect) {
    return (
      <WordMenu
        word={word}
        rect={rect}
        lookup={lookup}
        sounds={sounds}
        saving={onSave ? saving : undefined}
        saveHint={saveHint}
        onOpenCard={onOpenCard}
        onClose={onClose}
        reducedMotion={reducedMotion}
      />
    );
  }
  return (
    <WordPopup
      selection={selection}
      lookup={lookup}
      sounds={sounds}
      saving={onSave ? saving : undefined}
      saveHint={saveHint}
      savedCount={savedCount}
      onClose={onClose}
      presenting={presenting}
      reducedMotion={reducedMotion}
    />
  );
}
