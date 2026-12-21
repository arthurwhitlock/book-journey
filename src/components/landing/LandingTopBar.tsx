"use client";

import Link from "next/link";
import { BookOpen, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { ThemePicker } from "@/components/background/ThemePicker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function LandingTopBar() {
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme ? resolvedTheme === "dark" : true;

  return (
    <header className="flex items-center justify-between gap-3">
      <div className="flex flex-col items-start gap-1">
        <p className="font-display text-base font-semibold tracking-tight text-slate-900 sm:text-lg dark:text-white">
          bookjourney
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant="secondary"
            className="border-black/12 bg-black/8 text-xs text-slate-600 sm:text-xs dark:border-white/15 dark:bg-white/10 dark:text-white/60"
          >
            Realtime reading sessions
          </Badge>
        </div>
      </div>

      <nav aria-label="Site" className="flex items-center gap-2">
        <Link
          href="/books"
          className="hidden h-9 items-center rounded-full border border-black/12 bg-black/6 px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-black/10 sm:inline-flex dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
        >
          Free books
        </Link>
        <Link
          href="/pricing"
          className="hidden h-9 items-center rounded-full border border-black/12 bg-black/6 px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-black/10 sm:inline-flex dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
        >
          Pricing
        </Link>
        <Link
          href="/read"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-black/12 bg-black/6 px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-black/10 dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
        >
          <BookOpen className="size-4" aria-hidden="true" />
          Reader
        </Link>
        <ThemePicker />

        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Toggle theme"
          onClick={() => setTheme(isDark ? "light" : "dark")}
          className="relative size-9 rounded-full border border-black/12 bg-black/6 backdrop-blur-md transition-all hover:bg-black/10 dark:border-white/10 dark:bg-white/8 dark:hover:bg-white/20"
        >
          <Sun className="absolute size-4 rotate-0 scale-100 text-slate-600 transition-all duration-200 dark:-rotate-90 dark:scale-0 dark:text-white/80" />
          <Moon className="absolute size-4 rotate-90 scale-0 text-slate-600 transition-all duration-200 dark:rotate-0 dark:scale-100 dark:text-white/80" />
          <span className="sr-only">Toggle theme</span>
        </Button>
      </nav>
    </header>
  );
}
