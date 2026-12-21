"use client";

import { Crown } from "lucide-react";
import { memo, useMemo } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getInitials } from "@/lib/formatters";
import type { ParticipantListItem } from "@/features/participants/types";
import type { QueueItem } from "@/features/queue/types";

type Presence = {
  userId: string;
  name: string;
  image?: string;
  isHost: boolean;
  state: "reading" | "queued" | "skipped" | "listening";
  /** Place in the turn order, counted from the reader, for people waiting. */
  place?: number;
};

const STATE_TEXT: Record<Presence["state"], string> = {
  reading: "Reading now",
  queued: "In the queue",
  skipped: "Skipped for now",
  listening: "Listening",
};

/**
 * Who is in the room, as a slim column beside the book: the reader first, then
 * the turn order, then everyone listening. Flat on purpose, so it reads at a glance
 * over the 3D room without taking space from the text.
 */
export const RoomPresenceStrip = memo(function RoomPresenceStrip({
  participants,
  queue,
  viewerUserId,
  bare = false,
  onPersonClick,
}: {
  participants: ParticipantListItem[];
  queue: QueueItem[];
  viewerUserId?: string | null;
  /** Inside another frame (the closed sidebar): no border or background of its own. */
  bare?: boolean;
  /** Pressing a person; the closed sidebar opens the panel where they are listed. */
  onPersonClick?: (person: { userId: string; state: Presence["state"] }) => void;
}) {
  const people = useMemo<Presence[]>(() => {
    const reader = queue.find((item) => item.status === "reading");
    const waiting = queue
      .filter((item) => item.status === "waiting" && !item.isAway)
      .sort((a, b) => a.position - b.position);
    const pivot = reader?.position ?? -1;
    const lineUp = [...waiting.filter((i) => i.position > pivot), ...waiting.filter((i) => i.position <= pivot)];
    const roles = new Map(participants.map((p) => [p.userId, p]));
    const seen = new Set<string>();
    const out: Presence[] = [];
    const push = (p: Presence) => {
      if (seen.has(p.userId)) return;
      seen.add(p.userId);
      out.push(p);
    };
    if (reader) {
      push({
        userId: reader.userId,
        name: reader.name,
        image: reader.image,
        isHost: roles.get(reader.userId)?.role === "host",
        state: "reading",
      });
    }
    let place = 1;
    for (const item of lineUp) {
      push({
        userId: item.userId,
        name: item.name,
        image: item.image,
        isHost: roles.get(item.userId)?.role === "host",
        state: item.isSkipped ? "skipped" : "queued",
        place: item.isSkipped ? undefined : place,
      });
      if (!item.isSkipped) place += 1;
    }
    for (const p of participants) {
      push({ userId: p.userId, name: p.name, image: p.image, isHost: p.role === "host", state: "listening" });
    }
    return out;
  }, [participants, queue]);

  if (people.length === 0) return null;

  return (
    <TooltipProvider delayDuration={150}>
      <nav
        aria-label="People in the room"
        className={`flex h-full min-h-0 flex-col items-center gap-1 overflow-y-auto overscroll-contain py-2 [scrollbar-width:none] ${
          bare ? "" : "rounded-md border border-border bg-card/80 backdrop-blur-sm"
        }`}
      >
        <span className="mb-0.5 text-[10px] font-semibold tabular-nums text-muted-foreground" title="People in the room">
          {people.length}
        </span>
        {people.map((person) => {
          const label = `${person.name}${person.userId === viewerUserId ? " (you)" : ""}: ${
            person.place ? `${STATE_TEXT[person.state]}, #${person.place}` : STATE_TEXT[person.state]
          }`;
          return (
            <Tooltip key={person.userId}>
              <TooltipTrigger asChild>
                <div
                  tabIndex={0}
                  aria-label={label}
                  role={onPersonClick ? "button" : undefined}
                  onClick={onPersonClick ? () => onPersonClick(person) : undefined}
                  onKeyDown={
                    onPersonClick
                      ? (event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onPersonClick(person);
                          }
                        }
                      : undefined
                  }
                  className={`group/person flex ${onPersonClick ? "cursor-pointer hover:bg-muted/70" : ""} w-12 shrink-0 flex-col items-center gap-0.5 rounded-md px-0.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    person.state === "listening" || person.state === "skipped" ? "opacity-60" : ""
                  }`}
                >
                  <span className="relative">
                    <Avatar
                      className={`size-8 ${
                        person.state === "reading"
                          ? "ring-2 ring-emerald-500 ring-offset-1 ring-offset-card"
                          : person.userId === viewerUserId
                            ? "ring-1 ring-primary/60"
                            : ""
                      }`}
                    >
                      <AvatarImage src={person.image ?? undefined} alt="" />
                      <AvatarFallback className="text-[11px]">{getInitials(person.name)}</AvatarFallback>
                    </Avatar>
                    {person.place ? (
                      <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-foreground text-[9px] font-bold tabular-nums text-background">
                        {person.place}
                      </span>
                    ) : null}
                    {person.isHost ? (
                      <Crown
                        aria-hidden
                        className="absolute -bottom-1 -right-1 size-3.5 rounded-full bg-card p-0.5 text-amber-500"
                      />
                    ) : null}
                  </span>
                  <span
                    className={`w-full truncate text-center text-[10px] leading-tight ${
                      person.state === "reading" ? "font-semibold text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                    }`}
                  >
                    {person.userId === viewerUserId ? "You" : person.name.split(/\s+/)[0]}
                  </span>
                </div>
              </TooltipTrigger>
              <TooltipContent side="left">{label}</TooltipContent>
            </Tooltip>
          );
        })}
      </nav>
    </TooltipProvider>
  );
});
