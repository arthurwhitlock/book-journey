"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

const READERS = [
  { name: "You", color: "#8f2f24" },
  { name: "Mira", color: "#3f6b52" },
  { name: "Theo", color: "#3d5a80" },
] as const;

/** The opening of Alice's Adventures in Wonderland, one part for each reader. */
const PARTS = [
  "Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do:",
  "once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it,",
  "“and what is the use of a book,” thought Alice “without pictures or conversations?”",
] as const;

/** How long the other readers take over their part. */
const OTHERS_READ_MS = 2600;

/** A session in miniature: read your part, pass the turn, and watch it come back round. */
export function TurnDemo() {
  const [turn, setTurn] = useState(0);
  const reading = turn % READERS.length;
  const yours = reading === 0;
  const next = READERS[(reading + 1) % READERS.length]!;

  useEffect(() => {
    if (yours) return;
    const timer = window.setTimeout(() => setTurn((prev) => prev + 1), OTHERS_READ_MS);
    return () => window.clearTimeout(timer);
  }, [yours, turn]);

  return (
    <section aria-labelledby="turn-demo-title" className="flex h-full flex-col">
      <h2 id="turn-demo-title" className="font-display text-xl font-medium tracking-tight">
        Try a turn
      </h2>
      <p className="mt-1 text-sm text-[var(--paper-soft)]">
        {turn === 0 ? "Read the lit part out loud, then pass it on." : "This is all a session is: read, pass, listen."}
      </p>

      <p className="mt-5 font-display text-lg leading-8 sm:text-xl sm:leading-9">
        {PARTS.map((part, index) => (
          <span
            key={part}
            className={cn(
              "box-decoration-clone rounded-[0.3em] px-1 py-0.5 transition-[background-color,opacity] duration-300",
              index === reading ? "bg-[#f3c552]/60" : "opacity-55",
            )}
          >
            {part}{" "}
          </span>
        ))}
      </p>

      <ol aria-label="The queue" className="mt-6 grid grid-cols-3 gap-2">
        {READERS.map((reader, index) => (
          <li
            key={reader.name}
            className={cn(
              "flex min-w-0 flex-col items-center gap-1.5 rounded-(--bj-chip) border px-2 py-2.5 transition-colors duration-300",
              index === reading ? "border-[rgba(43,31,20,0.5)] bg-[rgba(255,252,244,0.85)]" : "border-[rgba(43,31,20,0.14)]",
            )}
          >
            <span
              aria-hidden="true"
              className="flex size-8 items-center justify-center rounded-full text-sm font-semibold text-white"
              style={{ background: reader.color }}
            >
              {reader.name[0]}
            </span>
            <span className="text-sm font-medium">{reader.name}</span>
            <span className="text-xs text-[var(--paper-soft)]">
              {index === reading ? "Reading" : reader === next ? "Next" : "Waiting"}
            </span>
          </li>
        ))}
      </ol>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          data-primary="true"
          className="bj-paper-button inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium"
          aria-disabled={!yours}
          onClick={() => (yours ? setTurn((prev) => prev + 1) : undefined)}
        >
          <Check className="size-4" aria-hidden="true" />
          Done reading
        </button>
        <p aria-live="polite" className="text-sm text-[var(--paper-soft)]">
          {yours ? (turn === 0 ? "It's your turn." : "Your turn again.") : `${READERS[reading]!.name} is reading.`}
        </p>
      </div>
    </section>
  );
}
