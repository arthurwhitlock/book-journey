"use client";

import { useSyncExternalStore } from "react";

import { CORNERS_KEY, DEFAULT_CORNERS, type Corners } from "./corners";

const listeners = new Set<() => void>();

function apply(next: Corners) {
  document.documentElement.dataset.corners = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  // Another tab changed it: follow along.
  const onStorage = (event: StorageEvent) => {
    if (event.key === CORNERS_KEY) apply(event.newValue === "square" ? "square" : "round");
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function read(): Corners {
  return document.documentElement.dataset.corners === "square" ? "square" : "round";
}

function setCorners(next: Corners) {
  try {
    localStorage.setItem(CORNERS_KEY, next);
  } catch {
    // Storage can be blocked; the choice lasts for this visit.
  }
  apply(next);
}

/** The corner style of every card, button and sheet of paper. It lives on <html data-corners>. */
export function useCorners() {
  const corners = useSyncExternalStore(subscribe, read, () => DEFAULT_CORNERS);
  return { corners, setCorners };
}
