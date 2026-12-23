"use client";

import { useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/utils";

type WritingTickerProps = {
  phrases: string[];
  className?: string;
  typingSpeedMs?: number;
  deletingSpeedMs?: number;
  pauseMs?: number;
};

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined") {
      return false;
    }
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return reduced;
}

export function WritingTicker({
  phrases,
  className,
  typingSpeedMs = 46,
  deletingSpeedMs = 28,
  pauseMs = 1200,
}: WritingTickerProps) {
  const safePhrases = useMemo(
    () => phrases.filter((phrase) => phrase.trim().length > 0),
    [phrases]
  );
  const reducedMotion = useReducedMotion();

  const [phraseIndex, setPhraseIndex] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [isDeleting, setIsDeleting] = useState(false);

  const phrase = safePhrases[phraseIndex] ?? "";
  const text = reducedMotion
    ? safePhrases[0] ?? ""
    : phrase.slice(0, Math.max(0, charCount));

  useEffect(() => {
    if (reducedMotion || safePhrases.length <= 1) {
      return;
    }

    const hasTypedFullPhrase = charCount === phrase.length;
    const hasDeletedPhrase = charCount === 0;

    const timeout = window.setTimeout(
      () => {
        if (!isDeleting && !hasTypedFullPhrase) {
          setCharCount((current) => current + 1);
          return;
        }

        if (!isDeleting && hasTypedFullPhrase) {
          setIsDeleting(true);
          return;
        }

        if (isDeleting && !hasDeletedPhrase) {
          setCharCount((current) => current - 1);
          return;
        }

        setIsDeleting(false);
        setPhraseIndex((current) => (current + 1) % safePhrases.length);
      },
      !isDeleting && hasTypedFullPhrase
        ? pauseMs
        : isDeleting
          ? deletingSpeedMs
          : typingSpeedMs
    );

    return () => window.clearTimeout(timeout);
  }, [
    charCount,
    deletingSpeedMs,
    isDeleting,
    pauseMs,
    phrase.length,
    reducedMotion,
    safePhrases.length,
    typingSpeedMs,
  ]);

  return (
    <p className={cn("font-mono text-sm leading-6", className)}>
      {text}
      {!reducedMotion ? <span className="writing-caret" aria-hidden="true" /> : null}
    </p>
  );
}
