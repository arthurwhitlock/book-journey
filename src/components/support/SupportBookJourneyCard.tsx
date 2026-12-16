"use client";

import { HeartHandshake } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useThemeGlow } from "@/hooks/useThemeGlow";

type SupportBookJourneyCardProps = {
  compact?: boolean;
};

export const SUPPORT_URL = "https://buymeacoffee.com/codewithilb";

export function SupportBookJourneyCard({
  compact = false,
}: SupportBookJourneyCardProps) {
  const { cardShadow } = useThemeGlow();

  return (
    <Card
      className="h-full gap-4 overflow-hidden border border-border bg-card/90 py-5"
      style={{ boxShadow: cardShadow }}
    >
      <CardHeader className="px-5">
        <CardTitle className="flex items-center gap-2.5 font-display text-lg font-medium">
          <HeartHandshake className="size-4 text-rose-700 dark:text-rose-300" aria-hidden="true" />
          Support BookJourney
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4 px-5">
        <p className="text-sm leading-6 text-muted-foreground">
          {compact
            ? "If BookJourney means something to you, a small donation helps keep this reading room open."
            : "If BookJourney feels meaningful to you, you can help it stay warm, calm, and sustainable with a small donation. It helps cover hosting, development, and the care it takes to keep a gentle community reading space running."}
        </p>

        <div className="mt-auto flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            Optional. Reading stays free.
          </p>
          <Button asChild variant="outline" size="sm" className="w-full sm:w-auto">
            <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">
              Buy Me a Coffee
            </a>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
