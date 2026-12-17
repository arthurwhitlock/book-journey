"use client";

/**
 * Sounds for the 3D room on the dashboard: a light tap when the pointer moves onto
 * a book, a book sliding off the shelf, a book opening and closing, and a quiet
 * room tone. Files are small and load on first use. The room tone starts only
 * after a click (browsers block sound before that) and never when sound is off.
 */

export type RoomSound = "hover" | "slide" | "open" | "close" | "page";

const FILES: Record<RoomSound, string> = {
  hover: "/sounds/shelf-hover.mp3",
  slide: "/sounds/shelf-slide.mp3",
  open: "/sounds/shelf-open.mp3",
  close: "/sounds/shelf-close.mp3",
  page: "/sounds/page-turn.mp3",
};

const VOLUME: Record<RoomSound, number> = {
  hover: 0.12,
  slide: 0.3,
  open: 0.32,
  close: 0.3,
  page: 0.35,
};

const AMBIENCE_FILE = "/sounds/room-ambience.mp3";
const AMBIENCE_VOLUME = 0.08;
const STORAGE_KEY = "bj-room-sound";

const cache = new Map<RoomSound, HTMLAudioElement>();
let ambience: HTMLAudioElement | null = null;
let lastHoverAt = 0;

export function readRoomSoundOn(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveRoomSoundOn(on: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Storage can be blocked; the choice then lasts for this visit.
  }
  if (!on) stopRoomAmbience();
}

export function playRoomSound(sound: RoomSound, on: boolean) {
  if (!on || typeof Audio === "undefined") return;
  if (sound === "hover") {
    const now = Date.now();
    if (now - lastHoverAt < 90) return;
    lastHoverAt = now;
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
    // Sound is a nicety; the room works without it.
  }
}

/** Starts the quiet room tone. Call only from a click or key press. */
export function startRoomAmbience(on: boolean) {
  if (!on || typeof Audio === "undefined") return;
  try {
    if (!ambience) {
      ambience = new Audio(AMBIENCE_FILE);
      ambience.loop = true;
      ambience.volume = AMBIENCE_VOLUME;
    }
    if (ambience.paused) void ambience.play().catch(() => {});
  } catch {
    // ignore
  }
}

export function stopRoomAmbience() {
  ambience?.pause();
}
