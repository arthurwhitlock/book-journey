"use client";

import { useMutation, useQuery } from "convex/react";
import { CalendarDays, Users, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { CreateSessionModal } from "./CreateSessionModal";

type ListedEvent = {
  id: Id<"discordEvents">;
  guildName: string;
  name: string;
  description: string | null;
  startsAt: number;
  interested: number;
};

const when = (at: number) =>
  new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    .format(new Date(at));

/**
 * Reading events you created in Discord, found by the Aura bot, each with one
 * press to open a session for it. Only you see your own events here.
 */
export function DiscordEventsList() {
  const events = useQuery(api.discordEvents.listMineServer);
  const dismiss = useMutation(api.discordEvents.dismissServer);
  const [picked, setPicked] = useState<ListedEvent | null>(null);

  if (!events || events.length === 0) return null;

  return (
    <div className="space-y-2">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">From your Discord events</p>
      <ul className="space-y-2">
        {events.map((event) => (
          <li
            key={event.id}
            className="flex flex-col gap-3 rounded-md border border-border bg-background/40 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{event.name}</p>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <CalendarDays className="size-3.5" aria-hidden="true" /> {when(event.startsAt)}
                </span>
                {event.guildName ? <span>{event.guildName}</span> : null}
                <span className="inline-flex items-center gap-1">
                  <Users className="size-3.5" aria-hidden="true" /> {event.interested} interested
                </span>
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">Want to open a session for it?</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button type="button" size="sm" onClick={() => setPicked(event)}>
                Open a session
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={`Hide ${event.name}`}
                onClick={() => void dismiss({ id: event.id })}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <CreateSessionModal
        hideTrigger
        open={picked !== null}
        onOpenChange={(open) => {
          if (!open) setPicked(null);
        }}
        fromEvent={picked ? { id: picked.id, name: picked.name, description: picked.description } : null}
      />
    </div>
  );
}
