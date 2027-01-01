"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { api } from "../../../../convex/_generated/api";
import {
  clearGuestLinkToken,
  readGuestLinkToken,
} from "@/features/auth/lib/guestLinkToken";

const PROVIDER_NAMES = { discord: "Discord", aura: "Aura" } as const;

/**
 * After someone connects Discord or Aura, moves their profile and data onto that
 * account. Runs once per signed-in user while a link token is stored.
 */
export function useCompleteGuestLink(enabled: boolean) {
  const linkState = useQuery(api.guestLink.getViewerLinkState, enabled ? {} : "skip");
  const completeGuestLink = useMutation(api.guestLink.completeGuestLink);
  const attemptedForUserRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !(linkState?.hasDiscord || linkState?.hasAura)) {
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
          const name = PROVIDER_NAMES[result.provider];
          toast(`${name} connected. Your guest profile is now saved to your ${name} account.`);
        } else if (result.status === "linked_account") {
          const name = PROVIDER_NAMES[result.provider];
          toast(`${name} connected. You can now sign in with ${name} too.`);
        } else if (result.status === "discord_account_in_use" || result.status === "aura_account_in_use") {
          const name = result.status === "aura_account_in_use" ? "Aura" : "Discord";
          toast(
            `This ${name} account already has its own BookJourney profile, so you're signed in to that one. Your other account was left as it was.`,
          );
        }
      })
      .catch(() => {
        // Leave the token for one more try on the next page load.
        attemptedForUserRef.current = null;
      });
  }, [enabled, linkState, completeGuestLink]);
}
