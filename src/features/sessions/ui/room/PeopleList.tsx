"use client";

import { MoreHorizontal } from "lucide-react";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ParticipantListItem } from "@/features/participants/types";
import type { QueueItem } from "@/features/queue/types";
import { formatTimeAgo, getInitials } from "@/lib/formatters";

const ROLES = { host: "Host", moderator: "Shares the host tools", reader: null } as const;

/** Everyone in the room, also those who only listen. */
export function PeopleList({
  participants,
  viewerUserId,
  queue,
  isHost,
  onGiveTurn,
  onSetRole,
  onKick,
}: {
  participants: ParticipantListItem[];
  viewerUserId?: string;
  /** Everyone with a place in the turn order, also those who have read. */
  queue: QueueItem[];
  isHost: boolean;
  /** Hosts and moderators of an open room. */
  onGiveTurn?: (userId: string) => void;
  onSetRole: (userId: string, role: "moderator" | "reader") => void;
  onKick?: (userId: string) => void;
}) {
  const [leaving, setLeaving] = useState<ParticipantListItem | null>(null);

  return (
    <>
      <ul>
        {participants.map((person) => {
          const { userId, name, role } = person;
          const place = queue.find((item) => item.userId === userId);
          const canGiveTurn = onGiveTurn && !place;
          // A moderator has no say over the host or another moderator.
          const canManage = Boolean(onKick) && userId !== viewerUserId && role !== "host" && (isHost || role === "reader");
          return (
            <li key={userId} className="flex items-center gap-3 py-2">
              <Avatar className="size-8">
                <AvatarImage src={person.image ?? undefined} alt="" />
                <AvatarFallback className="text-xs">{getInitials(name)}</AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate">
                  {name}
                  {userId === viewerUserId ? " (you)" : null}
                </span>
                <span className="block text-[13px] text-muted-foreground">
                  {[ROLES[role], place ? (place.status === "done" ? "Has read" : null) : "Listening", `joined ${formatTimeAgo(person.joinedAt)}`]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {canGiveTurn || canManage ? (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label={`What to do for ${name}`}
                    className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-accent"
                  >
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    {canGiveTurn ? (
                      <DropdownMenuItem onSelect={() => onGiveTurn(userId)}>Give a turn</DropdownMenuItem>
                    ) : null}
                    {canManage && isHost ? (
                      <DropdownMenuItem onSelect={() => onSetRole(userId, role === "reader" ? "moderator" : "reader")}>
                        {role === "reader" ? "Share host tools" : "Take host tools back"}
                      </DropdownMenuItem>
                    ) : null}
                    {canManage ? (
                      <>
                        {canGiveTurn || isHost ? <DropdownMenuSeparator /> : null}
                        <DropdownMenuItem variant="destructive" onSelect={() => setLeaving(person)}>
                          Remove from the room
                        </DropdownMenuItem>
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </li>
          );
        })}
      </ul>
      <AlertDialog open={leaving !== null} onOpenChange={(open) => (open ? undefined : setLeaving(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {leaving?.name} from the room?</AlertDialogTitle>
            <AlertDialogDescription>
              They leave the room and the reading queue. They can come back with the invite link.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (leaving) onKick?.(leaving.userId);
              }}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
