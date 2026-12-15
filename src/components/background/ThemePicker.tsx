"use client";

import { Palette } from "lucide-react";
import { useTheme } from "next-themes";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useBackgroundTheme } from "./BackgroundProvider";

export function ThemePicker() {
  const { theme: active, setThemeId, themes, effects, setEffects } = useBackgroundTheme();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Background and motion settings"
          className="relative size-9 rounded-full border border-white/40 bg-white/65 backdrop-blur-md transition-all hover:bg-black/10 dark:border-white/10 dark:bg-white/8 dark:hover:bg-white/20"
        >
          <Palette className="size-4 text-foreground/80" />
        </Button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        sideOffset={8}
        className="w-72 border border-border bg-popover p-3"
      >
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
            ? "Still background. Uses little GPU and stays sharp on screen share."
            : "Drifting background and particles. Uses more GPU."}
        </p>

        <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Background color
        </p>

        <div className="grid grid-cols-5 gap-2">
          {themes.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.name}
              aria-pressed={active.id === t.id}
              aria-label={`${t.name} background`}
              onClick={() => setThemeId(t.id)}
              className="group relative flex flex-col items-center gap-1.5"
            >
              {/* Color swatch */}
              <span
                className="relative size-9 overflow-hidden rounded-full border-2 transition-all duration-200"
                style={{
                  borderColor:
                    active.id === t.id
                      ? isDark
                        ? "white"
                        : "#1e293b"
                      : "transparent",
                  background: `conic-gradient(from 0deg, ${t.orb1} 0%, ${t.orb2} 50%, ${t.orb3} 100%)`,
                  boxShadow:
                    active.id === t.id ? `0 0 12px 3px ${t.orb1}66` : "none",
                }}
              >
                {active.id === t.id && (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span
                      className={`size-2 rounded-full shadow-sm ${isDark ? "bg-white" : "bg-slate-900"}`}
                    />
                  </span>
                )}
              </span>
              {/* Name */}
              <span className="text-xs leading-tight text-muted-foreground transition-colors group-hover:text-foreground">
                {t.name}
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
