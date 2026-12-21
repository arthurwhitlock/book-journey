"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { lookUpPronunciation, type WordPronunciation, type WordSound } from "../lib/dictionary";
import { baseLanguage } from "../lib/language";
import { canSpeak, playRecording, sayWord, type SoundOutcome, speak, voicesFor, watchVoices } from "../lib/wordAudio";

const VOICE_KEY = "bj-word-voice:";
const SLOW_RATE = 0.6;
const NO_VOICES: SpeechSynthesisVoice[] = [];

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

export type Playing = `rec:${string}` | "say" | "slow" | "meaning" | null;

export type WordSoundsState = ReturnType<typeof useWordSounds>;

/** Every way to hear one word, and what is playing now. Shared by the word menu and the word card. */
export function useWordSounds(word: string, language: string | null) {
  const lang = baseLanguage(language) ?? "en";
  const [allVoices, setAllVoices] = useState<SpeechSynthesisVoice[] | null>(null);
  const [pronunciation, setPronunciation] = useState<WordPronunciation | null>(null);
  const [picked, setPicked] = useState<{ lang: string; name: string } | null>(null);
  const [playing, setPlaying] = useState<Playing>(null);
  const [problem, setProblem] = useState<string | null>(null);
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

  const voices = allVoices ? voicesFor(allVoices, lang) : NO_VOICES;
  const voiceName = picked?.lang === lang ? picked.name : readVoice(lang);
  const voice = voices.find((item) => item.name === voiceName) ?? voices[0] ?? null;
  const sounds = pronunciation?.sounds ?? [];

  const run = useCallback(
    async (id: Exclude<Playing, null>, play: (signal: AbortSignal) => Promise<SoundOutcome>, failure: string) => {
      const last = runRef.current;
      runRef.current = null;
      last?.abort();
      setProblem(null);
      // A second press on the same button stops it.
      if (last && playing === id) {
        setPlaying(null);
        return;
      }
      const controller = new AbortController();
      runRef.current = controller;
      setPlaying(id);
      const outcome = await play(controller.signal);
      // A newer sound took over; it keeps the state.
      if (runRef.current !== controller) return;
      runRef.current = null;
      setPlaying(null);
      if (outcome === "failed") setProblem(failure);
    },
    [playing],
  );

  const noVoice = "This browser has no voice for this. Google Chrome, Edge or Safari can usually say it.";
  const say = (id: "say" | "slow", rate: number) =>
    void run(id, (signal) => sayWord(word, { sounds, lang, rate, voice, voices, signal }), noVoice);

  return {
    ipa: pronunciation?.ipa ?? null,
    sounds,
    voices,
    voice,
    /** False when there is neither a voice engine nor a recording. */
    canSay: canSpeak() || sounds.length > 0,
    /** Reading a sentence needs a voice; a recording only has the word. */
    canRead: canSpeak() && (allVoices === null || allVoices.length > 0),
    /** The browser has finished loading its voices and has none for this language. */
    lacksVoice: allVoices !== null && voices.length === 0,
    playing,
    problem,
    sayIt: () => say("say", 1),
    saySlowly: () => say("slow", SLOW_RATE),
    readMeaning: (meaning: string) =>
      void run("meaning", (signal) => speak(`${word}. ${meaning}`, { lang, rate: 0.95, voice, voices, signal }), noVoice),
    playSound: (sound: WordSound) =>
      void run(
        `rec:${sound.label}`,
        (signal) => playRecording(sound.url, 1, signal),
        "That recording didn't play. Try Say it instead.",
      ),
    pickVoice: (name: string) => {
      setPicked({ lang, name });
      keepVoice(lang, name);
    },
  };
}
