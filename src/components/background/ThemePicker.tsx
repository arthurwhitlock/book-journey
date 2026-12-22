"use client";

import { Palette } from "lucide-react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useBackgroundTheme } from "./BackgroundProvider";
import type { RoomQuality } from "./roomQuality";

const QUALITY_OPTIONS: readonly (readonly [RoomQuality, string])[] = [
  ["auto", "Auto"],
  ["light", "Light"],
  ["balanced", "Balanced"],
  ["full", "Full"],
];

export function ThemePicker() {
  const { theme: active, setThemeId, themes, effects, setEffects, view, setView, can3D, failed3D, retry3D, quality, setQuality, roomLevel, slow3D, plusUnlocked, sessionThemeId } =
    useBackgroundTheme();
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const levelName = QUALITY_OPTIONS.find(([value]) => value === roomLevel)?.[1];
  const qualityNote = {
    auto: slow3D
      ? "3D is slow on this computer, even at its lightest. The flat room will feel smoother."
      : `Picks what this computer draws smoothly. Now: ${levelName}.`,
    light: "Fewer lights and less motion. Best without a graphics card.",
    balanced: "All the lights, with some detail left out.",
    full: "The sharpest picture, with lamp shadows. Best with a strong graphics card.",
  }[quality];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Room and motion settings"
          className="relative size-9 rounded-md border border-border bg-card/80 transition-colors hover:bg-muted"
        >
          <Palette className="size-4 text-foreground/80" />
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-72 border border-border bg-popover p-3"
      >
        {can3D ? (
          <>
            <p
              id="bj-view-label"
              className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground"
            >
              View
            </p>
            <div
              role="radiogroup"
              aria-labelledby="bj-view-label"
              className="mb-1 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
            >
              {(
                [
                  ["3d", "3D room"],
                  ["2d", "Flat"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={view === value}
                  onClick={() => setView(value)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150 ${
                    view === value
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {failed3D ? (
              <p className="mb-4 text-xs text-muted-foreground">
                The browser paused the 3D room, so the flat room is showing.{" "}
                <button
                  type="button"
                  onClick={retry3D}
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  Draw it again
                </button>
              </p>
            ) : (
              <p className="mb-4 text-xs text-muted-foreground">
                {view === "3d"
                  ? "A library in 3D, fitted to this computer."
                  : slow3D
                    ? "3D is slow on this computer, so the flat room suits it better."
                    : "A flat picture of the room. Lightest on battery."}
              </p>
            )}
            {view === "3d" && !failed3D ? (
              <>
                <p
                  id="bj-quality-label"
                  className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground"
                >
                  3D detail
                </p>
                <div
                  role="radiogroup"
                  aria-labelledby="bj-quality-label"
                  className="mb-1 grid grid-cols-4 gap-1 rounded-lg bg-muted p-1"
                >
                  {QUALITY_OPTIONS.map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={quality === value}
                      onClick={() => setQuality(value)}
                      className={`rounded-md px-1 py-1.5 text-xs font-medium transition-colors duration-150 ${
                        quality === value
                          ? "bg-background text-foreground shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="mb-4 text-xs text-muted-foreground">{qualityNote}</p>
              </>
            ) : null}
          </>
        ) : null}

        <p
          id="bj-motion-label"
          className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground"
        >
          Motion
        </p>
        <div
          role="radiogroup"
          aria-labelledby="bj-motion-label"
          className="mb-1 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
        >
          {(
            [
              ["calm", "Calm"],
              ["lively", "Lively"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={effects === value}
              onClick={() => setEffects(value)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-150 ${
                effects === value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          {effects === "calm"
            ? "A still room. Uses little GPU and stays sharp on screen share."
            : view === "3d" && roomLevel === "light"
              ? "The light 3D room leaves the dust out, so it can rest."
              : view === "3d"
                ? "Dust drifting in the lamp light. Keeps the 3D room drawing, so it uses more GPU."
                : "Dust drifting in the lamp light. Uses a little more GPU."}
        </p>

        <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Room
        </p>

        <div className="grid grid-cols-4 gap-2">
          {themes.map((t) => {
            const locked = Boolean(t.plus) && !plusUnlocked;
            return (
            <button
              key={t.id}
              type="button"
              title={t.name}
              aria-pressed={active.id === t.id}
              aria-label={locked ? `${t.name} room, a Book Journey Plus room` : `${t.name} room`}
              onClick={() => (locked ? router.push("/plus") : setThemeId(t.id))}
              className="group relative flex flex-col items-center gap-1.5"
            >
              {/* Room swatch: wall, shelf and lamp */}
              <span
                className={`relative flex size-10 overflow-hidden rounded-md border-2 transition-colors duration-200 ${locked ? "opacity-60" : ""}`}
                style={{
                  borderColor:
                    active.id === t.id
                      ? isDark
                        ? "#f3e7d3"
                        : "#3b2a1a"
                      : "transparent",
                  background: (isDark ? t.dark : t.light).wall,
                }}
              >
                <span
                  className="absolute inset-x-1 bottom-1 top-2 flex items-end gap-px"
                  style={{ borderBottom: `3px solid ${(isDark ? t.dark : t.light).shelf}` }}
                >
                  {(isDark ? t.dark : t.light).spines.slice(0, 5).map((color, i) => (
                    <span
                      key={i}
                      className="block flex-1 rounded-t-[1px]"
                      style={{ background: color, height: `${60 + ((i * 17) % 35)}%` }}
                    />
                  ))}
                </span>
                <span
                  className="absolute -left-2 -top-2 size-6 rounded-full opacity-70 blur-sm"
                  style={{ background: (isDark ? t.dark : t.light).lamp }}
                />
              </span>
              {/* Name */}
              <span className="text-xs leading-tight text-muted-foreground transition-colors group-hover:text-foreground">
                {t.plus ? <span className="text-violet-600 dark:text-violet-400">✦ </span> : null}
                {t.name}
              </span>
            </button>
            );
          })}
        </div>
        {sessionThemeId ? (
          <p className="mt-3 text-xs text-muted-foreground">
            This session&apos;s host picked the {active.name} room for everyone. Your own pick shows outside the session.
          </p>
        ) : null}
        {plusUnlocked ? null : (
          <p className="mt-3 text-xs text-muted-foreground">
            ✦ rooms come with Book Journey Plus.{" "}
            <button
              type="button"
              onClick={() => router.push("/plus")}
              className="font-medium text-foreground underline underline-offset-4"
            >
              See Plus
            </button>
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
