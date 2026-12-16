"use client";

/**
 * Short sounds for the reader: a page turning, the page layout changing, and a
 * setting being switched. The files are tiny and loaded on first use. Browsers
 * only play sound after the reader has clicked or pressed a key, which is always
 * the case here because every sound answers one of those.
 */

export type ReaderSound = "turn" | "layout" | "toggle";

const FILES: Record<ReaderSound, string> = {
  turn: "/sounds/page-turn.mp3",
  layout: "/sounds/layout.mp3",
  toggle: "/sounds/toggle.mp3",
};

const VOLUME: Record<ReaderSound, number> = {
  turn: 0.35,
  layout: 0.4,
  toggle: 0.3,
};

let enabled = true;
const cache = new Map<ReaderSound, HTMLAudioElement>();
let lastTurnAt = 0;

/** Follows the reader's "Sounds" setting. */
export function setReaderSoundsEnabled(value: boolean) {
  enabled = value;
}

export function playReaderSound(sound: ReaderSound, options?: { force?: boolean }) {
  if ((!enabled && !options?.force) || typeof Audio === "undefined") return;
  // Holding an arrow key turns many pages; one sound per short burst is enough.
  if (sound === "turn") {
    const now = Date.now();
    if (now - lastTurnAt < 120) return;
    lastTurnAt = now;
  }
  try {
    let audio = cache.get(sound);
    if (!audio) {
      audio = new Audio(FILES[sound]);
      audio.preload = "auto";
      audio.volume = VOLUME[sound];
      cache.set(sound, audio);
    }
    audio.currentTime = 0;
    void audio.play().catch(() => {});
  } catch {
    // Sound is a nicety; reading works without it.
  }
}
