import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const BACKDROP =
  "pointer-events-none fixed inset-0 -z-20 bg-[radial-gradient(70%_48%_at_50%_0%,rgba(88,101,242,0.3),transparent_72%),linear-gradient(145deg,rgba(165,180,252,0.22),rgba(147,197,253,0.14)_45%,rgba(244,114,182,0.1))] dark:bg-[radial-gradient(70%_50%_at_50%_0%,rgba(88,101,242,0.45),transparent_72%),linear-gradient(145deg,rgba(15,23,42,0.78),rgba(49,46,129,0.45)_45%,rgba(76,29,149,0.32))]";

type StateAction = { label: string; href?: string; onClick?: () => void; primary?: boolean };

/**
 * A full page that says why a session can't be shown (not found, ended, an error)
 * and offers a way on. Works in server and client components.
 */
export function SessionStatePage({
  icon,
  tone = "neutral",
  eyebrow,
  title,
  description,
  actions,
  children,
}: {
  icon: ReactNode;
  tone?: "neutral" | "warning" | "danger";
  eyebrow?: string;
  title: string;
  description: ReactNode;
  actions: StateAction[];
  children?: ReactNode;
}) {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-4 py-10">
      <div className={BACKDROP} aria-hidden="true" />
      <section
        aria-labelledby="session-state-title"
        className="w-full max-w-md rounded-3xl border border-black/8 bg-white/70 p-7 text-center shadow-sm backdrop-blur-xl animate-in fade-in zoom-in-95 duration-300 motion-reduce:animate-none dark:border-white/12 dark:bg-[#0d1222]/70 sm:p-9"
      >
        <div
          className={cn(
            "mx-auto mb-5 grid size-16 place-items-center rounded-2xl [&_svg]:size-8",
            tone === "danger"
              ? "bg-red-500/12 text-red-600 dark:text-red-400"
              : tone === "warning"
                ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                : "bg-primary/12 text-primary",
          )}
          aria-hidden="true"
        >
          {icon}
        </div>
        {eyebrow ? (
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{eyebrow}</p>
        ) : null}
        <h1 id="session-state-title" className="font-display text-2xl font-semibold tracking-tight text-foreground">
          {title}
        </h1>
        <div className="mt-2 text-sm text-muted-foreground">{description}</div>
        {children}
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          {actions.map((action) =>
            action.href ? (
              <Button key={action.label} asChild variant={action.primary ? "default" : "outline"}>
                <Link href={action.href}>{action.label}</Link>
              </Button>
            ) : (
              <Button
                key={action.label}
                type="button"
                variant={action.primary ? "default" : "outline"}
                onClick={action.onClick}
              >
                {action.label}
              </Button>
            ),
          )}
        </div>
      </section>
    </main>
  );
}

/** The session room's shape while it loads: the book on the left, the queue on the right. */
export function SessionRoomSkeleton({ label = "Loading the session room" }: { label?: string }) {
  return (
    <main className="relative min-h-dvh overflow-hidden" aria-busy="true">
      <div className={BACKDROP} aria-hidden="true" />
      <p className="sr-only" role="status">
        {label}…
      </p>
      <div className="mx-auto flex h-dvh w-full max-w-[1600px] flex-col gap-3 px-3 py-3 sm:px-5 sm:py-4">
        <div className="flex items-center gap-3 rounded-2xl border border-black/8 bg-white/55 px-4 py-3 backdrop-blur-md dark:border-white/12 dark:bg-white/6">
          <Skeleton className="size-9 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-48" />
            <Skeleton className="h-3 w-32" />
          </div>
          <Skeleton className="h-9 w-24 rounded-full" />
        </div>
        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]">
          <div className="flex min-h-[50vh] flex-col gap-3 rounded-2xl border border-black/8 bg-white/55 p-4 backdrop-blur-md dark:border-white/12 dark:bg-white/6">
            <Skeleton className="h-12 w-full rounded-xl" />
            <div className="flex-1 space-y-3 px-2 py-4 sm:px-10">
              {["w-full", "w-11/12", "w-full", "w-10/12", "w-full", "w-9/12", "w-full", "w-11/12"].map(
                (width, index) => (
                  <Skeleton key={index} className={cn("h-4", width)} />
                ),
              )}
            </div>
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
          <div className="hidden flex-col gap-3 rounded-2xl border border-black/8 bg-white/55 p-4 backdrop-blur-md dark:border-white/12 dark:bg-white/6 lg:flex">
            <Skeleton className="h-9 w-full rounded-xl" />
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="flex items-center gap-3">
                <Skeleton className="size-8 rounded-full" />
                <Skeleton className="h-4 flex-1" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
