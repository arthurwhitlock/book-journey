"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { useEffect } from "react";

import { useBackgroundTheme } from "@/components/background/BackgroundProvider";
import { api } from "../../../../convex/_generated/api";

/** Tells the room whether the signed-in reader has Plus, so Plus rooms unlock or fall back. */
export function PlusRoomSync() {
  const { isAuthenticated } = useConvexAuth();
  const plus = useQuery(api.plus.getMyPlus, isAuthenticated ? {} : "skip");
  const { setPlusUnlocked } = useBackgroundTheme();
  const active = Boolean(isAuthenticated && plus?.active);

  useEffect(() => {
    // Wait for the answer before locking, so a member's room doesn't flicker on load.
    if (isAuthenticated && plus === undefined) return;
    setPlusUnlocked(active);
  }, [active, isAuthenticated, plus, setPlusUnlocked]);

  return null;
}
