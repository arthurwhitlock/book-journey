"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTheme } from "next-themes";

import { ReadingRoom } from "./ReadingRoom";
import { RoomScene, type RoomStage } from "./RoomScene";
import { BACKGROUND_THEMES, DEFAULT_THEME_ID, type BackgroundTheme } from "./themes";

/**
 * "calm": a still room. Light on the GPU and clean on Discord screen share.
 * "lively": dust drifting in the lamp light.
 */
export type BackgroundEffects = "calm" | "lively";

/** "3d": the reading room drawn with Three.js. "2d": the flat room, for older or slower devices. */
export type RoomView = "2d" | "3d";

/**
 * The 3D room is on by default only where it will run well: WebGL 2, at least
 * 4 cores and 4 GB of memory, a screen wider than a phone, and no request for
 * reduced motion.
 */
function canShow3D(): boolean {
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    if (window.innerWidth < 640) return false;
    if ((navigator.hardwareConcurrency ?? 4) < 4) return false;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (memory !== undefined && memory < 4) return false;
    const probe = document.createElement("canvas").getContext("webgl2");
    if (!probe) return false;
    probe.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function hasWebGL2(): boolean {
  try {
    const probe = document.createElement("canvas").getContext("webgl2");
    probe?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(probe);
  } catch {
    return false;
  }
}

type BackgroundContextValue = {
  theme: BackgroundTheme;
  setThemeId: (id: string) => void;
  themes: BackgroundTheme[];
  effects: BackgroundEffects;
  setEffects: (effects: BackgroundEffects) => void;
  view: RoomView;
  setView: (view: RoomView) => void;
  /** False when this browser has no WebGL 2, so the 3D choice is hidden. */
  can3D: boolean;
  /** True once the 3D room is drawing (3D chosen, mounted and WebGL working). */
  show3D: boolean;
  /**
   * A page can place its own things inside the 3D room (the dashboard puts its
   * shelves there). While a stage is set, the room takes clicks and the page
   * steers the camera.
   */
  setStage: (stage: RoomStage | null) => void;
};

const BackgroundContext = createContext<BackgroundContextValue | null>(null);

const STORAGE_KEY = "bj-bg-room";
const EFFECTS_STORAGE_KEY = "bj-effects";
const VIEW_STORAGE_KEY = "bj-room-view";

export function useBackgroundTheme() {
  const ctx = useContext(BackgroundContext);
  if (!ctx) throw new Error("useBackgroundTheme must be used inside BackgroundProvider");
  return ctx;
}

export function BackgroundProvider({ children }: { children: ReactNode }) {
  const [themeId, setThemeIdState] = useState(DEFAULT_THEME_ID);
  const [effects, setEffectsState] = useState<BackgroundEffects>("calm");
  const [view, setViewState] = useState<RoomView>("2d");
  const [can3D, setCan3D] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [stage, setStageState] = useState<RoomStage | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const { resolvedTheme } = useTheme();
  const isDark = isMounted ? resolvedTheme !== "light" : true;

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      setIsMounted(true);
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored && BACKGROUND_THEMES.some((t) => t.id === stored)) setThemeIdState(stored);
        const storedEffects = localStorage.getItem(EFFECTS_STORAGE_KEY);
        if (storedEffects === "lively" || storedEffects === "calm") setEffectsState(storedEffects);
        const webgl = hasWebGL2();
        setCan3D(webgl);
        const storedView = localStorage.getItem(VIEW_STORAGE_KEY);
        if (storedView === "2d" || storedView === "3d") setViewState(webgl ? storedView : "2d");
        else setViewState(canShow3D() ? "3d" : "2d");
      } catch {
        // Storage can be blocked; the defaults are fine.
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.effects = effects;
  }, [effects]);

  const setThemeId = useCallback((id: string) => {
    if (!BACKGROUND_THEMES.some((t) => t.id === id)) return;
    setThemeIdState(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  const setEffects = useCallback((next: BackgroundEffects) => {
    setEffectsState(next);
    try {
      localStorage.setItem(EFFECTS_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const setView = useCallback((next: RoomView) => {
    setSceneFailed(false);
    setViewState(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const onSceneFail = useCallback(() => setSceneFailed(true), []);
  const setStage = useCallback((next: RoomStage | null) => setStageState(() => next), []);

  const theme = BACKGROUND_THEMES.find((t) => t.id === themeId) ?? BACKGROUND_THEMES[0]!;
  const palette = isDark ? theme.dark : theme.light;
  const show3D = isMounted && view === "3d" && !sceneFailed;
  const value = useMemo(
    () => ({ theme, setThemeId, themes: BACKGROUND_THEMES, effects, setEffects, view, setView, can3D, show3D, setStage }),
    [theme, setThemeId, effects, setEffects, view, setView, can3D, show3D, setStage],
  );
  const activeStage = show3D ? stage : null;

  return (
    <BackgroundContext.Provider value={value}>
      <ReadingRoom
        palette={palette}
        isDark={isDark}
        lively={effects === "lively"}
        interactive={Boolean(activeStage)}
        scene={
          show3D ? (
            <RoomScene palette={palette} isDark={isDark} lively={effects === "lively"} onFail={onSceneFail} stage={activeStage} />
          ) : undefined
        }
      />
      {children}
    </BackgroundContext.Provider>
  );
}
