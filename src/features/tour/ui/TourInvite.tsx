"use client";

import { X } from "lucide-react";

/** One line for someone's first session. It waits to be pressed, so it never covers a reading in progress. */
export function TourInvite({ onStart, onDismiss }: { onStart: () => void; onDismiss: () => void }) {
  return (
    <aside
      aria-label="New to sessions?"
      className="bj-paper bj-paper-bar bj-drop flex shrink-0 items-center gap-x-3 gap-y-2 py-2 pr-2 pl-4 text-sm"
    >
      <p className="mr-auto">
        <span className="font-medium">First time in a session?</span>{" "}
        <span className="hidden text-[var(--paper-soft)] sm:inline">See how turns work in five short steps.</span>
      </p>
      <button type="button" data-primary="true" className="bj-paper-button px-3 py-1 text-sm" onClick={onStart}>
        Show me
      </button>
      <button type="button" className="bj-tool p-1.5" onClick={onDismiss} aria-label="Not now">
        <X className="size-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
