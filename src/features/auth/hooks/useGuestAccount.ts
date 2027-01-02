"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation } from "convex/react";
import { useCallback, useEffect, useRef } from "react";

import { api } from "../../../../convex/_generated/api";

/**
 * Runs something that needs an account. Someone without one becomes a guest first,
 * with the name they wrote. Calls made before the new account is known to the server
 * would be refused, so the work waits for it.
 */
export function useGuestAccount() {
  const { isAuthenticated } = useConvexAuth();
  const { signIn } = useAuthActions();
  const upsertProfile = useMutation(api.users.upsertCurrentUser);
  const updateProfile = useMutation(api.users.updateProfile);
  const waiting = useRef<{ name: string; go: () => void; fail: (error: unknown) => void } | null>(null);

  useEffect(() => {
    const next = waiting.current;
    if (!isAuthenticated || !next) return;
    waiting.current = null;
    void (async () => {
      await upsertProfile({});
      if (next.name) await updateProfile({ displayName: next.name });
    })().then(next.go, next.fail);
  }, [isAuthenticated, updateProfile, upsertProfile]);

  return useCallback(
    async (name: string) => {
      if (isAuthenticated) return;
      await new Promise<void>((go, fail) => {
        waiting.current = { name: name.trim(), go, fail };
        signIn("anonymous").catch((error: unknown) => {
          waiting.current = null;
          fail(error);
        });
      });
    },
    [isAuthenticated, signIn],
  );
}
