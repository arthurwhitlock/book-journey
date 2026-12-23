"use client";

import { BookOpen, Crown, Headphones } from "lucide-react";
import { memo, type ReactNode, useMemo } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getInitials } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { ParticipantListItem } from "@/features/participants/types";
import type { QueueItem } from "@/features/queue/types";
import { inTurnOrder } from "../../../../convex/lib/turnOrder";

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

type PersonClick = (person: { userId: string; state: Presence["state"] }) => void;

/** One group in the column, with its own box so the two never read as one list. */
function Group({
  label,
  icon,
  count,
  className,
  headingClassName,
  children,
}: {
  label: string;
  icon: ReactNode;
  count: number;
  className: string;
  headingClassName: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={`${label}: ${count}`} className={cn("w-full shrink-0 rounded-md border p-1", className)}>
      <h3
        className={cn(
          "flex flex-col items-center gap-0.5 pb-1 pt-0.5 text-[11px] font-semibold leading-none @min-[8rem]:flex-row @min-[8rem]:gap-1.5 @min-[8rem]:px-1 @min-[8rem]:text-xs",
          headingClassName,
        )}
      >
        <span className="flex items-center gap-1 tabular-nums [&_svg]:size-3.5 @min-[8rem]:contents">
          {icon}
          <span className="@min-[8rem]:order-last @min-[8rem]:ml-auto">{count}</span>
        </span>
        {label}
      </h3>
      <div className="flex flex-col items-center gap-0.5 @min-[8rem]:items-stretch">{children}</div>
    </section>
  );
}

function Person({
  person,
  isViewer,
  onPersonClick,
}: {
  person: Presence;
  isViewer: boolean;
  onPersonClick?: PersonClick;
}) {
  const state = person.place ? `${STATE_TEXT[person.state]}, #${person.place}` : STATE_TEXT[person.state];
  const label = `${person.name}${isViewer ? " (you)" : ""}: ${state}`;
  const isReading = person.state === "reading";
  return (
    <Tooltip>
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
          className={cn(
            "flex w-full min-w-0 shrink-0 flex-col items-center gap-0.5 rounded-md px-0.5 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring @min-[8rem]:flex-row @min-[8rem]:gap-2 @min-[8rem]:px-1",
            onPersonClick && "cursor-pointer hover:bg-foreground/10",
            person.state === "skipped" && "opacity-60",
          )}
        >
          <span className="relative shrink-0">
            <Avatar
              className={cn(
                person.state === "listening" ? "size-7" : "size-8",
                isReading
                  ? "ring-2 ring-emerald-500 ring-offset-1 ring-offset-card"
                  : isViewer
                    ? "ring-1 ring-primary/60"
                    : "ring-1 ring-foreground/25",
              )}
            >
              <AvatarImage src={person.image ?? undefined} alt="" />
              <AvatarFallback className="text-[11px]">{getInitials(person.name)}</AvatarFallback>
            </Avatar>
            {person.place || isReading ? (
              <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-foreground text-[9px] font-bold tabular-nums text-background">
                {isReading ? <BookOpen aria-hidden className="size-2.5" /> : person.place}
              </span>
            ) : null}
            {person.isHost ? (
              <Crown
                aria-hidden
                className="absolute -bottom-1 -right-1 size-3.5 rounded-full bg-card p-0.5 text-amber-500"
              />
            ) : null}
          </span>
          <span className="w-full min-w-0 text-center text-[10px] leading-tight @min-[8rem]:text-left @min-[8rem]:text-xs">
            <span
              className={cn(
                "block truncate",
                isReading ? "font-semibold text-emerald-700 dark:text-emerald-300" : "text-foreground/85",
              )}
            >
              <span className="@min-[8rem]:hidden">{person.name.split(/\s+/)[0]}</span>
              <span className="hidden @min-[8rem]:inline">{person.name}</span>
            </span>
            {/* Under the name, not instead of it: on a shared screen "You" names nobody. */}
            {isViewer ? <span className="block text-[9px] leading-none text-muted-foreground">(you)</span> : null}
          </span>
        </div>
      </TooltipTrigger>
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Who is in the room, as a column beside the book: the people reading, in turn order, and
 * below them the people listening. Names stand beside the pictures once the column is wide
 * enough. Flat on purpose, so it reads at a glance over the 3D room.
 */
export const RoomPresenceStrip = memo(function RoomPresenceStrip({
  participants,
  queue,
  viewerUserId,
  onPersonClick,
}: {
  participants: ParticipantListItem[];
  queue: QueueItem[];
  viewerUserId?: string | null;
  /** Pressing a person; the closed sidebar opens the panel where they are listed. */
  onPersonClick?: PersonClick;
}) {
  const people = useMemo<Presence[]>(() => {
    const reader = queue.find((item) => item.status === "reading");
    const lineUp = inTurnOrder(queue).filter((item) => item.status === "waiting" && !item.isAway);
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
  const readers = people.filter((person) => person.state !== "listening");
  const listeners = people.filter((person) => person.state === "listening");
  const row = (person: Presence) => (
    <Person
      key={person.userId}
      person={person}
      isViewer={person.userId === viewerUserId}
      onPersonClick={onPersonClick}
    />
  );

  return (
    <TooltipProvider delayDuration={150}>
      <nav
        aria-label="People in the room"
        className="@container flex h-full min-h-0 flex-col items-center gap-2 overflow-y-auto overscroll-contain py-1 [scrollbar-width:none]"
      >
        <Group
          label="Readers"
          icon={<BookOpen aria-hidden />}
          count={readers.length}
          className="border-emerald-600/35 bg-emerald-500/10 dark:border-emerald-400/35"
          headingClassName="text-emerald-800 dark:text-emerald-300"
        >
          {readers.length > 0 ? (
            readers.map(row)
          ) : (
            <p className="px-0.5 pb-1 text-center text-[10px] leading-tight text-muted-foreground">Nobody yet</p>
          )}
        </Group>
        {listeners.length > 0 ? (
          <Group
            label="Listeners"
            icon={<Headphones aria-hidden />}
            count={listeners.length}
            className="border-dashed border-foreground/25 bg-foreground/5"
            headingClassName="text-muted-foreground"
          >
            {listeners.map(row)}
          </Group>
        ) : null}
      </nav>
    </TooltipProvider>
  );
});
