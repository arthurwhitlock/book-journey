"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { userErrorMessage } from "@/lib/errorMessage";
import type { SelectedWord } from "./types";

/** After this long without an answer the button says why it waits. */
const SLOW_SAVE_MS = 6000;

export type SaveStatus = "idle" | "saving" | "slow" | "saved" | "error";

/**
 * Saving one word. The server connection holds a save back while it is offline and
 * sends it later, so a long wait says so instead of showing "Saving…" forever.
 */
export function useSaveWord(
  selection: SelectedWord,
  onSave: ((selection: SelectedWord) => Promise<void>) | undefined,
  alreadySaved: boolean,
) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  const shown: SaveStatus = status === "idle" && alreadySaved ? "saved" : status;

  const save = useCallback(async () => {
    if (!onSave || shown === "saving" || shown === "slow" || shown === "saved") return;
    setStatus("saving");
    setError(null);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setStatus("slow"), SLOW_SAVE_MS);
    try {
      await onSave(selection);
      setStatus("saved");
    } catch (reason) {
      setStatus("error");
      setError(userErrorMessage(reason, "The word couldn't be saved. Try again."));
    } finally {
      window.clearTimeout(timerRef.current);
    }
  }, [onSave, selection, shown]);

  return {
    status: shown,
    busy: shown === "saving" || shown === "slow",
    message:
      shown === "slow" ? "Still saving. The word is sent as soon as your connection is back." : shown === "error" ? error : null,
    save: () => void save(),
  };
}

export type SaveWordState = ReturnType<typeof useSaveWord>;
