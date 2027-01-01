"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../../convex/_generated/api";
import { useCompleteGuestLink } from "@/features/auth/hooks/useCompleteGuestLink";

type AuthSessionGuardProps = {
  children: ReactNode;
};

export function AuthSessionGuard({ children }: AuthSessionGuardProps) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { signOut } = useAuthActions();
  const touchActivity = useMutation(api.users.touchActivityServer);
  const hasTriggeredSignOutRef = useRef(false);
  // Someone who was seen signed out here has just made this session, so it can't be a
  // stale one. Their page stays while it is checked, with what they were doing on it.
  const [signedInHere, setSignedInHere] = useState(false);
  if (!signedInHere && !isLoading && !isAuthenticated) setSignedInHere(true);
  const sessionState = useQuery(
    api.users.getSessionState,
    isAuthenticated ? {} : "skip",
  );
  const isValidSession = isAuthenticated && !isLoading && sessionState?.valid === true;

  useCompleteGuestLink(isValidSession);

  useEffect(() => {
    if (!isAuthenticated) {
      hasTriggeredSignOutRef.current = false;
      return;
    }

    if (isLoading || sessionState === undefined || sessionState.valid) {
      return;
    }

    if (hasTriggeredSignOutRef.current) {
      return;
    }

    hasTriggeredSignOutRef.current = true;
    void signOut().catch(() => {
      // Best-effort cleanup; avoid unhandled rejections if server session is already gone.
    });
  }, [isAuthenticated, isLoading, sessionState, signOut]);

  useEffect(() => {
    if (!isValidSession) {
      return;
    }

    const touch = () => {
      void touchActivity({}).catch(() => {
        // Best-effort activity signal; skip retries on transient errors.
      });
    };

    touch();
    const intervalId = window.setInterval(touch, 10 * 60 * 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isValidSession, touchActivity]);

  if (!isAuthenticated) {
    return <>{children}</>;
  }

  if (isLoading || sessionState === undefined) {
    return signedInHere ? <>{children}</> : null;
  }

  if (!sessionState.valid) {
    return null;
  }

  return <>{children}</>;
}
