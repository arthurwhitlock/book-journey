"use client";

import { memo, useEffect, useId, useState } from "react";
import {
  GripVertical,
  ListEnd,
  Plus,
  SkipForward,
  X,
} from "lucide-react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { PanelSection, PanelSectionHeader, PanelSectionTitle } from "@/components/ui/panel-section";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTimeAgo, getInitials } from "@/lib/formatters";
import type { ParticipantListItem } from "@/features/participants/types";
import type { QueueItem } from "@/features/queue/types";
import { userErrorMessage } from "@/lib/errorMessage";
import { canReadNext } from "../../../../convex/lib/turnOrder";

type QueueListProps = {
  queue: QueueItem[];
  isLoading: boolean;
  errorMessage: string | null;
  hideCompleted?: boolean;
  canManageQueue?: boolean;
  canReorder?: boolean;
  addableParticipants?: ParticipantListItem[];
  onRemove?: (userId: string) => void;
  onReorder?: (orderedUserIds: string[]) => void;
  onAddParticipant?: (userId: string) => Promise<void>;
  /** Host or moderator: skip this person's turn this round. */
  onSkipTurn?: (userId: string) => void;
  /** Host or moderator: move this person one place back. */
  onPostpone?: (userId: string) => void;
  /** False where the page listens for the hosts' keys itself. */
  shortcuts?: boolean;
};

/** Hosts can skip with Shift+S and move back with Shift+P. */
const SHORTCUT_HINT = "Shift+S skips, Shift+P moves back one place";

function isTypingIn(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(
    element &&
      (element.tagName === "INPUT" ||
        element.tagName === "TEXTAREA" ||
        element.tagName === "SELECT" ||
        element.isContentEditable),
  );
}

/**
 * Shift+S skips and Shift+P moves back the person whose row has focus, or the
 * one reading when no row has focus. Not while typing.
 */
export function useHostQueueShortcuts(
  queue: QueueItem[],
  onSkipTurn?: (userId: string) => void,
  onPostpone?: (userId: string) => void,
) {
  useEffect(() => {
    if (!onSkipTurn && !onPostpone) return;
    const onKey = (event: KeyboardEvent) => {
      if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (isTypingIn(event.target)) return;
      const action = event.code === "KeyS" ? onSkipTurn : event.code === "KeyP" ? onPostpone : undefined;
      if (!action) return;
      const focusedRow = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-queue-user]");
      const userId =
        focusedRow?.dataset.queueUser ?? queue.find((item) => item.status === "reading")?.userId;
      if (!userId) return;
      event.preventDefault();
      action(userId);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [queue, onSkipTurn, onPostpone]);
}

function streakTitle(streak: number, shields: number) {
  const base = `Read in ${streak} sessions of this group in a row`;
  if (shields <= 0) return base;
  return `${base}. ${shields} streak ${shields === 1 ? "shield" : "shields"}: missing a session uses one instead of ending the streak.`;
}

function joinedViaText(joinedVia: QueueItem["joinedVia"]) {
  if (joinedVia === "website") return "From website";
  if (joinedVia === "discord") return "From Discord";
  return null;
}

function SortableQueueItem({
  item,
  place,
  canManageQueue,
  canReorder,
  onRemove,
  onSkipTurn,
  onPostpone,
  canMoveBack = true,
}: {
  item: QueueItem;
  /** Where the item stands in the list as shown, from 1. */
  place: number;
  canManageQueue?: boolean;
  canReorder?: boolean;
  onRemove?: (userId: string) => void;
  onSkipTurn?: (userId: string) => void;
  onPostpone?: (userId: string) => void;
  /** False when nobody who can read stands after them. */
  canMoveBack?: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.userId });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 10 : undefined,
  };

  const waiting = item.status !== "reading" && item.status !== "done";
  const meta = [
    item.status === "reading" ? "Reading now" : item.status === "done" ? "Done" : formatTimeAgo(item.joinedAt),
    joinedViaText(item.joinedVia),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-queue-user={item.userId}
      className={`group/row flex items-center gap-2 rounded-md px-1.5 py-1.5 transition-colors ${
        item.status === "reading" ? "bg-primary/10" : "hover:bg-muted/60"
      } ${isDragging ? "bg-card shadow-lg ring-1 ring-border" : ""}`}
    >
      {canReorder && item.status === "reading" ? (
        // Whoever reads now stays on top; the space keeps the rows in line.
        <span aria-hidden="true" className="-mx-0.5 w-3.5 shrink-0" />
      ) : canReorder ? (
        <button
          type="button"
          aria-label={`Drag ${item.name} to reorder`}
          className="-mx-0.5 shrink-0 cursor-grab touch-none text-muted-foreground/40 transition-colors hover:text-muted-foreground active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-3.5" />
        </button>
      ) : null}
      <span className="w-4 shrink-0 text-center text-xs font-semibold tabular-nums text-muted-foreground">{place}</span>
      <Avatar className="size-7 shrink-0">
        <AvatarImage src={item.image ?? undefined} alt={item.name} />
        <AvatarFallback className="text-[11px]">{getInitials(item.name)}</AvatarFallback>
      </Avatar>
      {/* In a narrow list the name has a line to itself, and the buttons stand beside the status. */}
      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
        <p
          className={`col-span-2 col-start-1 row-start-1 truncate text-sm leading-tight text-foreground @min-[20rem]/queue:col-span-1 ${
            item.status === "reading" ? "font-semibold" : "font-medium"
          }`}
          title={item.name}
        >
          {item.name}
          {item.plus ? (
            <span
              className="ml-1.5 align-middle text-xs text-violet-600 dark:text-violet-400"
              title="Book Journey Plus member"
              aria-label="Plus member"
            >
              ✦
            </span>
          ) : null}
          {(item.streak ?? 0) >= 2 ? (
            <span
              className="ml-1.5 align-middle text-xs font-semibold tabular-nums text-orange-600 dark:text-orange-400"
              title={streakTitle(item.streak ?? 0, item.streakShields ?? 0)}
            >
              🔥 {item.streak}
              {(item.streakShields ?? 0) > 0 ? <span className="ml-1">🛡️{item.streakShields}</span> : null}
            </span>
          ) : null}
        </p>
        <p className="col-start-1 row-start-2 mt-1 truncate text-xs leading-tight text-muted-foreground" title={waiting ? `Queued ${meta}` : meta}>
          {/* A narrow list keeps the room for how long ago it was. */}
          {waiting ? <span className="hidden @min-[20rem]/queue:inline">Queued </span> : null}
          {item.status === "reading" ? <span className="text-emerald-600 dark:text-emerald-400">{meta}</span> : meta}
        </p>
        {item.isSkipped ? (
          <p className="col-span-2 col-start-1 row-start-3 mt-1 truncate text-xs leading-tight text-amber-700 @min-[20rem]/queue:col-span-1 dark:text-amber-400">
            {item.skipReason ? `Skipped: ${item.skipReason}` : "Skipped for now"}
          </p>
        ) : null}
        {canManageQueue ? (
          <div
            className={`col-start-2 row-start-2 flex items-center @min-[20rem]/queue:row-start-1 ${
              item.isSkipped ? "@min-[20rem]/queue:row-span-3" : "@min-[20rem]/queue:row-span-2"
            }`}
          >
            {onPostpone && item.status !== "done" ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                title={canMoveBack ? "Move back one place (Shift+P)" : "Nobody is waiting after them"}
                aria-label={`Move ${item.name} back one place`}
                disabled={!canMoveBack}
                className="size-7 rounded-md text-muted-foreground hover:text-foreground disabled:opacity-35"
                onClick={() => onPostpone(item.userId)}
              >
                <ListEnd className="size-3.5" />
              </Button>
            ) : null}
            {onSkipTurn && item.status !== "done" ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                title="Skip this turn (Shift+S)"
                aria-label={`Skip ${item.name}'s turn`}
                className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                onClick={() => onSkipTurn(item.userId)}
              >
                <SkipForward className="size-3.5" />
              </Button>
            ) : null}
            {onRemove ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                title="Remove from queue"
                aria-label={`Remove ${item.name} from the queue`}
                className="size-7 rounded-md text-muted-foreground hover:text-destructive"
                onClick={() => onRemove(item.userId)}
              >
                <X className="size-3.5" />
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export const QueueList = memo(function QueueList({
  queue,
  isLoading,
  errorMessage,
  hideCompleted = true,
  canManageQueue,
  canReorder,
  addableParticipants = [],
  onRemove,
  onReorder,
  onAddParticipant,
  onSkipTurn,
  onPostpone,
  shortcuts = true,
}: QueueListProps) {
  const hostShortcuts = canManageQueue && (onSkipTurn || onPostpone);
  const dragId = useId();
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [isAddPopoverOpen, setIsAddPopoverOpen] = useState(false);
  const [selectedParticipantUserId, setSelectedParticipantUserId] = useState("");
  const [isAddingParticipant, setIsAddingParticipant] = useState(false);
  const [addParticipantError, setAddParticipantError] = useState<string | null>(null);
  const visibleQueue = hideCompleted
    ? queue.filter((item) => item.status !== "done")
    : queue;
  const hiddenQueue = hideCompleted
    ? queue.filter((item) => item.status === "done")
    : [];

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );

  const displayQueue = items ?? visibleQueue;
  useHostQueueShortcuts(
    visibleQueue,
    hostShortcuts && shortcuts ? onSkipTurn : undefined,
    hostShortcuts && shortcuts ? onPostpone : undefined,
  );
  const canAddParticipant = Boolean(canManageQueue && onAddParticipant);
  const hasAddableParticipants = addableParticipants.length > 0;

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;

    if (!over || active.id === over.id) {
      setItems(null);
      return;
    }

    const oldIndex = visibleQueue.findIndex((item) => item.userId === active.id);
    const newIndex = visibleQueue.findIndex((item) => item.userId === over.id);

    if (oldIndex === -1 || newIndex === -1) {
      setItems(null);
      return;
    }

    const moved = arrayMove(visibleQueue, oldIndex, newIndex);
    // Whoever reads now stays on top: the turn goes down the list from there.
    const reordered = [
      ...moved.filter((item) => item.status === "reading"),
      ...moved.filter((item) => item.status !== "reading"),
    ];
    setItems(reordered);
    onReorder?.([
      ...reordered.map((item) => item.userId),
      ...hiddenQueue.map((item) => item.userId),
    ]);

    // Reset optimistic state after a short delay
    setTimeout(() => setItems(null), 500);
  }

  async function handleAddParticipant() {
    if (!selectedParticipantUserId || !onAddParticipant) {
      setAddParticipantError("Select a participant first.");
      return;
    }

    setIsAddingParticipant(true);
    setAddParticipantError(null);
    try {
      await onAddParticipant(selectedParticipantUserId);
      setSelectedParticipantUserId("");
      setIsAddPopoverOpen(false);
    } catch (error) {
      setAddParticipantError(
        userErrorMessage(error, "Failed to add participant to queue."),
      );
    } finally {
      setIsAddingParticipant(false);
    }
  }

  if (isLoading) {
    return (
      <PanelSection>
        <PanelSectionHeader>
          <PanelSectionTitle>Turn order</PanelSectionTitle>
        </PanelSectionHeader>
        <div className="space-y-2">
          <Skeleton className="h-9 rounded-md" />
          <Skeleton className="h-9 rounded-md" />
          <Skeleton className="h-9 rounded-md" />
        </div>
      </PanelSection>
    );
  }

  if (errorMessage) {
    return (
      <PanelSection>
        <PanelSectionHeader>
          <PanelSectionTitle>Turn order</PanelSectionTitle>
        </PanelSectionHeader>
        <div className="space-y-2">
          <p className="text-sm text-red-500">{errorMessage}</p>
        </div>
      </PanelSection>
    );
  }

  if (queue.length === 0) {
    return (
      <PanelSection>
        <PanelSectionHeader>
          <PanelSectionTitle>Turn order</PanelSectionTitle>
        </PanelSectionHeader>
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">No one in queue yet.</p>
        </div>
      </PanelSection>
    );
  }

  if (displayQueue.length === 0) {
    return (
      <PanelSection>
        <PanelSectionHeader>
          <div className="flex w-full items-center justify-between gap-2">
            <PanelSectionTitle>Turn order</PanelSectionTitle>
            <div className="flex items-center gap-2">
              {canAddParticipant ? (
                <Popover open={isAddPopoverOpen} onOpenChange={setIsAddPopoverOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-7 rounded-md" aria-label="Add someone to the queue"
                    >
                      <Plus className="size-3.5" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="end"
                    className="w-72 space-y-3 p-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-foreground">
                        Add participant to queue
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Pick someone already in the room.
                      </p>
                    </div>
                    {hasAddableParticipants ? (
                      <>
                        <Select
                          value={selectedParticipantUserId}
                          onValueChange={setSelectedParticipantUserId}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select participant" />
                          </SelectTrigger>
                          <SelectContent>
                            {addableParticipants.map((participant) => (
                              <SelectItem
                                key={participant.userId}
                                value={participant.userId}
                              >
                                {participant.name}
                                {participant.role === "host"
                                  ? " (Host)"
                                  : participant.role === "moderator"
                                    ? " (Mod)"
                                    : ""}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          onClick={() => {
                            void handleAddParticipant();
                          }}
                          disabled={isAddingParticipant}
                          className="w-full"
                        >
                          {isAddingParticipant ? "Adding..." : "Add to queue"}
                        </Button>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Every participant is already in queue.
                      </p>
                    )}
                    {addParticipantError ? (
                      <p className="text-xs text-red-500">{addParticipantError}</p>
                    ) : null}
                  </PopoverContent>
                </Popover>
              ) : null}
            </div>
          </div>
        </PanelSectionHeader>
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            No active readers or waiting turns right now.
          </p>
        </div>
      </PanelSection>
    );
  }

  const queueContent = (
    <div className="@container/queue -mx-1.5 space-y-0.5">
      {displayQueue.map((item, index) => (
        <SortableQueueItem
          key={item.userId}
          item={item}
          place={index + 1}
          canManageQueue={canManageQueue}
          canReorder={canReorder}
          onRemove={onRemove}
          onSkipTurn={onSkipTurn}
          onPostpone={onPostpone}
          canMoveBack={displayQueue.slice(index + 1).some(canReadNext)}
        />
      ))}
      {hostShortcuts ? (
        <p className="px-1.5 pt-1.5 text-[11px] text-muted-foreground/70">{SHORTCUT_HINT}</p>
      ) : null}
    </div>
  );

  return (
    <PanelSection>
      <PanelSectionHeader>
        <div className="flex w-full items-center justify-between gap-2">
          <PanelSectionTitle>Turn order</PanelSectionTitle>
          <div className="flex items-center gap-2">
            {canAddParticipant ? (
              <Popover open={isAddPopoverOpen} onOpenChange={setIsAddPopoverOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-7 rounded-md" aria-label="Add someone to the queue"
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="w-72 space-y-3 p-3"
                >
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      Add participant to queue
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Pick someone already in the room.
                    </p>
                  </div>
                  {hasAddableParticipants ? (
                    <>
                      <Select
                        value={selectedParticipantUserId}
                        onValueChange={setSelectedParticipantUserId}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select participant" />
                        </SelectTrigger>
                        <SelectContent>
                          {addableParticipants.map((participant) => (
                            <SelectItem
                              key={participant.userId}
                              value={participant.userId}
                            >
                              {participant.name}
                              {participant.role === "host"
                                ? " (Host)"
                                : participant.role === "moderator"
                                  ? " (Mod)"
                                  : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        onClick={() => {
                          void handleAddParticipant();
                        }}
                        disabled={isAddingParticipant}
                        className="w-full"
                      >
                        {isAddingParticipant ? "Adding..." : "Add to queue"}
                      </Button>
                    </>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Every participant is already in queue.
                    </p>
                  )}
                  {addParticipantError ? (
                    <p className="text-xs text-red-500">{addParticipantError}</p>
                  ) : null}
                </PopoverContent>
              </Popover>
            ) : null}
          </div>
        </div>
      </PanelSectionHeader>
      <div className="space-y-2">
        {canReorder && onReorder ? (
          <DndContext
            // Its own ids count up on the server and wouldn't match the browser's.
            id={dragId}
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={displayQueue.map((item) => item.userId)}
              strategy={verticalListSortingStrategy}
            >
              {queueContent}
            </SortableContext>
          </DndContext>
        ) : (
          queueContent
        )}
      </div>
    </PanelSection>
  );
});
