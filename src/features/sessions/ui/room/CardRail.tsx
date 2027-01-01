"use client";

import { ListEnd, Shield, SkipForward, X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";

import { NameCard } from "@/components/table/NameCard";
import styles from "@/components/table/room.module.css";
import table from "@/components/table/table.module.css";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ParticipantListItem } from "@/features/participants/types";
import type { QueueItem } from "@/features/queue/types";
import { useHostQueueShortcuts } from "@/features/queue/ui/QueueList";
import { seatCards } from "@/features/sessions/lib/seats";
import { useCopied } from "@/hooks/useCopied";
import { canReadNext } from "../../../../../convex/lib/turnOrder";

/** What hosts and moderators can do with someone's card. */
export type CardActions = {
  onSkipTurn: (userId: string) => void;
  onPostpone: (userId: string) => void;
  onRemove: (userId: string) => void;
  /** Hosts only. */
  onSetRole?: (userId: string, role: "moderator" | "reader") => void;
};

/** The people at the table as cards, in the order they read, with the one main button beside them. */
export function CardRail({
  queue,
  participants,
  viewerUserId,
  actions,
  isEnded,
  inviteLink,
  onShowPeople,
  children,
}: {
  queue: QueueItem[];
  participants: ParticipantListItem[];
  viewerUserId?: string | null;
  /** Left out for guests and ended sessions, whose cards are only to look at. */
  actions?: CardActions;
  isEnded: boolean;
  inviteLink: string | null;
  onShowPeople: () => void;
  children: ReactNode;
}) {
  useHostQueueShortcuts(queue, actions?.onSkipTurn, actions?.onPostpone);
  const cards = seatCards(queue, viewerUserId);
  const listening = participants.filter(({ userId }) => !cards.some(({ item }) => item.userId === userId)).length;
  const readerId = cards.find((card) => card.isReading)?.item.userId;
  const seatsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A new turn starts at the front of the row, also for someone who had looked further along it.
    seatsRef.current?.scrollTo({ left: 0, behavior: "smooth" });
  }, [readerId]);

  return (
    <div className={styles.rail}>
      <div ref={seatsRef} className={styles.seats} data-tour="session-queue">
        {cards.map(({ item, status, isReading }, index) => {
          if (isEnded) return <NameCard key={item.userId} name={item.name} status="" />;
          if (!actions) return <NameCard key={item.userId} name={item.name} status={status} on={isReading} />;
          const role = participants.find(({ userId }) => userId === item.userId)?.role;
          return (
            <DropdownMenu key={item.userId}>
              <DropdownMenuTrigger asChild>
                <NameCard
                  as="button"
                  name={item.name}
                  status={status}
                  on={isReading}
                  data-queue-user={item.userId}
                  title={`What to do with ${item.name}'s card`}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-60">
                <DropdownMenuLabel>{item.name}</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => actions.onSkipTurn(item.userId)}>
                  <SkipForward aria-hidden="true" />
                  Skip this turn
                  <DropdownMenuShortcut>⇧S</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!cards.slice(index + 1).some((card) => canReadNext(card.item))}
                  onSelect={() => actions.onPostpone(item.userId)}
                >
                  <ListEnd aria-hidden="true" />
                  Move back one place
                  <DropdownMenuShortcut>⇧P</DropdownMenuShortcut>
                </DropdownMenuItem>
                {actions.onSetRole && (role === "reader" || role === "moderator") ? (
                  <DropdownMenuItem
                    onSelect={() => actions.onSetRole?.(item.userId, role === "reader" ? "moderator" : "reader")}
                  >
                    <Shield aria-hidden="true" />
                    {role === "reader" ? "Share host tools" : "Take host tools back"}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => actions.onRemove(item.userId)}>
                  <X aria-hidden="true" />
                  Take off the list
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })}
        {inviteLink ? <InviteCard link={inviteLink} /> : null}
        {listening > 0 && !isEnded ? (
          <button type="button" className={styles.listening} onClick={onShowPeople}>
            {listening} {listening === 1 ? "person is" : "people are"} listening
          </button>
        ) : null}
      </div>
      <div className={styles.go} data-tour="session-actions">
        {children}
      </div>
    </div>
  );
}

/** A card with no name on it yet: a press copies the link for whoever should sit here. */
function InviteCard({ link }: { link: string }) {
  const { copied, failed, copy } = useCopied();
  return (
    <button type="button" className={`${table.card} ${table.blank}`} onClick={() => void copy(link)}>
      <b>{copied ? "Copied" : "Free seat"}</b>
      <span aria-live="polite" className={failed ? "break-all" : undefined}>
        {failed ? link : copied ? "Send it to a friend" : "Copy the invite link"}
      </span>
    </button>
  );
}
