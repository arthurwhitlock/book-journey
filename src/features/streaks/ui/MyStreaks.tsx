"use client";

import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useThemeGlow } from "@/hooks/useThemeGlow";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import { streakHeadline, streakLines } from "../lib/streakText";

type MyStreak = FunctionReturnType<typeof api.streaks.listMyStreaksServer>[number];

export function useMyStreaks() {
  const { isAuthenticated } = useConvexAuth();
  return useQuery(api.streaks.listMyStreaksServer, isAuthenticated ? {} : "skip");
}

/** One row for each reading group: the streak, the best one, shields and what comes next. */
export function StreakRows({ streaks, paper }: { streaks: MyStreak[]; paper?: boolean }) {
  const soft = paper ? "text-[var(--paper-soft)]" : "text-muted-foreground";
  return (
    <ul className={paper ? "flex flex-col gap-2.5" : "grid gap-3 sm:grid-cols-2 xl:grid-cols-3"}>
      {streaks.map((streak) => (
        <li
          key={streak.group}
          className={paper ? "bj-paper-card p-3.5" : "rounded-md border border-border bg-background/40 p-4"}
        >
          <div className="flex items-baseline justify-between gap-3">
            <p className={cn("min-w-0 truncate text-xs", soft)} title={streak.name}>
              {streak.name}
            </p>
            <p className={cn("shrink-0 text-xs tabular-nums", soft)}>
              Best {streak.best}
              {streak.shields > 0 ? (
                <span>
                  {" · "}
                  <span aria-hidden="true">🛡️ </span>
                  {streak.shields} {streak.shields === 1 ? "shield" : "shields"}
                </span>
              ) : null}
            </p>
          </div>
          <p className="mt-2 font-display text-[1.05rem] leading-snug">
            {streak.count >= 2 ? <span aria-hidden="true">🔥 </span> : null}
            {streakHeadline(streak)}
          </p>
          <p className={cn("mt-1.5 text-xs leading-5", soft)}>{streakLines(streak).join(" ")}</p>
        </li>
      ))}
    </ul>
  );
}

/** The dashboard's card in List view. Nothing until you have read a turn in a session. */
export function MyStreaksCard() {
  const streaks = useMyStreaks();
  const { cardShadow } = useThemeGlow();
  if (!streaks?.length) return null;
  return (
    <Card
      className="animate-in fade-in slide-in-from-bottom-2 animation-duration-[500ms] fill-mode-[both] gap-4 border border-border bg-card/90 py-5 lg:col-span-12"
      style={{ boxShadow: cardShadow }}
    >
      <CardHeader className="px-5">
        <CardTitle className="font-display text-lg font-medium">Your streaks</CardTitle>
        <CardDescription>Sessions in a row you read a turn in, for each reading group.</CardDescription>
      </CardHeader>
      <CardContent className="px-5">
        <StreakRows streaks={streaks} />
      </CardContent>
    </Card>
  );
}
