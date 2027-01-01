"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTheme } from "next-themes";
import { usePathname } from "next/navigation";

import { ReadingRoom } from "./ReadingRoom";
import { RoomScene, type RoomStage } from "./RoomScene";
import {
  chooseStep,
  loadMeasured,
  loadRoomQuality,
  readRoomGraphics,
  ROOM_STEPS,
  saveMeasured,
  saveRoomQuality,
  startingStep,
  stepForLevel,
  type RoomLevel,
  type RoomQuality,
} from "./roomQuality";
import { BACKGROUND_THEMES, DEFAULT_THEME_ID, type BackgroundTheme } from "./themes";

/**
 * "calm": a still room. Light on the GPU and clean on Discord screen share.
 * "lively": dust drifting in the lamp light.
 */
export type BackgroundEffects = "calm" | "lively";

/** "3d": the reading room drawn with Three.js. "2d": the flat room, for older or slower devices. */
export type RoomView = "2d" | "3d";

/**
 * With WebGL 2 there, the 3D room is on by default only where it will run well: at
 * least 4 cores and 4 GB of memory, a screen wider than a phone, and no request for
 * reduced motion. How much it draws is then fitted to the computer (roomQuality.ts).
 */
function prefers3D(): boolean {
  try {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    if (window.innerWidth < 640) return false;
    if ((navigator.hardwareConcurrency ?? 4) < 4) return false;
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return memory === undefined || memory >= 4;
  } catch {
    return false;
  }
}

/** Where the 3D room stands: the step it draws at, and what Auto has found out so far. */
type RoomFit = {
  step: number;
  ceiling: number;
  /** False while Auto is still measuring, before the room is first shown. */
  settled: boolean;
  /** Even the lightest 3D room is slow here. */
  tooSlow: boolean;
};

const TOP_STEP = ROOM_STEPS.length - 1;

/** Where to start drawing: the reader's pick, what Auto measured here before, or a first guess to measure from. */
function fitFor(quality: RoomQuality, key: string, software: boolean): RoomFit {
  if (quality !== "auto") return { step: stepForLevel(quality), ceiling: TOP_STEP, settled: true, tooSlow: false };
  const known = loadMeasured(key);
  if (known) return { step: known.step, ceiling: known.step, settled: true, tooSlow: known.hopeless };
  return { step: startingStep(software), ceiling: TOP_STEP, settled: false, tooSlow: false };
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
  /** True while 3D is chosen but its drawing stopped (the browser dropped WebGL, for example after sleep). */
  failed3D: boolean;
  /** Starts the 3D room again after it stopped. */
  retry3D: () => void;
  /** How much of the 3D room to draw: "auto" fits it to this computer. */
  quality: RoomQuality;
  setQuality: (quality: RoomQuality) => void;
  /** The level the 3D room is drawn at now. */
  roomLevel: RoomLevel;
  /** True when this computer draws even the lightest 3D room slowly. */
  slow3D: boolean;
  /**
   * A page can place its own things inside the 3D room (the dashboard puts its
   * shelves there). While a stage is set, the room takes clicks and the page
   * steers the camera.
   */
  setStage: (stage: RoomStage | null) => void;
  /** Whether the signed-in reader has Book Journey Plus, which unlocks the Plus rooms. */
  plusUnlocked: boolean;
  setPlusUnlocked: (unlocked: boolean) => void;
  /**
   * A session page sets the room its Plus host picked for everyone in it,
   * over the reader's own choice, and clears it when they leave the page.
   */
  sessionThemeId: string | null;
  setSessionThemeId: (id: string | null) => void;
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
  /** A new key draws a fresh 3D room, with a new WebGL context. */
  const [sceneKey, setSceneKey] = useState(0);
  const autoRetries = useRef<number[]>([]);
  const [quality, setQualityState] = useState<RoomQuality>("auto");
  const [fit, setFit] = useState<RoomFit>({ step: 0, ceiling: TOP_STEP, settled: false, tooSlow: false });
  const graphics = useRef({ key: "", software: false });
  /** The reader turned 3D on themselves, so it stays on even where it is slow. */
  const chose3D = useRef(false);
  const [stage, setStageState] = useState<RoomStage | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const [plusUnlocked, setPlusUnlocked] = useState(false);
  const [sessionThemeId, setSessionThemeId] = useState<string | null>(null);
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
        const { webgl, software, key } = readRoomGraphics();
        graphics.current = { key, software };
        setCan3D(webgl);
        const storedQuality = loadRoomQuality();
        const firstFit = fitFor(storedQuality, key, software);
        setQualityState(storedQuality);
        setFit(firstFit);
        const storedView = localStorage.getItem(VIEW_STORAGE_KEY);
        chose3D.current = storedView === "3d";
        if (storedView === "2d" || storedView === "3d") setViewState(webgl ? storedView : "2d");
        else setViewState(webgl && !firstFit.tooSlow && prefers3D() ? "3d" : "2d");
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
    chose3D.current = next === "3d";
    setSceneFailed(false);
    setViewState(next);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const onSceneFail = useCallback(() => setSceneFailed(true), []);
  const retry3D = useCallback(() => {
    setSceneKey((key) => key + 1);
    setSceneFailed(false);
  }, []);

  const setQuality = useCallback((next: RoomQuality) => {
    setQualityState(next);
    saveRoomQuality(next);
    let nextFit: RoomFit = { step: startingStep(graphics.current.software), ceiling: TOP_STEP, settled: false, tooSlow: false };
    try {
      nextFit = fitFor(next, graphics.current.key, graphics.current.software);
    } catch {
      // Storage can be blocked; Auto then measures afresh.
    }
    setFit(nextFit);
    // A fresh canvas, since smooth edges and the choice of graphics card are fixed when it is made.
    setSceneKey((current) => current + 1);
    setSceneFailed(false);
  }, []);

  /** Auto's answer to one measurement: go lighter, try fuller, or stay. */
  const onRoomCost = useCallback(
    (step: number, cost: number | null) => {
      // A late measurement of a level already left behind says nothing about this one.
      if (step !== fit.step) return;
      const next = chooseStep({ step, ceiling: fit.ceiling, cost, mayGrow: !fit.settled });
      // Once the room is on screen it changes in one go, without hiding again.
      const settled = fit.settled || next.settled;
      setFit({ step: next.step, ceiling: next.ceiling, settled, tooSlow: next.hopeless });
      if (settled && cost !== null) saveMeasured(graphics.current.key, { step: next.step, hopeless: next.hopeless });
      // Nobody asked for 3D and it would stutter: start with the flat room, and say so in the menu.
      if (next.hopeless && !fit.settled && !chose3D.current) setViewState("2d");
    },
    [fit],
  );

  // Browsers drop WebGL now and then: after sleep, a GPU reset, or with many tabs
  // open. The flat room shows at once; then the 3D room is drawn again once the tab
  // is in view, at most three times in two minutes so a broken GPU isn't hammered.
  useEffect(() => {
    if (!sceneFailed || view !== "3d") return;
    let timer = 0;
    const attempt = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      autoRetries.current = autoRetries.current.filter((at) => now - at < 120_000);
      if (autoRetries.current.length >= 3) return;
      autoRetries.current.push(now);
      timer = window.setTimeout(retry3D, 1500);
    };
    attempt();
    document.addEventListener("visibilitychange", attempt);
    return () => {
      document.removeEventListener("visibilitychange", attempt);
      window.clearTimeout(timer);
    };
  }, [sceneFailed, view, retry3D]);
  const setStage = useCallback((next: RoomStage | null) => setStageState(() => next), []);

  // A Plus room stays saved, but shows only while the reader has Plus.
  const chosen = BACKGROUND_THEMES.find((t) => t.id === themeId) ?? BACKGROUND_THEMES[0]!;
  const own = chosen.plus && !plusUnlocked ? BACKGROUND_THEMES[0]! : chosen;
  // A session's look comes from its host's Plus, so it shows for everyone in it.
  const theme = (sessionThemeId && BACKGROUND_THEMES.find((t) => t.id === sessionThemeId)) || own;
  const palette = isDark ? theme.dark : theme.light;
  const show3D = isMounted && view === "3d" && !sceneFailed;
  const failed3D = isMounted && view === "3d" && sceneFailed;
  const value = useMemo(
    () => ({
      theme,
      setThemeId,
      themes: BACKGROUND_THEMES,
      effects,
      setEffects,
      view,
      setView,
      can3D,
      show3D,
      failed3D,
      retry3D,
      quality,
      setQuality,
      roomLevel: ROOM_STEPS[fit.step]!.level,
      slow3D: quality === "auto" && fit.tooSlow,
      setStage,
      plusUnlocked,
      setPlusUnlocked,
      sessionThemeId,
      setSessionThemeId,
    }),
    [theme, setThemeId, effects, setEffects, view, setView, can3D, show3D, failed3D, retry3D, quality, setQuality, fit, setStage, plusUnlocked, sessionThemeId],
  );
  const activeStage = show3D ? stage : null;
  // The home page and the reading rooms have their own table over the whole window, so no
  // bookcase is drawn behind them.
  const pathname = usePathname();
  const isCovered = pathname === "/" || pathname.startsWith("/s/");

  return (
    <BackgroundContext.Provider value={value}>
      {isCovered ? null : (
        <ReadingRoom
          palette={palette}
          isDark={isDark}
          lively={effects === "lively"}
          interactive={Boolean(activeStage)}
          scene={
            show3D ? (
              <RoomScene
                key={sceneKey}
                palette={palette}
                isDark={isDark}
                lively={effects === "lively"}
                step={fit.step}
                settled={fit.settled}
                strongestCard={quality === "full"}
                onCost={quality === "auto" ? onRoomCost : undefined}
                onFail={onSceneFail}
                stage={activeStage}
              />
            ) : undefined
          }
        />
      )}
      {children}
    </BackgroundContext.Provider>
  );
}
