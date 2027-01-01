"use client";

import { Check, Copy, X } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";

import { buildSessionInviteUrl } from "@/features/sessions/lib/inviteLinks";
import {
  forgetJustOpened,
  readJustOpened,
  savedJustOpened,
  watchJustOpened,
} from "@/features/sessions/lib/justOpened";
import { useCopied } from "@/hooks/useCopied";

/** The note from the home page for a room it has just opened, or null. Closing it forgets it. */
export function useJustOpened(sessionId: string) {
  const saved = useSyncExternalStore(
    watchJustOpened,
    () => savedJustOpened(sessionId),
    () => null,
  );
  const note = useMemo(() => readJustOpened(saved), [saved]);
  return { note, close: () => forgetJustOpened(sessionId) };
}

/** The first thing a host needs in a new room: the link to send, and the passcode if it has one. */
export function RoomOpenedNote({
  sessionId,
  passcode,
  onClose,
}: {
  sessionId: string;
  passcode?: string;
  onClose: () => void;
}) {
  const { copied, failed, copy } = useCopied();
  const link = typeof window === "undefined" ? "" : buildSessionInviteUrl(window.location.origin, sessionId);

  return (
    <aside
      aria-label="Your room is open"
      className="bj-paper bj-paper-bar bj-drop flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 py-2 pr-2 pl-4 text-sm"
    >
      <p className="mr-auto min-w-0">
        <span className="font-medium">Your room is open.</span>{" "}
        <span className="text-[var(--paper-soft)]">
          {passcode ? "Send the link and the passcode to your friends." : "Send the link to your friends."}
        </span>{" "}
        {failed ? <span className="break-all select-all">{link}</span> : null}
      </p>
      {passcode ? (
        <span>
          Passcode <b className="tracking-widest select-all">{passcode}</b>
        </span>
      ) : null}
      <button
        type="button"
        data-primary="true"
        className="bj-paper-button inline-flex items-center gap-1.5 px-3 py-1.5 text-sm"
        onClick={() => void copy(passcode ? `${link}\nPasscode: ${passcode}` : link)}
      >
        {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        <span aria-live="polite">{copied ? "Copied" : passcode ? "Copy link and passcode" : "Copy the invite link"}</span>
      </button>
      <button type="button" className="bj-tool p-1.5" onClick={onClose} aria-label="Close this note">
        <X className="size-4" aria-hidden="true" />
      </button>
    </aside>
  );
}
