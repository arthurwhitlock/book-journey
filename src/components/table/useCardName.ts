"use client";

import { useSyncExternalStore } from "react";

/** As long as a name that fits on a card. */
export const MAX_CARD_NAME = 24;

const KEY = "bj-card-name";
const listeners = new Set<() => void>();
let written: string | null = null;

function read() {
  if (written === null) {
    try {
      written = sessionStorage.getItem(KEY) ?? "";
    } catch {
      written = "";
    }
  }
  return written;
}

function write(next: string) {
  written = next.slice(0, MAX_CARD_NAME);
  try {
    sessionStorage.setItem(KEY, written);
  } catch {
    // Without storage the name lasts until the page is closed.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The name a visitor writes on their card, the same one wherever a card shows, for this visit. */
export function useCardName() {
  const name = useSyncExternalStore(subscribe, read, () => "");
  return [name, write] as const;
}
