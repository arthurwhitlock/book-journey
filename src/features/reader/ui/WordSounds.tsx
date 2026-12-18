"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, Snail, Square, Volume2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { lookUpPronunciation, type WordPronunciation, type WordSound } from "../lib/dictionary";

type WordSoundsProps = {
  word: string;
  /** Book or dictionary language, such as "en" or "tr". */
  language: string | null;
  /** The first meaning, read aloud by "Read the meaning". */
  meaning?: string;
};

const VOICE_KEY = "bj-word-voice:";
const SLOW_RATE = 0.6;

function baseLanguage(language: string | null) {
  return (language ?? "").toLowerCase().split(/[-_]/)[0] || "en";
}

function canSpeak() {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

function readVoice(lang: string) {
  try {
    return localStorage.getItem(VOICE_KEY + lang);
  } catch {
    return null;
  }
}

function keepVoice(lang: string, name: string) {
  try {
    localStorage.setItem(VOICE_KEY + lang, name);
  } catch {
    // Private windows can refuse storage; the choice then lasts for this visit.
  }
}

/** The browser's voices for one language, kept up to date as they load. */
function useVoices(lang: string) {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  // Chrome fills the list a moment after the page loads.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!canSpeak()) return;
    const synth = window.speechSynthesis;
    const load = () => {
      const all = synth.getVoices();
      const matching = all.filter((voice) => baseLanguage(voice.lang) === lang);
      // Local voices first: they start at once and work offline.
      matching.sort((a, b) => Number(b.localService) - Number(a.localService) || a.name.localeCompare(b.name));
      setVoices(matching);
      if (all.length > 0) setLoaded(true);
    };
    load();
    synth.addEventListener("voiceschanged", load);
    return () => synth.removeEventListener("voiceschanged", load);
  }, [lang]);
  return { voices, loaded };
}

type Playing = `rec:${string}` | "say" | "slow" | "meaning" | null;

/**
 * The sound row of the word card: recorded pronunciations where the
 * dictionary has them (English, by accent), and the browser's own voices
 * for any language, at normal speed or slowly.
 */
export function WordSounds({ word, language, meaning }: WordSoundsProps) {
  const lang = baseLanguage(language);
  const { voices, loaded: voicesLoaded } = useVoices(lang);
  const [pronunciation, setPronunciation] = useState<WordPronunciation | null>(null);
  const [voiceName, setVoiceName] = useState<string | null>(null);
  const [playing, setPlaying] = useState<Playing>(null);
  const [speechReady] = useState(canSpeak);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Each sound gets a number; an old sound's end or error can't clear a newer one.
  const turnRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    setPronunciation(null);
    void lookUpPronunciation(word, lang).then((result) => {
      if (!cancelled) setPronunciation(result);
    });
    return () => {
      cancelled = true;
    };
  }, [word, lang]);

  useEffect(() => {
    setVoiceName(readVoice(lang));
  }, [lang]);

  const stop = useCallback(() => {
    turnRef.current += 1;
    if (canSpeak()) window.speechSynthesis.cancel();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlaying(null);
  }, []);

  // Stop talking when the card closes or moves to another word.
  useEffect(() => stop, [word, stop]);

  const voice = voices.find((item) => item.name === voiceName) ?? voices[0] ?? null;

  const speak = (text: string, rate: number, id: Exclude<Playing, null>) => {
    if (playing === id) {
      stop();
      return;
    }
    stop();
    if (!canSpeak() || !text) return;
    const turn = turnRef.current;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = voice?.lang ?? lang;
    if (voice) utterance.voice = voice;
    utterance.rate = rate;
    const done = () => {
      if (turnRef.current === turn) setPlaying(null);
    };
    utterance.onend = done;
    utterance.onerror = done;
    setPlaying(id);
    window.speechSynthesis.speak(utterance);
  };

  const playRecording = (sound: WordSound) => {
    const id = `rec:${sound.label}` as const;
    if (playing === id) {
      stop();
      return;
    }
    stop();
    const turn = turnRef.current;
    const audio = new Audio(sound.url);
    audioRef.current = audio;
    const done = () => {
      if (turnRef.current === turn) setPlaying(null);
    };
    audio.onended = done;
    audio.onerror = done;
    setPlaying(id);
    void audio.play().catch(done);
  };

  const pickVoice = (name: string) => {
    setVoiceName(name);
    keepVoice(lang, name);
  };

  const sounds = pronunciation?.sounds ?? [];
  const ipa = pronunciation?.ipa ?? null;
  if (!speechReady && sounds.length === 0 && !ipa) return null;

  const icon = (id: Playing, Idle: typeof Volume2) =>
    playing === id ? <Square aria-hidden="true" className="fill-current" /> : <Idle aria-hidden="true" />;

  return (
    <div className="space-y-2 border-b border-border px-4 py-2.5" aria-label="Sounds">
      {ipa ? <p className="font-serif text-sm text-muted-foreground">{ipa}</p> : null}
      <div className="flex flex-wrap items-center gap-1.5">
        {sounds.map((sound) => (
          <Button
            key={sound.url}
            type="button"
            size="xs"
            variant="outline"
            aria-pressed={playing === `rec:${sound.label}`}
            title={`Play the ${sound.label} recording`}
            onClick={() => playRecording(sound)}
          >
            {icon(`rec:${sound.label}`, Volume2)}
            {sound.label}
          </Button>
        ))}
        {speechReady ? (
          <>
            <Button
              type="button"
              size="xs"
              variant="outline"
              aria-pressed={playing === "say"}
              title="Say the word with the voice below"
              onClick={() => speak(word, 1, "say")}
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
              onClick={() => speak(word, SLOW_RATE, "slow")}
            >
              {icon("slow", Snail)}
              Slowly
            </Button>
            {meaning ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-pressed={playing === "meaning"}
                title="Read the first meaning aloud"
                onClick={() => speak(`${word}. ${meaning}`, 0.95, "meaning")}
              >
                {icon("meaning", AudioLines)}
                Read the meaning
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
      {speechReady && voices.length > 1 ? (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Voice
          <NativeSelect
            size="sm"
            className="h-7 max-w-[14rem] py-0 text-xs"
            value={voice?.name ?? ""}
            onChange={(event) => pickVoice(event.target.value)}
          >
            {voices.map((item) => (
              <NativeSelectOption key={item.name} value={item.name}>
                {item.name.replace(/^(Microsoft|Google)\s+/, "")}
                {item.lang.includes("-") ? ` (${item.lang.split("-")[1]})` : ""}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      ) : null}
      {speechReady && voicesLoaded && voices.length === 0 && sounds.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          This browser has no voice for this language, so the word may sound off.
        </p>
      ) : null}
    </div>
  );
}
