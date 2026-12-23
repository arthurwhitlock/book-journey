"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { userErrorMessage } from "@/lib/errorMessage";

function DiscordIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={className}
      fill="currentColor"
    >
      <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057.1 18.12.11 18.18.12 18.24a19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
    </svg>
  );
}

/** Aura's own app icon, the rounded square with the ring, from the Aura repo. */
function AuraLogo({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/brand/aura-icon.png" alt="" aria-hidden="true" width={96} height={96} className={className} />
  );
}

type Method = "guest" | "discord" | "aura";

/** One way in: a logo tile on the left, the label and a short note beside it. */
function MethodButton({
  logo,
  label,
  note,
  busyLabel,
  busy,
  disabled,
  primary,
  onClick,
  index,
}: {
  logo: React.ReactNode;
  label: string;
  note: string;
  busyLabel: string;
  busy: boolean;
  disabled: boolean;
  primary?: boolean;
  onClick: () => void;
  index: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-primary={primary ? "true" : undefined}
      style={{ "--bj-i": index } as React.CSSProperties}
      className="bj-paper-button bj-rise group flex w-full items-center gap-3 px-3 py-2.5 text-left"
    >
      <span className="flex size-9 shrink-0 items-center justify-center">
        {busy ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : logo}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{busy ? busyLabel : label}</span>
        <span
          className={
            primary
              ? "block text-xs text-[#f6eedd]/70"
              : "block text-xs text-[var(--paper-soft)]"
          }
        >
          {note}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="text-base opacity-40 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:opacity-80 group-disabled:opacity-0"
      >
        &rarr;
      </span>
    </button>
  );
}

export default function AuthPageClient() {
  const { signIn } = useAuthActions();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const router = useRouter();

  const [activeMethod, setActiveMethod] = useState<Method | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDiscordModalOpen, setIsDiscordModalOpen] = useState(false);

  useEffect(() => {
    if (isAuthenticated) {
      router.replace("/dashboard");
    }
  }, [isAuthenticated, router]);

  async function handleDiscordSignIn() {
    setActiveMethod("discord");
    setErrorMessage(null);
    try {
      await signIn("discord");
    } catch (error) {
      setErrorMessage(
        userErrorMessage(error, "Failed to sign in.")
      );
    } finally {
      setActiveMethod(null);
    }
  }

  async function handleAuraSignIn() {
    setActiveMethod("aura");
    setErrorMessage(null);
    try {
      await signIn("aura");
    } catch (error) {
      setErrorMessage(userErrorMessage(error, "Failed to sign in with Aura."));
    } finally {
      setActiveMethod(null);
    }
  }

  async function handleGuestSignIn() {
    setActiveMethod("guest");
    setErrorMessage(null);
    try {
      await signIn("anonymous");
    } catch (error) {
      setErrorMessage(
        userErrorMessage(error, "Failed to sign in as guest.")
      );
    } finally {
      setActiveMethod(null);
    }
  }

  if (isLoading || isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-muted-foreground">Loading...</p>
      </div>
    );
  }

  const locked = activeMethod !== null;

  return (
    <div className="relative min-h-screen overflow-hidden text-foreground">
      <main className="relative z-10 mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-4 py-10">
        <Link
          href="/"
          className="bj-drop mb-6 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          &larr; Back to home
        </Link>

        <section className="bj-paper bj-paper-margin bj-rise w-full rounded-(--bj-sheet) py-8 pr-7 pl-16">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/bookjourney-icon.svg" alt="" aria-hidden="true" width={40} height={40} className="size-10" />
            <div>
              <p className="text-[0.62rem] font-semibold tracking-[0.12em] text-[var(--paper-soft)] uppercase">
                BookJourney
              </p>
              <h1 className="font-display text-3xl leading-tight font-medium tracking-tight">Sign in</h1>
            </div>
          </div>
          <p className="mt-3 text-sm text-[var(--paper-soft)]">
            Start right away as a guest, or keep one profile across sessions with Discord or Aura.
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <MethodButton
              index={1}
              primary
              logo={
                <span className="flex size-9 items-center justify-center rounded-(--bj-chip) border border-[#f6eedd]/30">
                  <BookOpen className="size-5" aria-hidden="true" />
                </span>
              }
              label="Continue as guest"
              busyLabel="Making your guest name..."
              note="A random name and avatar, ready now."
              busy={activeMethod === "guest"}
              disabled={locked}
              onClick={() => void handleGuestSignIn()}
            />

            <div className="flex items-center gap-3 py-1 text-[var(--paper-soft)]">
              <span className="h-px flex-1 bg-[rgba(43,31,20,0.18)]" />
              <span className="font-display text-sm italic">or keep a profile</span>
              <span className="h-px flex-1 bg-[rgba(43,31,20,0.18)]" />
            </div>

            <MethodButton
              index={2}
              logo={
                <span className="flex size-9 items-center justify-center rounded-(--bj-chip) bg-[#5865F2]">
                  <DiscordIcon className="size-5 text-white" />
                </span>
              }
              label="Continue with Discord"
              busyLabel="Redirecting..."
              note="Only your Discord name and avatar."
              busy={activeMethod === "discord"}
              disabled={locked}
              onClick={() => setIsDiscordModalOpen(true)}
            />

            <MethodButton
              index={3}
              logo={<AuraLogo className="size-9 rounded-(--bj-chip)" />}
              label="Continue with Aura"
              busyLabel="Redirecting..."
              note="Only your Aura name and picture."
              busy={activeMethod === "aura"}
              disabled={locked}
              onClick={() => void handleAuraSignIn()}
            />
          </div>

          {errorMessage && (
            <p role="alert" className="bj-pop mt-4 text-sm text-[#8f2f24]">
              {errorMessage}
            </p>
          )}

          <p className="mt-6 text-xs text-[var(--paper-soft)]">
            <Link href="/privacy" className="underline underline-offset-4 hover:text-[var(--paper-ink)]">
              Read the privacy policy
            </Link>
          </p>
        </section>
      </main>

      <Dialog open={isDiscordModalOpen} onOpenChange={setIsDiscordModalOpen}>
        <DialogContent className="bj-paper bj-paper-margin max-w-md gap-0 rounded-(--bj-sheet) border-0 p-0 sm:max-w-md">
          <div className="flex flex-col gap-5 py-7 pr-7 pl-16">
            <DialogHeader className="text-left">
              <DialogTitle className="flex items-center gap-3 font-display text-2xl font-medium tracking-tight text-[var(--paper-ink)]">
                <span className="flex size-9 items-center justify-center rounded-(--bj-chip) bg-[#5865F2]">
                  <DiscordIcon className="size-5 text-white" />
                </span>
                Continue with Discord
              </DialogTitle>
              <DialogDescription className="text-sm text-[var(--paper-soft)]">
                Discord is optional. Use it if you want one profile you keep, instead of a guest name that changes.
              </DialogDescription>
            </DialogHeader>

            <ul className="space-y-2 text-sm text-[var(--paper-ink)]">
              <li>
                We ask Discord only for <strong>identify</strong>: your name and avatar. No email, servers or messages.
              </li>
              <li>Your Discord name and avatar become your BookJourney profile.</li>
              <li>Discord sends you back only to BookJourney&apos;s own sign-in page.</li>
            </ul>

            <DialogFooter className="gap-2">
              <button
                type="button"
                className="bj-paper-button px-4 py-2 text-sm"
                onClick={() => setIsDiscordModalOpen(false)}
                disabled={activeMethod === "discord"}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDiscordSignIn()}
                disabled={locked}
                className="flex items-center justify-center gap-2 rounded-(--bj-chip) bg-[#5865F2] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#4752c4] disabled:opacity-50"
              >
                {activeMethod === "discord" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <DiscordIcon className="size-4" />
                )}
                {activeMethod === "discord" ? "Redirecting..." : "Continue with Discord"}
              </button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
