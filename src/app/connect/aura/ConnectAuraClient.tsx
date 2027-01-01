"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { saveGuestLinkToken } from "@/features/auth/lib/guestLinkToken";
import { signInLabel } from "@/features/auth/lib/signInLabel";
import { userErrorMessage } from "@/lib/errorMessage";
import { api } from "../../../../convex/_generated/api";

/**
 * Where the Aura app sends people to connect their books. Someone who already has an
 * account here keeps it: Aura is added to it, the way Discord is from Settings.
 */
export default function ConnectAuraClient() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const profile = useQuery(api.users.getCurrentUser, isAuthenticated ? {} : "skip");
  const linkState = useQuery(api.guestLink.getViewerLinkState, isAuthenticated ? {} : "skip");
  const startGuestLink = useMutation(api.guestLink.startGuestLink);
  const { signIn } = useAuthActions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loading = isLoading || (isAuthenticated && (profile === undefined || linkState === undefined));
  const connected = linkState?.hasAura ?? false;
  const name = (profile?.displayName || profile?.name) ?? "Reader";

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      if (isAuthenticated) {
        const link = await startGuestLink({ provider: "aura" });
        if (link) saveGuestLinkToken(link.token);
      }
      await signIn("aura", { redirectTo: "/connect/aura" });
    } catch (caught) {
      setError(userErrorMessage(caught, "Aura couldn't be connected. Please try again."));
      setBusy(false);
    }
  }

  return (
    <main
      id="main-content"
      className="relative z-10 mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-4 py-10"
    >
      <section className="bj-paper bj-paper-margin bj-rise w-full rounded-(--bj-sheet) py-8 pr-7 pl-16">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/aura-icon.png" alt="" width={96} height={96} className="size-10 rounded-(--bj-chip)" />
        {loading ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-[var(--paper-soft)]">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            One moment.
          </p>
        ) : connected ? (
          <>
            <h1 className="mt-4 flex items-center gap-2 font-display text-3xl leading-tight font-medium tracking-tight">
              <Check className="size-6 shrink-0" aria-hidden="true" />
              Aura is connected
            </h1>
            <p className="mt-3 text-sm">Go back to the Aura app. Your books are there now.</p>
            <p className="mt-6 text-sm">
              <Link href="/dashboard" className="underline underline-offset-4">
                Open My Books here
              </Link>
            </p>
          </>
        ) : (
          <>
            <h1 className="mt-4 font-display text-3xl leading-tight font-medium tracking-tight">Connect Aura</h1>
            <p className="mt-3 text-sm">
              Put your books on to-dos in the Aura app. Aura sees their titles, authors and covers, never your files.
            </p>
            <button
              type="button"
              onClick={() => void connect()}
              disabled={busy}
              className="bj-paper-button mt-6 flex w-full items-center justify-center gap-2 px-4 py-3 text-base font-medium"
            >
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {busy ? "Redirecting..." : isAuthenticated ? `Connect Aura to ${name}` : "Continue with Aura"}
            </button>
            {error ? (
              <p role="alert" className="mt-4 text-sm text-[#8f2f24]">
                {error}
              </p>
            ) : null}
            <p className="mt-4 text-sm text-[var(--paper-soft)]">
              {isAuthenticated ? (
                profile?.isGuest ? (
                  "Your guest profile, books and sessions move to your Aura account."
                ) : (
                  `You signed in with ${signInLabel(profile)}. Your profile, books and sessions stay as they are.`
                )
              ) : (
                <>
                  Do you read here with Discord?{" "}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      void signIn("discord", { redirectTo: "/connect/aura" }).catch((caught) => {
                        setError(userErrorMessage(caught, "Failed to sign in."));
                        setBusy(false);
                      });
                    }}
                    className="underline underline-offset-4"
                  >
                    Sign in with Discord first
                  </button>{" "}
                  and your books come along.
                </>
              )}
            </p>
          </>
        )}
      </section>
    </main>
  );
}
