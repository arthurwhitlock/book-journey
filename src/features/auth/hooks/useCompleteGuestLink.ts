"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import {
  clearGuestLinkToken,
  readGuestLinkToken,
} from "@/features/auth/lib/guestLinkToken";

/**
 * After a guest connects Discord, moves the guest's profile and data onto the
 * Discord account. Runs once per signed-in user while a link token is stored.
 */
export function useCompleteGuestLink(enabled: boolean) {
  const linkState = useQuery(api.guestLink.getViewerLinkState, enabled ? {} : "skip");
  const completeGuestLink = useMutation(api.guestLink.completeGuestLink);
  const attemptedForUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !linkState?.hasDiscord) {
      return;
    }

    if (attemptedForUserRef.current === linkState.authUserId) {
      return;
    }

    const token = readGuestLinkToken();

    if (!token) {
      return;
    }

    attemptedForUserRef.current = linkState.authUserId;

    void completeGuestLink({ token })
      .then((result) => {
        if (result.status === "still_guest") {
          attemptedForUserRef.current = null;
          return;
        }

        clearGuestLinkToken();

        if (result.status === "linked") {
          toast("Discord connected. Your guest profile is now saved to your Discord account.");
        } else if (result.status === "linked_account") {
          toast("Discord connected. You can now sign in with Discord too.");
        } else if (result.status === "discord_account_in_use") {
          toast(
            "This Discord account already has its own BookJourney profile, so you're signed in to that one. Your other account was left as it was.",
          );
        }
      })
      .catch(() => {
        // Leave the token for one more try on the next page load.
        attemptedForUserRef.current = null;
      });
  }, [enabled, linkState, completeGuestLink]);
}
