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
const RECORDING_MS = 4000;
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

/** The English accents offered; other languages use whichever voice or recording there is. */
export const ACCENTS = ["US", "UK"] as const;
export type Accent = (typeof ACCENTS)[number];

const REGIONS: Record<string, Accent> = { us: "US", usa: "US", gb: "UK", gbr: "UK", uk: "UK" };

function accentOfVoice(voice: SpeechSynthesisVoice): Accent | null {
  return REGIONS[voice.lang.toLowerCase().split(/[-_]/)[1] ?? ""] ?? null;
}

/** macOS lists joke voices among the real ones, and by name some of them come first. */
const JOKE_VOICES =
  /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|pipe organ|ralph|superstar|trinoids|whisper|wobble|zarvox)\b/i;
const NATURAL_VOICES = /natural|premium|enhanced|google|siri/i;

function voiceScore(voice: SpeechSynthesisVoice) {
  if (JOKE_VOICES.test(voice.name)) return -1;
  return (NATURAL_VOICES.test(voice.name) ? 4 : 0) + (voice.default ? 2 : 0) + (voice.localService ? 1 : 0);
}

/** The voices for one language, the best-sounding first. */
export function voicesFor(voices: readonly SpeechSynthesisVoice[], lang: string) {
  return voices
    .filter((voice) => baseLanguage(voice.lang) === lang)
    .sort((a, b) => voiceScore(b) - voiceScore(a) || a.name.localeCompare(b.name));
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

type VoiceOptions = {
  lang: string;
  rate: number;
  /** The browser's voices for the language, best first. */
  voices: readonly SpeechSynthesisVoice[];
  signal: AbortSignal;
};

/** Tries a few voices in turn until one is heard. */
async function speakWith(
  text: string,
  candidates: readonly (SpeechSynthesisVoice | null)[],
  { lang, rate, signal }: VoiceOptions,
): Promise<SoundOutcome> {
  if (!canSpeak() || !text) return "failed";
  for (const voice of candidates.slice(0, 2)) {
    const outcome = await speakOnce(text, { voice, lang, rate, signal });
    if (outcome === "ended") voicesSilent = false;
    if (outcome !== "failed") return outcome;
  }
  if (candidates.length > 0) voicesSilent = true;
  return "failed";
}

/** Reads a sentence aloud, in the reader's accent when there is a voice for it. */
export function readAloud(text: string, accent: Accent | null, options: VoiceOptions) {
  const own = options.voices.filter((voice) => accent !== null && accentOfVoice(voice) === accent);
  const others = options.voices.filter((voice) => !own.includes(voice));
  return speakWith(text, [...own, ...others], options);
}

function playRecording(url: string, rate: number, signal: AbortSignal): Promise<SoundOutcome> {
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

/** Servers whose recordings failed on this visit; they are tried last from then on. */
const failingHosts = new Set<string>();

async function playFirst(
  sounds: readonly WordSound[],
  rate: number,
  signal: AbortSignal,
): Promise<{ outcome: SoundOutcome; accent: string | null }> {
  const works = (sound: WordSound) => !failingHosts.has(new URL(sound.url).host);
  const ordered = [...sounds.filter(works), ...sounds.filter((sound) => !works(sound))];
  for (const sound of ordered.slice(0, 3)) {
    const outcome = await playRecording(sound.url, rate, signal);
    const { host } = new URL(sound.url);
    if (outcome === "failed") failingHosts.add(host);
    else {
      failingHosts.delete(host);
      return { outcome, accent: sound.accent };
    }
  }
  return { outcome: "failed", accent: null };
}

export type WordHeard = {
  outcome: SoundOutcome;
  /** False when the word was said, but not in the accent the reader chose. */
  rightAccent: boolean;
};

/**
 * Says a word in the reader's accent with whatever works here: a voice with that accent,
 * a recording with it, and then any other recording or voice.
 */
export async function sayWord(
  word: string,
  { accent, sounds, ...options }: VoiceOptions & { accent: Accent | null; sounds: readonly WordSound[] },
): Promise<WordHeard> {
  const own = options.voices.filter((voice) => accent === null || accentOfVoice(voice) === accent);
  const others = options.voices.filter((voice) => !own.includes(voice));
  const ownSounds = sounds.filter((sound) => accent === null || sound.accent === accent);
  const otherSounds = sounds.filter((sound) => !ownSounds.includes(sound));

  const withVoice = (voices: readonly (SpeechSynthesisVoice | null)[], right: boolean) => async () => ({
    outcome: await speakWith(word, voices, options),
    right,
  });
  const withRecording = (list: readonly WordSound[], right: boolean) => async () => {
    const played = await playFirst(list, options.rate, options.signal);
    // A recording that doesn't name its accent isn't called wrong.
    return { outcome: played.outcome, right: right || played.accent === null };
  };

  const recordings = [withRecording(ownSounds, true), withRecording(otherSounds, false)];
  const ways = voicesSilent
    ? [...recordings, withVoice(own, true), withVoice(others, false)]
    : [withVoice(own, true), ...recordings, withVoice(others, false)];
  // Some browsers list no voices and still speak, so ask once without naming one.
  if (options.voices.length === 0) ways.push(withVoice([null], true));

  for (const way of ways) {
    const { outcome, right } = await way();
    if (outcome !== "failed") return { outcome, rightAccent: right };
  }
  return { outcome: "failed", rightAccent: true };
}
