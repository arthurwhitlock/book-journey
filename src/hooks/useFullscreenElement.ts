"use client";

import { createContext, useContext, useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

/** The element shown full screen, if any. */
export function useFullscreenElement(): HTMLElement | null {
  return useSyncExternalStore(
    subscribe,
    () => (document.fullscreenElement as HTMLElement | null) ?? null,
    () => null,
  );
}

/**
 * Set by a full-window view (such as the reader's screen share view) to the element
 * that holds it, so menus and pop-ups opened inside it are drawn inside it too.
 */
export const OverlayContainerContext = createContext<HTMLElement | null>(null);

/**
 * Where menus, pop-ups and tooltips should be put. In full screen only the full-screen
 * element and what is inside it are drawn, and a full-window view covers the page, so
 * content put in the page's body would be hidden.
 */
export function usePortalContainer(): HTMLElement | undefined {
  const overlay = useContext(OverlayContainerContext);
  const fullscreen = useFullscreenElement();
  if (overlay) return overlay;
  return fullscreen ?? undefined;
}
