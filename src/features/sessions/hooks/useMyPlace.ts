"use client";

import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import { userErrorMessage } from "@/lib/errorMessage";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type PlaceStep = "join" | "ask" | "listen" | "skip" | "return";

const PROBLEMS: Record<PlaceStep, string> = {
  join: "You couldn't sit down. Try again.",
  ask: "You couldn't get a turn. Try again.",
  listen: "Your card couldn't be taken off. Try again.",
  skip: "Your turn couldn't be skipped. Try again.",
  return: "Couldn't put you back in turn. Try again.",
};

/** What someone can do about their own place at the table, one step at a time. */
export function useMyPlace(sessionId: Id<"sessions">) {
  const joinSession = useMutation(api.sessions.joinSessionServer);
  const joinQueue = useMutation(api.queue.joinQueueServer);
  const leaveQueue = useMutation(api.queue.leaveQueueServer);
  const skipMyTurn = useMutation(api.queue.skipMyTurnServer);
  const setMySkipTag = useMutation(api.queue.setMySkipTagServer);
  const [busy, setBusy] = useState<PlaceStep | null>(null);

  const steps: Record<PlaceStep, () => Promise<unknown>> = {
    join: () => joinSession({ sessionId }),
    ask: () => joinQueue({ sessionId }),
    listen: () => leaveQueue({ sessionId }),
    skip: () => skipMyTurn({ sessionId }),
    return: () => setMySkipTag({ sessionId, isSkipped: false }),
  };

  async function take(step: PlaceStep) {
    if (busy) return;
    setBusy(step);
    try {
      await steps[step]();
    } catch (error) {
      toast.error(userErrorMessage(error, PROBLEMS[step]));
    } finally {
      setBusy(null);
    }
  }

  return { busy, take };
}
