"use client";

import { useMutation } from "convex/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useGuestAccount } from "@/features/auth/hooks/useGuestAccount";
import type { RoomAccess } from "@/features/sessions/lib/openRoom";
import { userErrorMessage } from "@/lib/errorMessage";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

export type SeatWish = {
  /** For someone without an account: the name on their card. */
  name: string;
  /** No place in the queue for now. */
  listenFirst: boolean;
  passcode: string;
};

/** What the door knows about someone's knock: nothing yet, waiting for the host, let in, or turned away. */
export type Knock = "pending" | "approved" | "rejected" | null;

/**
 * Takes someone from the invitation to a seat in one press: a guest account if they
 * have none, the passcode if the room asks for one, or a knock the host answers.
 */
export function useTakeSeat({
  sessionId,
  access,
  knock,
  isSeated,
}: {
  sessionId: Id<"sessions">;
  access: RoomAccess;
  knock: Knock;
  isSeated: boolean;
}) {
  const becomeGuest = useGuestAccount();
  const joinSession = useMutation(api.sessions.joinSessionServer);
  const verifyPasscode = useMutation(api.sessions.verifySessionPasscodeServer);
  const requestJoin = useMutation(api.sessions.requestPrivateSessionJoinServer);
  const [isSitting, setIsSitting] = useState(false);
  const [hasAsked, setHasAsked] = useState(false);
  const [hasKnocked, setHasKnocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Whether the seat asked for at the door is for listening, for when the host says yes. */
  const listenFirst = useRef(false);

  const sit = useCallback(
    async (wish: SeatWish) => {
      if (isSitting) return;
      if (access === "passcode" && !wish.passcode.trim()) {
        setError("Write the passcode from your invitation.");
        return;
      }
      listenFirst.current = wish.listenFirst;
      setHasAsked(true);
      setIsSitting(true);
      setError(null);
      try {
        await becomeGuest(wish.name);
        if (access === "private" && knock !== "approved") {
          const { status } = await requestJoin({ sessionId });
          if (status !== "approved") {
            setHasKnocked(true);
            setIsSitting(false);
            return;
          }
        }
        if (access === "passcode") {
          const { verified } = await verifyPasscode({ sessionId, passcode: wish.passcode.trim() });
          if (!verified) {
            setError("That isn't this room's passcode. Check it with your host.");
            setIsSitting(false);
            return;
          }
        }
        // It stays "sitting" until the room knows about the new seat.
        await joinSession({ sessionId, listenFirst: wish.listenFirst });
      } catch (cause) {
        setError(userErrorMessage(cause, "You couldn't be seated just now. Try again in a moment."));
        setIsSitting(false);
      }
    },
    [access, becomeGuest, isSitting, joinSession, knock, requestJoin, sessionId, verifyPasscode],
  );

  // Let in while this page was waiting: sit down without another press.
  const lastKnock = useRef<Knock>(knock);
  useEffect(() => {
    const wasWaiting = lastKnock.current === "pending";
    lastKnock.current = knock;
    if (!wasWaiting || knock !== "approved" || isSeated) return;
    joinSession({ sessionId, listenFirst: listenFirst.current }).catch((cause: unknown) => {
      setError(userErrorMessage(cause, "You were let in, but couldn't be seated. Try again."));
    });
  }, [isSeated, joinSession, knock, sessionId]);

  const isBeingLetIn = hasKnocked && knock === "approved" && !error;
  return { sit, isSitting: !isSeated && (isSitting || isBeingLetIn), hasAsked, error };
}
