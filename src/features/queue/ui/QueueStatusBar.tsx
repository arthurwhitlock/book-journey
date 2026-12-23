"use client";

import { Lock } from "lucide-react";
import { memo, useMemo, useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { PanelSection, PanelSectionHeader, PanelSectionTitle } from "@/components/ui/panel-section";
import { getInitials } from "@/lib/formatters";
import type { QueueItem } from "@/features/queue/types";

type QueueStatusBarProps = {
  queue: QueueItem[];
  viewerUserId?: string;
  isPasscodeProtected: boolean;
  canManageQueue?: boolean;
  onAdvance?: () => Promise<void>;
};

export const QueueStatusBar = memo(function QueueStatusBar({
  queue,
  viewerUserId,
  isPasscodeProtected,
  canManageQueue,
  onAdvance,
}: QueueStatusBarProps) {
  const [isAdvancing, setIsAdvancing] = useState(false);

  async function handleAdvance() {
    if (!onAdvance) return;
    setIsAdvancing(true);
    try {
      await onAdvance();
    } finally {
      setIsAdvancing(false);
    }
  }

  const { currentReader, nextReader, viewerQueueItem, totalInQueue, isViewerReading, viewerPlace } =
    useMemo(() => {
      const cr = queue.find((item) => item.status === "reading");
      // Turns go round in queue order, starting after whoever is reading now.
      const waiting = queue
        .filter((item) => item.status === "waiting" && !item.isSkipped)
        .sort((a, b) => a.position - b.position);
      const pivot = cr?.position ?? -1;
      const lineUp = [
        ...waiting.filter((item) => item.position > pivot),
        ...waiting.filter((item) => item.position <= pivot),
      ];
      const vqi = viewerUserId
        ? queue.find((item) => item.userId === viewerUserId)
        : undefined;
      const place = vqi ? lineUp.findIndex((item) => item.userId === vqi.userId) : -1;
      const total = queue.filter((item) => item.status !== "done").length;
      return {
        currentReader: cr,
        nextReader: lineUp[0],
        viewerQueueItem: vqi,
        totalInQueue: total,
        isViewerReading: vqi?.status === "reading",
        viewerPlace: place,
      };
    }, [queue, viewerUserId]);

  const placeText =
    viewerPlace < 0
      ? null
      : viewerPlace === 0
        ? "You're next."
        : `${viewerPlace} ${viewerPlace === 1 ? "reader" : "readers"} before you.`;

  const viewerNote =
    !isViewerReading && viewerQueueItem?.isSkipped ? (
      <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
        You&apos;re marked as skipped{viewerQueueItem.skipReason ? `: ${viewerQueueItem.skipReason}` : "."}
      </p>
    ) : !isViewerReading && viewerQueueItem?.status === "waiting" && placeText ? (
      <p className="mt-2 text-sm font-medium text-foreground">{placeText}</p>
    ) : null;

  if (!currentReader) {
    return (
      <PanelSection>
        <PanelSectionHeader>
          <PanelSectionTitle>Reading now</PanelSectionTitle>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            {totalInQueue} in queue
            {isPasscodeProtected ? <Lock className="size-3" aria-label="Protected" /> : null}
          </span>
        </PanelSectionHeader>
        <p className="text-sm text-muted-foreground">
          {totalInQueue > 0
            ? `No one is reading yet. ${totalInQueue} ${totalInQueue === 1 ? "reader is" : "readers are"} waiting.`
            : "No one is reading yet. Join the queue to start."}
        </p>
        {viewerNote}
        {canManageQueue && totalInQueue > 0 && onAdvance ? (
          <Button
            type="button"
            size="sm"
            onClick={() => void handleAdvance()}
            disabled={isAdvancing}
            className="mt-2.5 h-8 w-full text-xs"
          >
            {isAdvancing ? "Starting..." : "Start reading"}
          </Button>
        ) : null}
      </PanelSection>
    );
  }

  return (
    <PanelSection>
      <PanelSectionHeader>
        <PanelSectionTitle>{isViewerReading ? "Your turn" : "Reading now"}</PanelSectionTitle>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          {totalInQueue} in queue
          {isPasscodeProtected ? <Lock className="size-3" aria-label="Protected" /> : null}
        </span>
      </PanelSectionHeader>

      <div className="flex items-center gap-2.5">
        <div className="relative shrink-0">
          <Avatar className="size-9">
            <AvatarImage src={currentReader.image ?? undefined} alt={currentReader.name} />
            <AvatarFallback className="text-sm font-semibold">{getInitials(currentReader.name)}</AvatarFallback>
          </Avatar>
          <span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-emerald-500 ring-2 ring-card" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{currentReader.name}</p>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {isViewerReading ? "Read the highlighted part, then press Done reading." : "is reading aloud"}
          </p>
        </div>
      </div>

      {viewerNote}

      {nextReader || (canManageQueue && onAdvance) ? (
        <div className="mt-2.5 flex items-center gap-2">
          {nextReader ? (
            <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground">
              <span className="shrink-0">Next:</span>
              <Avatar size="sm" className="size-5 shrink-0">
                <AvatarImage src={nextReader.image ?? undefined} alt="" />
                <AvatarFallback className="text-[10px]">{getInitials(nextReader.name)}</AvatarFallback>
              </Avatar>
              <span className="truncate font-medium text-foreground/80">{nextReader.name}</span>
            </span>
          ) : (
            <span className="flex-1" />
          )}
          {canManageQueue && onAdvance ? (
            <Button
              type="button"
              size="sm"
              onClick={() => void handleAdvance()}
              disabled={isAdvancing}
              className="h-7 shrink-0 text-xs"
            >
              {isAdvancing ? "Moving on..." : "Next reader"}
            </Button>
          ) : null}
        </div>
      ) : null}
    </PanelSection>
  );
});
