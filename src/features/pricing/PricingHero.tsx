"use client";

import { Sparkles } from "lucide-react";
import Link from "next/link";

import { WritingTicker } from "@/components/landing/WritingAnimations";
import { Button } from "@/components/ui/button";
import { PLUS_MONTHLY_PRICE } from "@/lib/legal";

/** The top of the pricing page, in the same staggered style as the home page hero. */
export function PricingHero() {
  return (
    <section className="relative overflow-hidden rounded-2xl border border-border bg-card px-6 py-12 shadow-sm sm:px-10 sm:py-16">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_15%,rgba(139,92,246,0.16),transparent_55%),radial-gradient(circle_at_85%_85%,rgba(245,158,11,0.14),transparent_50%)]"
      />
      <div className="relative space-y-6">
        <div
          className="animate-in fade-in slide-in-from-bottom-3 inline-flex items-center gap-2 rounded-full border border-black/10 bg-black/5 px-3.5 py-1.5 animation-duration-[600ms] fill-mode-[both] dark:border-white/15 dark:bg-white/8"
          style={{ animationDelay: "0ms" }}
        >
          <Sparkles className="size-3.5 text-violet-600 dark:text-violet-400" aria-hidden="true" />
          <span className="text-xs font-medium uppercase tracking-widest text-slate-600 dark:text-white/60">
            Free to read | Plus from {PLUS_MONTHLY_PRICE} a month
          </span>
        </div>

        <h1
          className="animate-in fade-in slide-in-from-bottom-4 font-display text-4xl font-bold leading-[1.1] tracking-tight text-slate-900 animation-duration-[650ms] fill-mode-[both] sm:text-6xl dark:text-white"
          style={{ animationDelay: "80ms" }}
        >
          Read Together for Free,
          <br />
          <span className="bg-linear-to-r from-violet-700 via-violet-500 to-amber-500 bg-clip-text text-transparent dark:from-violet-300 dark:via-violet-200 dark:to-amber-200">
            Make It Yours with Plus.
          </span>
        </h1>

        <p
          className="animate-in fade-in slide-in-from-bottom-3 max-w-xl text-base leading-7 text-slate-600 animation-duration-[650ms] fill-mode-[both] sm:text-lg sm:leading-8 dark:text-white/75"
          style={{ animationDelay: "160ms" }}
        >
          Every BookJourney feature for reading sessions is free. Book Journey Plus is a
          subscription that follows along as you read aloud, adds more rooms to customize your library,
          more streak shields and a ✦ mark next to your name.
        </p>

        <div
          className="animate-in fade-in slide-in-from-bottom-3 max-w-xl rounded-xl border border-border bg-muted/60 p-3.5 fill-mode-[both]"
          style={{ animationDelay: "210ms", animationDuration: "700ms" }}
        >
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-white/55">
            With Plus
          </p>
          <WritingTicker
            phrases={[
              "Read out loud and watch the words you read turn green",
              "Customize your library with 4 more rooms",
              "Hold up to 4 streak shields instead of 2",
              "Miss a session and a shield keeps your streak",
              "A ✦ mark next to your name in the queue",
              "The same ✦ mark in the Discord queue message",
            ]}
            className="text-slate-700 dark:text-white/80"
          />
        </div>

        <div
          className="animate-in fade-in slide-in-from-bottom-3 flex flex-col gap-3 animation-duration-[600ms] fill-mode-[both] sm:flex-row sm:items-center"
          style={{ animationDelay: "260ms" }}
        >
          <Button asChild size="lg">
            <Link href="/plus">Get Plus</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <a href="#plans">Compare plans</a>
          </Button>
        </div>
      </div>
    </section>
  );
}
