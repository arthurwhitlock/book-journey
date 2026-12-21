"use client";

import { AudioLines, Snail, Square, Volume2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { Playing, WordSoundsState } from "./useWordSounds";

type WordSoundsProps = {
  sounds: WordSoundsState;
  /** The first meaning, read aloud by "Read the meaning". */
  meaning?: string;
};

/**
 * The sound row of the word card: recorded pronunciations where a dictionary has
 * them, and the browser's own voices for any language, at normal speed or slowly.
 */
export function WordSounds({ sounds: state, meaning }: WordSoundsProps) {
  const { ipa, sounds, voices, voice, playing, problem } = state;
  if (!state.canSay && !ipa) {
    return (
      <p className="border-b border-border px-4 py-2.5 text-xs text-muted-foreground">
        This browser can&apos;t play sounds for words. Google Chrome, Edge or Safari can.
      </p>
    );
  }

  const icon = (id: Playing, Idle: typeof Volume2) =>
    playing === id ? <Square aria-hidden="true" className="fill-current" /> : <Idle aria-hidden="true" />;

  return (
    <div className="space-y-2 border-b border-border px-4 py-2.5" role="group" aria-label="Sounds">
      {ipa ? <p className="font-serif text-sm text-muted-foreground">{ipa}</p> : null}
      <div className="flex flex-wrap items-center gap-1.5">
        {sounds.map((sound) => (
          <Button
            key={sound.url}
            type="button"
            size="xs"
            variant="outline"
            aria-pressed={playing === `rec:${sound.label}`}
            title={sound.label === "Recording" ? "Play the recording" : `Play the ${sound.label} recording`}
            onClick={() => state.playSound(sound)}
          >
            {icon(`rec:${sound.label}`, Volume2)}
            {sound.label}
          </Button>
        ))}
        {state.canSay ? (
          <>
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-pressed={playing === "say"}
              title="Say the word"
              onClick={state.sayIt}
            >
              {icon("say", Volume2)}
              Say it
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-pressed={playing === "slow"}
              title="Say the word slowly"
              onClick={state.saySlowly}
            >
              {icon("slow", Snail)}
              Slowly
            </Button>
          </>
        ) : null}
        {state.canRead && meaning ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            aria-pressed={playing === "meaning"}
            title="Read the first meaning aloud"
            onClick={() => state.readMeaning(meaning)}
          >
            {icon("meaning", AudioLines)}
            Read the meaning
          </Button>
        ) : null}
      </div>
      {voices.length > 1 ? (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Voice
          <NativeSelect
            size="sm"
            className="h-7 max-w-[14rem] py-0 text-xs"
            value={voice?.name ?? ""}
            onChange={(event) => state.pickVoice(event.target.value)}
          >
            {voices.map((item) => (
              <NativeSelectOption key={item.voiceURI || item.name} value={item.name}>
                {item.name.replace(/^(Microsoft|Google)\s+/, "")}
                {/[-_]/.test(item.lang) ? ` (${item.lang.split(/[-_]/)[1]})` : ""}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      ) : null}
      {problem ? (
        <p role="alert" className="text-xs text-destructive">
          {problem}
        </p>
      ) : state.lacksVoice ? (
        <p className="text-xs text-muted-foreground">
          {sounds.length > 0
            ? "This browser has no voice for this language, so you hear the recording."
            : "This browser has no voice for this language, so the word may sound off or stay silent."}
        </p>
      ) : null}
    </div>
  );
}
