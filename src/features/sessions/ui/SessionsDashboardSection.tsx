"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useThemeGlow } from "@/hooks/useThemeGlow";
import { CreateSessionModal } from "./CreateSessionModal";
import { DiscordEventsList } from "./DiscordEventsList";
import { JoinedSessionsList } from "./JoinedSessionsList";
import { MySessionsList } from "./MySessionsList";

type SessionsDashboardSectionProps = {
  /** undefined = profile still loading; false = Discord user; true = guest */
  isGuest: boolean | undefined;
};

export function SessionsDashboardSection({
  isGuest,
}: SessionsDashboardSectionProps) {
  const { cardShadow } = useThemeGlow();

  return (
    <>
      <Card
        data-tour="sessions"
        className="animate-in fade-in slide-in-from-bottom-3 [animation-delay:100ms] animation-duration-[500ms] fill-mode-[both] border border-border bg-card/90 lg:col-span-8"
        style={{
          boxShadow: cardShadow,
        }}
      >
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="font-display text-xl font-medium">My sessions</CardTitle>
            <CardDescription className="mt-1.5">Rooms you host, updated live.</CardDescription>
          </div>
          <CreateSessionModal />
        </CardHeader>
        <CardContent className="space-y-3">
          {isGuest && (
            <p className="text-xs text-muted-foreground">
              Guest sessions are temporary and all of their data is deleted
              immediately when you sign out.
            </p>
          )}
          <DiscordEventsList />
          <MySessionsList />
        </CardContent>
      </Card>

      <Card
        className="animate-in fade-in slide-in-from-bottom-3 [animation-delay:160ms] animation-duration-[500ms] fill-mode-[both] border border-border bg-card/90 lg:col-span-4"
        style={{
          boxShadow: cardShadow,
        }}
      >
        <CardHeader>
          <div>
            <CardTitle className="font-display text-xl font-medium">Joined sessions</CardTitle>
            <CardDescription className="mt-1.5">Rooms you joined as a reader.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {isGuest && (
            <p className="text-xs text-muted-foreground">
              Joined guest sessions are temporary and all of their data is
              deleted immediately when you sign out.
            </p>
          )}
          <JoinedSessionsList />
        </CardContent>
      </Card>
    </>
  );
}
