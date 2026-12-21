import type { WordSound } from "./dictionary";
import { baseLanguage } from "./language";

/**
 * Says a word out loud in whatever way this browser can: with its own voices, or with a
 * recording. Browsers fail at this without a word. Chromium, Brave and Opera on Linux
 * often have no voices at all, Safari and Firefox can drop a sentence that starts right
 * after another was cancelled, and Safari before 16 has no "voices changed" event. So
 * every sound is watched, and one that doesn't start counts as failed.
 */

/** "stopped" is the reader's own doing; "failed" means nothing was heard. */
export type SoundOutcome = "ended" | "stopped" | "failed";

/** How long a sound may take to start before it counts as failed. */
const LOCAL_VOICE_MS = 2500;
const ONLINE_VOICE_MS = 5000;
const RECORDING_MS = 8000;
/** A pause between cancelling one sentence and starting the next, so the next isn't dropped. */
const AFTER_CANCEL_MS = 80;
const VOICE_POLL_MS = 250;
const VOICE_POLLS = 12;

// Kept here while it speaks: Chrome can forget an utterance nothing points to, and then never says it ended.
let speaking: SpeechSynthesisUtterance | null = null;
let cancelledAt = 0;
/** True once this browser's voices stayed silent, so recordings go first from then on. */
let voicesSilent = false;

export function canSpeak() {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

/**
 * Calls back with every voice the browser has, now and when they load. An empty list
 * after a few seconds means there are none.
 */
export function watchVoices(onVoices: (voices: SpeechSynthesisVoice[]) => void): () => void {
  if (!canSpeak()) {
    onVoices([]);
    return () => {};
  }
  const synth = window.speechSynthesis;
  let polls = 0;
  let timer: number | undefined;
  const read = () => {
    const voices = synth.getVoices();
    if (voices.length > 0) {
      window.clearInterval(timer);
      onVoices(voices);
    }
  };
  // Not every browser says when its voices are there, so look a few times as well.
  timer = window.setInterval(() => {
    polls += 1;
    read();
    if (polls >= VOICE_POLLS) {
      window.clearInterval(timer);
      if (synth.getVoices().length === 0) onVoices([]);
    }
  }, VOICE_POLL_MS);
  read();
  // Before Safari 16 speechSynthesis takes no listeners, and calling this crashed the page.
  const listens = typeof synth.addEventListener === "function";
  if (listens) synth.addEventListener("voiceschanged", read);
  return () => {
    window.clearInterval(timer);
    if (listens) synth.removeEventListener("voiceschanged", read);
  };
}

/** The voices for one language; those on the device first, since they start at once. */
export function voicesFor(voices: readonly SpeechSynthesisVoice[], lang: string) {
  return voices
    .filter((voice) => baseLanguage(voice.lang) === lang)
    .sort((a, b) => Number(b.localService) - Number(a.localService) || a.name.localeCompare(b.name));
}

function cancelSpeech() {
  window.speechSynthesis.cancel();
  cancelledAt = Date.now();
}

function speakOnce(
  text: string,
  { voice, lang, rate, signal }: { voice: SpeechSynthesisVoice | null; lang: string; rate: number; signal: AbortSignal },
): Promise<SoundOutcome> {
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = (voice?.lang ?? lang).replace(/_/g, "-");
    if (voice) utterance.voice = voice;
    utterance.rate = rate;

    let settled = false;
    let timer: number | undefined;
    const finish = (outcome: SoundOutcome, silence: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (speaking === utterance) speaking = null;
      if (silence) cancelSpeech();
      resolve(outcome);
    };
    const onAbort = () => finish("stopped", true);
    if (signal.aborted) {
      resolve("stopped");
      return;
    }
    signal.addEventListener("abort", onAbort);

    utterance.onstart = () => {
      window.clearTimeout(timer);
      // Chrome sometimes never says that a long sentence ended; don't wait forever.
      timer = window.setTimeout(() => finish("ended", true), 5000 + (text.length * 150) / rate);
    };
    utterance.onend = () => finish("ended", false);
    utterance.onerror = (event) => {
      const interrupted = event.error === "canceled" || event.error === "interrupted";
      finish(interrupted ? "stopped" : "failed", !interrupted);
    };

    speaking = utterance;
    const start = () => {
      if (settled) return;
      timer = window.setTimeout(
        () => finish("failed", true),
        voice && !voice.localService ? ONLINE_VOICE_MS : LOCAL_VOICE_MS,
      );
      synth.resume();
      synth.speak(utterance);
    };
    const busy = synth.speaking || synth.pending;
    if (busy) cancelSpeech();
    if (busy || Date.now() - cancelledAt < AFTER_CANCEL_MS) {
      window.setTimeout(start, AFTER_CANCEL_MS);
    } else {
      // At once: iPhones only speak from inside the tap itself.
      start();
    }
  });
}

export type SpeakOptions = {
  lang: string;
  rate: number;
  /** The voice the reader picked, or the first for the language. */
  voice: SpeechSynthesisVoice | null;
  voices: readonly SpeechSynthesisVoice[];
  signal: AbortSignal;
};

/** Reads text aloud. A voice that stays silent is followed by one other. */
export async function speak(text: string, { voice, voices, ...options }: SpeakOptions): Promise<SoundOutcome> {
  if (!canSpeak() || !text) return "failed";
  const other = voice ? (voices.find((item) => item !== voice && item.localService) ?? null) : null;
  for (const candidate of voice ? [voice, other] : [null]) {
    const outcome = await speakOnce(text, { ...options, voice: candidate });
    if (outcome !== "failed") {
      if (outcome === "ended") voicesSilent = false;
      return outcome;
    }
  }
  voicesSilent = true;
  return "failed";
}

export function playRecording(url: string, rate: number, signal: AbortSignal): Promise<SoundOutcome> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve("stopped");
      return;
    }
    const audio = new Audio(url);
    // Loading sets the rate back to the default one, so set both.
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
    let settled = false;
    const finish = (outcome: SoundOutcome) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (outcome !== "ended") audio.pause();
      resolve(outcome);
    };
    const onAbort = () => finish("stopped");
    const timer = window.setTimeout(() => finish("failed"), RECORDING_MS);
    signal.addEventListener("abort", onAbort);
    audio.onplaying = () => window.clearTimeout(timer);
    audio.onended = () => finish("ended");
    audio.onerror = () => finish("failed");
    void audio.play().catch(() => finish("failed"));
  });
}

/** Says a word with the browser's voices or a recording, whichever works here. */
export async function sayWord(
  word: string,
  { sounds, ...options }: SpeakOptions & { sounds: readonly WordSound[] },
): Promise<SoundOutcome> {
  const recorded = async () => {
    for (const sound of sounds) {
      const outcome = await playRecording(sound.url, options.rate, options.signal);
      if (outcome !== "failed") return outcome;
    }
    return "failed" as const;
  };
  const spoken = () => speak(word, options);
  // With no voice for the language, a real recording beats a wrong accent or silence.
  const recordingFirst = sounds.length > 0 && (options.voices.length === 0 || voicesSilent);
  for (const way of recordingFirst ? [recorded, spoken] : [spoken, recorded]) {
    const outcome = await way();
    if (outcome !== "failed") return outcome;
  }
  return "failed";
}
