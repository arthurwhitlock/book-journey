/**
 * How much the 3D room draws, fitted to the computer it runs on.
 *
 * The browser often hides or misreports the graphics card's name, and on laptops
 * with two cards it may use the weaker one. So "Auto" goes by how long this
 * computer really takes to draw the room, not by the name (see measureRoom in
 * Room3D). No Three.js here, so the menu and the tests can use it on its own.
 */

/** "light": few lights, no extras. "balanced": the usual room. "full": sharper, with lamp shadows. */
export type RoomLevel = "light" | "balanced" | "full";
/** What the reader picked in the menu. */
export type RoomQuality = "auto" | RoomLevel;

export const ROOM_QUALITIES: readonly RoomQuality[] = ["auto", "light", "balanced", "full"];

/** The ladder Auto climbs: two light steps (the lower one in a smaller picture), then balanced, then full. */
export const ROOM_STEPS = [
  { level: "light", dpr: [0.7, 0.7] },
  { level: "light", dpr: [1, 1] },
  { level: "balanced", dpr: [1, 1.5] },
  { level: "full", dpr: [1.5, 2] },
] as const satisfies readonly { level: RoomLevel; dpr: readonly [number, number] }[];

export const LOWEST_STEP = 0;
const LIGHT_STEP = 1;
const BALANCED_STEP = 2;
const FULL_STEP = 3;

export function stepForLevel(level: RoomLevel): number {
  return level === "full" ? FULL_STEP : level === "balanced" ? BALANCED_STEP : LIGHT_STEP;
}

/** Canvas pixels per CSS pixel at a step, on a screen with the given ratio. */
export function dprForStep(step: number, devicePixelRatio: number): number {
  const [min, max] = ROOM_STEPS[step]!.dpr;
  return Math.min(max, Math.max(min, devicePixelRatio || 1));
}

/** Where Auto starts before anything is measured: light when the browser draws 3D without a graphics card. */
export function startingStep(softwareDrawn: boolean): number {
  return softwareDrawn ? LIGHT_STEP : BALANCED_STEP;
}

/**
 * Longest a frame may take at each step, in milliseconds, before Auto goes one lower.
 * The step below "light" only saves pixels, and it blurs the words on the books, so the
 * light room gives up its sharpness only below 30 frames a second. A tighter limit also
 * misjudges good cards: a browser that waits for the screen makes every frame take 17 ms.
 */
const TOO_SLOW_MS = [Infinity, 33, 11, 11] as const;
/** A frame this quick leaves room for the next step up. */
const ROOM_TO_GROW_MS = [4, 2.5, 4.5, 0] as const;
/** Even the lightest room is a slideshow past this, so the flat room is the better start. */
const HOPELESS_MS = 70;

export type StepChoice = {
  step: number;
  /** The highest step still worth trying; it only comes down, so Auto never swings back and forth. */
  ceiling: number;
  /** Nothing more to measure. */
  settled: boolean;
  /** Too slow even at the lowest step. */
  hopeless: boolean;
};

/**
 * What to do after drawing the room at `step` took `cost` milliseconds a frame.
 * A null cost means the browser's clock was too coarse to tell: stay put.
 */
export function chooseStep({
  step,
  ceiling,
  cost,
  mayGrow,
}: {
  step: number;
  ceiling: number;
  cost: number | null;
  mayGrow: boolean;
}): StepChoice {
  if (cost === null || !Number.isFinite(cost)) return { step, ceiling, settled: true, hopeless: false };
  if (step > LOWEST_STEP && cost > TOO_SLOW_MS[step]!) {
    return { step: step - 1, ceiling: step - 1, settled: false, hopeless: false };
  }
  if (mayGrow && step < ceiling && cost < ROOM_TO_GROW_MS[step]!) {
    return { step: step + 1, ceiling, settled: false, hopeless: false };
  }
  return { step, ceiling, settled: true, hopeless: step === LOWEST_STEP && cost > HOPELESS_MS };
}

/** Frame time in milliseconds from a run of samples, leaving out the slowest. Null when the clock is too coarse. */
export function typicalCost(samples: readonly number[]): number | null {
  if (samples.length === 0) return null;
  const total = samples.reduce((sum, ms) => sum + ms, 0);
  if (total < 0.2) return null;
  if (samples.length === 1) return total;
  return (total - Math.max(...samples)) / (samples.length - 1);
}

/** Below about 36 frames a second while something moves, the room is worth measuring again. */
const JERKY_MS = 28;
/** A longer gap means the room was asleep, not slow. */
export const ASLEEP_MS = 400;

/** Whether the gaps between frames while the room moves look jerky. */
export function looksJerky(gaps: readonly number[]): boolean {
  if (gaps.length === 0) return false;
  const sorted = [...gaps].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]! > JERKY_MS;
}

/** Names browsers give when the processor draws 3D, with no graphics card in use. */
export function isSoftwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

export type RoomGraphics = {
  webgl: boolean;
  /** The processor draws 3D here: no graphics card, or hardware acceleration is off. */
  software: boolean;
  /** Tells one setup from another, so a saved step isn't used after the screen or graphics change. */
  key: string;
};

/** Looks at what this browser can draw with. */
export function readRoomGraphics(): RoomGraphics {
  try {
    const open = (strict: boolean) =>
      document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: strict });
    const strict = open(true);
    const gl = strict ?? open(false);
    if (!gl) return { webgl: false, software: false, key: "" };
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return {
      webgl: true,
      software: !strict || isSoftwareRenderer(name),
      key: `${name}|${window.screen.width}x${window.screen.height}@${window.devicePixelRatio || 1}`,
    };
  } catch {
    return { webgl: false, software: false, key: "" };
  }
}

const QUALITY_KEY = "bj-room-quality";
const MEASURED_KEY = "bj-room-measured";
/** Measured again after a week, in case a driver or browser update changed things. */
const MEASURED_FOR_MS = 7 * 24 * 60 * 60 * 1000;

export function loadRoomQuality(): RoomQuality {
  const stored = localStorage.getItem(QUALITY_KEY);
  return ROOM_QUALITIES.find((quality) => quality === stored) ?? "auto";
}

export function saveRoomQuality(quality: RoomQuality) {
  try {
    localStorage.setItem(QUALITY_KEY, quality);
  } catch {
    // Storage can be blocked; the choice then lasts until the page closes.
  }
}

export type MeasuredStep = { step: number; hopeless: boolean };

/** Reads a saved measurement; null when it is missing, old, or from another setup. */
export function parseMeasured(raw: string | null, key: string, now: number): MeasuredStep | null {
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as { step?: unknown; hopeless?: unknown; key?: unknown; at?: unknown } | null;
    if (!saved || saved.key !== key || typeof saved.at !== "number") return null;
    if (now - saved.at > MEASURED_FOR_MS || saved.at > now) return null;
    if (typeof saved.step !== "number" || !ROOM_STEPS[saved.step]) return null;
    return { step: saved.step, hopeless: saved.hopeless === true };
  } catch {
    return null;
  }
}

export function loadMeasured(key: string): MeasuredStep | null {
  return parseMeasured(localStorage.getItem(MEASURED_KEY), key, Date.now());
}

export function saveMeasured(key: string, measured: MeasuredStep) {
  try {
    localStorage.setItem(MEASURED_KEY, JSON.stringify({ ...measured, key, at: Date.now() }));
  } catch {
    // Without storage the room is simply measured on each visit.
  }
}
