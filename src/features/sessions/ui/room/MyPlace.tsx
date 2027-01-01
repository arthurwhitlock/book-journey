"use client";

import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import type { QueueItem } from "@/features/queue/types";
import { useMyPlace } from "@/features/sessions/hooks/useMyPlace";
import type { Id } from "../../../../../convex/_generated/dataModel";

/**
 * The one main button beside the cards. While someone reads or hosts, the book puts it in
 * `slotRef` ("Done reading", "Next reader"); for everyone else it is about their own card.
 */
export function MyPlace({
  sessionId,
  seat,
  isSeated,
  bookHasButton,
  needsPasscode,
  onEnterPasscode,
  slotRef,
}: {
  sessionId: Id<"sessions">;
  /** This person's place in the queue. */
  seat?: QueueItem;
  isSeated: boolean;
  bookHasButton: boolean;
  needsPasscode: boolean;
  onEnterPasscode: () => void;
  slotRef: (element: HTMLElement | null) => void;
}) {
  const { busy, take } = useMyPlace(sessionId);

  const button = (step: Parameters<typeof take>[0], label: ReactNode, quiet = false) => (
    <button type="button" data-quiet={quiet || undefined} disabled={busy !== null} onClick={() => void take(step)}>
      {busy === step ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
      {label}
    </button>
  );

  let own: ReactNode;
  if (!isSeated) own = button("join", "Take a seat");
  else if (needsPasscode) {
    own = (
      <button type="button" onClick={onEnterPasscode}>
        Enter the passcode
      </button>
    );
  } else if (!seat || seat.status === "done") own = button("ask", "I'd like a turn", bookHasButton);
  else if (seat.isSkipped) own = button("return", "Take turns again", bookHasButton);
  else if (seat.status === "reading") own = button("skip", "Skip my turn", true);
  else own = button("listen", "Just listen", true);

  return (
    <>
      <div ref={slotRef} className="contents" />
      {own}
    </>
  );
}
