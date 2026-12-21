"use client";

import { AudioLines, Snail, Square, Volume2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Playing, WordSoundsState } from "./useWordSounds";

const ACCENT_NAMES = { US: "American accent", UK: "British accent" };

/** US or UK, for every word. Choosing one says the word in it. */
export function AccentPicker({ sounds, className }: { sounds: WordSoundsState; className?: string }) {
  if (sounds.accents.length < 2) return null;
  return (
    <div role="group" aria-label="Accent" className={cn("flex rounded-md border border-border p-0.5", className)}>
      {sounds.accents.map((accent) => (
        <button
          key={accent}
          type="button"
          aria-pressed={sounds.accent === accent}
          title={ACCENT_NAMES[accent]}
          onClick={() => sounds.pickAccent(accent)}
          className={cn(
            "min-h-6 flex-1 rounded-sm px-2 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            sounds.accent === accent
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
          )}
        >
          {accent}
        </button>
      ))}
    </div>
  );
}

type WordSoundsProps = {
  sounds: WordSoundsState;
  /** The first meaning, read aloud by "Read the meaning". */
  meaning?: string;
};

/** The sound row of the word card: the same buttons as the word menu, and reading the meaning. */
export function WordSounds({ sounds, meaning }: WordSoundsProps) {
  const { ipa, playing, problem, note } = sounds;
  if (!sounds.canSay && !ipa) {
    return (
      <p className="border-b border-border px-4 py-2.5 text-xs text-muted-foreground">
        This browser can&apos;t play sounds for words. Google Chrome or Edge can.
      </p>
    );
  }

  const icon = (id: Playing, Idle: typeof Volume2) =>
    playing === id ? <Square aria-hidden="true" className="fill-current" /> : <Idle aria-hidden="true" />;

  return (
    <div className="space-y-2 border-b border-border px-4 py-2.5" role="group" aria-label="Sounds">
      {ipa ? <p className="font-serif text-sm text-muted-foreground">{ipa}</p> : null}
      <div className="flex flex-wrap items-center gap-1.5">
        {sounds.canSay ? (
          <>
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-pressed={playing === "say"}
              title="Say the word"
              onClick={sounds.sayIt}
            >
              {icon("say", Volume2)}
              Hear it
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-pressed={playing === "slow"}
              title="Say the word slowly"
              onClick={sounds.saySlowly}
            >
              {icon("slow", Snail)}
              Slowly
            </Button>
            <AccentPicker sounds={sounds} />
          </>
        ) : null}
        {sounds.canRead && meaning ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            aria-pressed={playing === "meaning"}
            title="Read the first meaning aloud"
            onClick={() => sounds.readMeaning(meaning)}
          >
            {icon("meaning", AudioLines)}
            Read the meaning
          </Button>
        ) : null}
      </div>
      {problem ? (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      ) : note ? (
        <p role="status" className="text-xs text-muted-foreground">
          {note}
        </p>
      ) : null}
    </div>
  );
}
