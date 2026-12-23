"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

const PREFIX = "bj-tour-";
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function wasSeen(name: string) {
  try {
    return localStorage.getItem(PREFIX + name) === "seen";
  } catch {
    // Without storage the tour would come back on every visit, so it waits to be asked for.
    return true;
  }
}

function markSeen(name: string) {
  try {
    localStorage.setItem(PREFIX + name, "seen");
  } catch {
    // ignore
  }
  listeners.forEach((listener) => listener());
}

/** One page's tour: open or not, and whether this browser has been through it. */
export function useTour(name: string) {
  const [open, setOpen] = useState(false);
  // On the server everyone counts as having seen it, so nothing flashes on load.
  const seen = useSyncExternalStore(subscribe, () => wasSeen(name), () => true);

  const start = useCallback(() => setOpen(true), []);
  const dismiss = useCallback(() => markSeen(name), [name]);
  const close = useCallback(() => {
    setOpen(false);
    markSeen(name);
  }, [name]);

  return { open, seen, start, close, dismiss };
}
