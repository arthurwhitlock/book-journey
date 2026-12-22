"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "bj-part-full-screen";

const listeners = new Set<() => void>();
/** Holds the choice for this page when storage is off. */
let unsaved: boolean | null = null;

function read() {
  if (unsaved !== null) return unsaved;
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Another tab changed it.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function change(on: boolean) {
  unsaved = null;
  try {
    if (on) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, "off");
  } catch {
    unsaved = on;
  }
  listeners.forEach((listener) => listener());
}

/**
 * Whether the part being read may fill this person's screen. Their own choice, kept on
 * this device for every session: while it is off, neither their turn nor the host opens it.
 */
export function usePartFullScreen() {
  const on = useSyncExternalStore(subscribe, read, () => true);
  return [on, change] as const;
}
