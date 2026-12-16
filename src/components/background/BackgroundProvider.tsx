"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTheme } from "next-themes";

import { ReadingRoom } from "./ReadingRoom";
import { BACKGROUND_THEMES, DEFAULT_THEME_ID, type BackgroundTheme } from "./themes";

/**
 * "calm": a still room. Light on the GPU and clean on Discord screen share.
 * "lively": dust drifting in the lamp light.
 */
export type BackgroundEffects = "calm" | "lively";

type BackgroundContextValue = {
  theme: BackgroundTheme;
  setThemeId: (id: string) => void;
  themes: BackgroundTheme[];
  effects: BackgroundEffects;
  setEffects: (effects: BackgroundEffects) => void;
};

const BackgroundContext = createContext<BackgroundContextValue | null>(null);

const STORAGE_KEY = "bj-bg-room";
const EFFECTS_STORAGE_KEY = "bj-effects";

export function useBackgroundTheme() {
  const ctx = useContext(BackgroundContext);
  if (!ctx) throw new Error("useBackgroundTheme must be used inside BackgroundProvider");
  return ctx;
}

export function BackgroundProvider({ children }: { children: ReactNode }) {
  const [themeId, setThemeIdState] = useState(DEFAULT_THEME_ID);
  const [effects, setEffectsState] = useState<BackgroundEffects>("calm");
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

  const theme = BACKGROUND_THEMES.find((t) => t.id === themeId) ?? BACKGROUND_THEMES[0]!;
  const value = useMemo(
    () => ({ theme, setThemeId, themes: BACKGROUND_THEMES, effects, setEffects }),
    [theme, setThemeId, effects, setEffects],
  );

  return (
    <BackgroundContext.Provider value={value}>
      <ReadingRoom palette={isDark ? theme.dark : theme.light} isDark={isDark} lively={effects === "lively"} />
      {children}
    </BackgroundContext.Provider>
  );
}
