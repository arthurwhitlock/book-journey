"use client";

import { useConvexAuth } from "convex/react";
import Link from "next/link";

import { TurnDemo } from "./TurnDemo";

/** The first thing a visitor sees: an open book. What it is on the left page, a turn to try on the right. */
export function LandingHero() {
  const { isAuthenticated } = useConvexAuth();

  return (
    <section className="bj-paper bj-paper-bar bj-open-book bj-rise mt-4 grid sm:mt-6 lg:grid-cols-2">
      <div className="flex flex-col justify-center px-6 py-10 sm:px-12 sm:py-14 lg:py-16">
        <h1 className="font-display text-5xl leading-[1.02] font-medium tracking-tight text-balance sm:text-6xl xl:text-7xl">
          Read one book, out loud, together
        </h1>
        <p className="mt-5 max-w-md text-base leading-7 text-[var(--paper-soft)] sm:text-lg sm:leading-8">
          Open a room, send one link and take turns. Everyone sees the same page, and everyone knows who reads next.
        </p>
        <div className="mt-8 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap">
          <Link
            href={isAuthenticated ? "/dashboard" : "/auth"}
            data-primary="true"
            className="bj-paper-button px-5 py-2.5 text-center text-base font-medium"
          >
            {isAuthenticated ? "Go to your shelves" : "Start reading together"}
          </Link>
          <Link href="/read" className="bj-paper-button px-5 py-2.5 text-center text-base font-medium">
            Read by yourself
          </Link>
        </div>
        <p className="mt-4 text-sm text-[var(--paper-soft)]">Free. You can start as a guest, without an account.</p>
      </div>
      <div className="bj-open-book-right px-6 py-8 sm:px-12 sm:py-12">
        <TurnDemo />
      </div>
    </section>
  );
}
