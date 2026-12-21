"use client";

import { useEffect, useRef, useState } from "react";

import { lookUpPronunciation, type WordPronunciation } from "../lib/dictionary";
import { baseLanguage } from "../lib/language";
import { ACCENTS, type Accent, canSpeak, readAloud, sayWord, voicesFor, watchVoices } from "../lib/wordAudio";

const ACCENT_KEY = "bj-word-accent";
const SLOW_RATE = 0.6;
const NO_ACCENTS: readonly Accent[] = [];
const NO_SOUND =
  "No sound for this one: this browser has no voices, and no recording could be played. Google Chrome or Edge can usually say it.";

function readAccent(): Accent {
  try {
    const kept = localStorage.getItem(ACCENT_KEY);
    return ACCENTS.find((accent) => accent === kept) ?? "US";
  } catch {
    return "US";
  }
}

function keepAccent(accent: Accent) {
  try {
    localStorage.setItem(ACCENT_KEY, accent);
  } catch {
    // Private windows can refuse storage; the choice then lasts while the word is open.
  }
}

export type Playing = "say" | "slow" | "meaning" | null;

export type WordSoundsState = ReturnType<typeof useWordSounds>;

/**
 * Hearing one word. The accent is the only choice: which voice or recording says the word
 * is worked out here, so the word menu and the word card always sound the same.
 */
export function useWordSounds(word: string, language: string | null) {
  const lang = baseLanguage(language) ?? "en";
  const [allVoices, setAllVoices] = useState<SpeechSynthesisVoice[] | null>(null);
  const [pronunciation, setPronunciation] = useState<WordPronunciation | null>(null);
  const [accent, setAccent] = useState<Accent>(readAccent);
  const [playing, setPlaying] = useState<Playing>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const runRef = useRef<AbortController | null>(null);

  useEffect(() => watchVoices(setAllVoices), []);

  useEffect(() => {
    let cancelled = false;
    void lookUpPronunciation(word, lang).then((result) => {
      if (!cancelled) setPronunciation(result);
    });
    return () => {
      cancelled = true;
    };
  }, [word, lang]);

  // Stop talking when the menu or card closes.
  useEffect(() => () => runRef.current?.abort(), []);

  const voices = allVoices ?? [];
  const sounds = pronunciation?.sounds ?? [];

  /** Stops what plays now. True when that was the same button, which then only stops. */
  const stop = (id?: Playing) => {
    const same = runRef.current !== null && playing === id;
    runRef.current?.abort();
    runRef.current = null;
    setPlaying(null);
    setProblem(null);
    setNote(null);
    return same;
  };

  const start = async (id: Exclude<Playing, null>, play: (signal: AbortSignal) => Promise<{ failed: boolean; note?: string }>) => {
    const controller = new AbortController();
    runRef.current = controller;
    setPlaying(id);
    const result = await play(controller.signal);
    // A newer sound took over; it keeps the state.
    if (runRef.current !== controller) return;
    runRef.current = null;
    setPlaying(null);
    if (result.failed) setProblem(NO_SOUND);
    else setNote(result.note ?? null);
  };

  const say = (id: "say" | "slow", chosen: Accent) =>
    void start(id, async (signal) => {
      const own = voicesFor(voices, lang);
      // With no voices the recordings are all there is, so wait for them if they aren't here yet.
      const recordings = pronunciation || own.length > 0 ? sounds : (await lookUpPronunciation(word, lang)).sounds;
      const heard = await sayWord(word, {
        lang,
        rate: id === "slow" ? SLOW_RATE : 1,
        accent: lang === "en" ? chosen : null,
        voices: own,
        sounds: recordings,
        signal,
      });
      return {
        failed: heard.outcome === "failed",
        note: heard.rightAccent ? undefined : `This browser has no ${chosen} voice or recording, so you heard another accent.`,
      };
    });

  // The dictionary explains every word in English, so an English voice reads the meaning.
  const englishVoices = voicesFor(voices, "en");

  return {
    ipa: pronunciation?.ipa ?? null,
    /** False when there is neither a voice engine nor a recording. */
    canSay: canSpeak() || sounds.length > 0,
    canRead: englishVoices.length > 0,
    accents: lang === "en" ? ACCENTS : NO_ACCENTS,
    accent,
    playing,
    problem,
    note,
    sayIt: () => {
      if (!stop("say")) say("say", accent);
    },
    saySlowly: () => {
      if (!stop("slow")) say("slow", accent);
    },
    /** Picks an accent for every word from now on, and says this one in it. */
    pickAccent: (chosen: Accent) => {
      stop();
      setAccent(chosen);
      keepAccent(chosen);
      say("say", chosen);
    },
    readMeaning: (meaning: string) => {
      if (stop("meaning")) return;
      void start("meaning", async (signal) => ({
        failed:
          (await readAloud(lang === "en" ? `${word}. ${meaning}` : meaning, accent, {
            lang: "en",
            rate: 0.95,
            voices: englishVoices,
            signal,
          })) === "failed",
      }));
    },
  };
}
