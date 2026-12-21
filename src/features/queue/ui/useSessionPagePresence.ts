"use client";

import { useMutation } from "convex/react";
import { useEffect } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const EVERY_MS = 30_000;

/**
 * Tells BookJourney that this session page is open, every 30 seconds while it
 * is, and right away when the tab comes back into view. In a Discord voice
 * session, a reader who isn't in the voice channel is passed over once their
 * page has gone quiet for a few minutes, and keeps their place for when it
 * comes back.
 */
export function useSessionPagePresence(sessionId: Id<"sessions">, enabled: boolean) {
  const seen = useMutation(api.queue.seenOnSessionPageServer);
  useEffect(() => {
    if (!enabled) return;
    const say = () => {
      if (document.visibilityState === "hidden") return;
      seen({ sessionId }).catch(() => undefined);
    };
    say();
    const timer = window.setInterval(say, EVERY_MS);
    document.addEventListener("visibilitychange", say);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", say);
    };
  }, [enabled, seen, sessionId]);
}
