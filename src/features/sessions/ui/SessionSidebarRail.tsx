"use client";

import { PanelRightOpen } from "lucide-react";
import { forwardRef, useMemo } from "react";

import { RoomPresenceStrip } from "@/features/participants/ui/RoomPresenceStrip";
import type { ParticipantListItem } from "@/features/participants/types";
import type { QueueItem } from "@/features/queue/types";

export const SIDEBAR_SHORTCUT_HINT = "Shift+Q";

type SessionSidebarRailProps = {
  participants: ParticipantListItem[];
  queue: QueueItem[];
  viewerUserId?: string | null;
  activeQueueCount: number;
  /** Open the sidebar, on the tab that fits what was pressed. */
  onOpen: (panel?: "queue" | "people") => void;
};

/**
 * The session sidebar when it is closed: a slim column with the people in the
 * room and a handle to open it again. It keeps the turn order and "your turn"
 * in sight, so closing the sidebar never hides whose turn it is.
 */
export const SessionSidebarRail = forwardRef<HTMLButtonElement, SessionSidebarRailProps>(
  function SessionSidebarRail({ participants, queue, viewerUserId, activeQueueCount, onOpen }, ref) {
    const viewerTurn = useMemo(() => {
      if (!viewerUserId) return null;
      const reader = queue.find((item) => item.status === "reading");
      if (reader?.userId === viewerUserId) return "reading" as const;
      const waiting = queue
        .filter((item) => item.status === "waiting" && !item.isSkipped && !item.isAway)
        .sort((a, b) => a.position - b.position);
      const pivot = reader?.position ?? -1;
      const next = waiting.find((item) => item.position > pivot) ?? waiting[0];
      return next?.userId === viewerUserId ? ("next" as const) : null;
    }, [queue, viewerUserId]);

    const openLabel = `Open the session sidebar (${SIDEBAR_SHORTCUT_HINT})${
      viewerTurn === "reading" ? ", it's your turn" : viewerTurn === "next" ? ", you're next" : ""
    }`;

    return (
      <div className="flex min-h-0 flex-row items-center gap-2 rounded-md border border-border bg-card/92 p-1.5 shadow-sm backdrop-blur-sm animate-in fade-in duration-300 lg:h-full lg:flex-col lg:gap-1 lg:p-1">
        <button
          ref={ref}
          type="button"
          onClick={() => onOpen("queue")}
          aria-label={openLabel}
          title={openLabel}
          className="flex flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring lg:w-full lg:flex-none lg:flex-col lg:gap-1 lg:px-1"
        >
          <PanelRightOpen className="size-4 shrink-0" />
          <span className="lg:hidden">Show queue and session</span>
          {activeQueueCount > 0 ? (
            <span className="rounded-sm bg-primary/15 px-1.5 text-[11px] font-medium tabular-nums text-foreground">
              {activeQueueCount}
            </span>
          ) : null}
          {viewerTurn ? (
            <span
              className={`ml-auto rounded-sm px-1.5 py-0.5 text-[10px] font-semibold leading-none lg:ml-0 ${
                viewerTurn === "reading"
                  ? "bg-emerald-500/15 text-emerald-700 motion-safe:animate-pulse dark:text-emerald-300"
                  : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
              }`}
            >
              {viewerTurn === "reading" ? "Your turn" : "Next"}
            </span>
          ) : null}
        </button>
        <span aria-hidden className="hidden h-px w-8 shrink-0 bg-border lg:block" />
        <div className="hidden min-h-0 w-full flex-1 lg:block">
          <RoomPresenceStrip
            bare
            participants={participants}
            queue={queue}
            viewerUserId={viewerUserId}
            onPersonClick={(person) => onOpen(person.state === "listening" ? "people" : "queue")}
          />
        </div>
      </div>
    );
  },
);
