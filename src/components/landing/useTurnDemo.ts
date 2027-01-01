"use client";

import { useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";

// The opening of Alice's Adventures in Wonderland, free to use.
export const PARTS = [
  "Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do:",
  "once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it,",
  "“and what is the use of a book,” thought Alice “without pictures or conversations?”",
].map((part) => part.split(" "));

/** The visitor and the two friends in the example. */
export const READERS = [
  { name: "You", hand: 1, ink: 3 },
  { name: "Mira", hand: 2, ink: 2 },
  { name: "Theo", hand: 3, ink: 4 },
] as const;

const BEFORE_MS = 500;
const READING_MS = 3600;
const AFTER_MS = 600;

/**
 * One round of turns to try: the visitor reads and presses Done, the two friends
 * read by themselves, and the turn comes back.
 */
export function useTurnDemo() {
  const calm = useReducedMotion();
  const [turn, setTurn] = useState(0);
  const [said, setSaid] = useState(0);
  const reader = turn % READERS.length;
  const finished = turn >= READERS.length;

  useEffect(() => {
    if (reader === 0) return;
    const words = PARTS[reader]!.length;
    const timers = [
      window.setTimeout(() => {
        setSaid(0);
        setTurn((current) => current + 1);
      }, calm ? 2600 : BEFORE_MS + READING_MS + AFTER_MS),
    ];
    if (!calm) {
      for (let word = 1; word <= words; word += 1) {
        timers.push(window.setTimeout(() => setSaid(word), BEFORE_MS + (word * READING_MS) / words));
      }
    }
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [calm, reader]);

  const says =
    reader !== 0
      ? `${READERS[reader]!.name} is reading. You listen.`
      : finished
        ? "Back to you. That’s all there is to it."
        : "Try it. Read the lit part out loud.";
  const next = ["Then the turn goes to Mira.", "Theo is next.", "You’re next."][reader]!;

  return {
    reader,
    said,
    finished: finished && reader === 0,
    says,
    next,
    done: () => {
      if (reader === 0) setTurn((current) => current + 1);
    },
  };
}
