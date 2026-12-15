"use client";

import { useMutation, useQuery } from "convex/react";
import { Bell, BellRing, CheckCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { getInitials } from "@/lib/formatters";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type SessionNotificationsPopoverProps = {
  sessionId: Id<"sessions">;
  isHost: boolean;
  isParticipant: boolean;
  sessionAccessType: "public" | "passcode" | "private";
  isSessionEnded: boolean;
};

type AccessNotificationItem = {
  id: string;
  kind: "request" | "decision";
  requesterUserId?: string;
  title: string;
  description: string;
  createdAt: number;
  isRead: boolean;
};

function formatNotificationTime(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

export function SessionNotificationsPopover({
  sessionId,
  isHost,
  isParticipant,
  sessionAccessType,
  isSessionEnded,
}: SessionNotificationsPopoverProps) {
  const respondToJoinRequest = useMutation(
    api.sessions.respondToSessionJoinRequestServer
  );
  const pendingJoinRequests = useQuery(
    api.sessions.listPendingSessionJoinRequestsServer,
    isHost && sessionAccessType === "private" && !isSessionEnded
      ? { sessionId }
      : "skip"
  );

  const [respondingJoinRequestUserId, setRespondingJoinRequestUserId] = useState<
    string | null
  >(null);
  const [accessNotifications, setAccessNotifications] = useState<
    AccessNotificationItem[]
  >([]);
  const seenPendingRequestKeysRef = useRef<Set<string>>(new Set());
  const isPendingSnapshotInitializedRef = useRef(false);
  const {
    isSupported: isPushSupported,
    permission: pushPermission,
    isSubscribed: isPushSubscribed,
    isLoading: isPushLoading,
    error: pushError,
    subscribe: subscribeToPush,
    unsubscribe: unsubscribeFromPush,
  } = usePushNotifications();

  const canManageAccessRequests =
    isHost && sessionAccessType === "private" && !isSessionEnded;
  const canManagePush = isPushSupported && isParticipant && !isSessionEnded;

  const unreadNotificationCount = useMemo(
    () => accessNotifications.filter((item) => !item.isRead).length,
    [accessNotifications]
  );

  const badgeCount =
    unreadNotificationCount > 0
      ? unreadNotificationCount
      : pendingJoinRequests?.length ?? 0;

  useEffect(() => {
    if (!isHost || sessionAccessType !== "private" || isSessionEnded) {
      seenPendingRequestKeysRef.current = new Set();
      isPendingSnapshotInitializedRef.current = false;
      return;
    }

    if (pendingJoinRequests === undefined) {
      return;
    }

    const pendingKeys = new Set(
      pendingJoinRequests.map(
        (request) => `${request.requesterUserId}:${request.requestedAt}`
      )
    );

    if (!isPendingSnapshotInitializedRef.current) {
      seenPendingRequestKeysRef.current = pendingKeys;
      isPendingSnapshotInitializedRef.current = true;
      return;
    }

    for (const request of pendingJoinRequests) {
      const key = `${request.requesterUserId}:${request.requestedAt}`;
      if (seenPendingRequestKeysRef.current.has(key)) {
        continue;
      }

      toast("New access request", {
        description: `${request.requesterName} wants to join this private session.`,
      });

      setAccessNotifications((prev) => [
        {
          id: key,
          kind: "request",
          requesterUserId: request.requesterUserId,
          title: "New access request",
          description: `${request.requesterName} requested to join.`,
          createdAt: Date.now(),
          isRead: false,
        },
        ...prev,
      ]);
    }

    seenPendingRequestKeysRef.current = pendingKeys;
  }, [
    isHost,
    isSessionEnded,
    pendingJoinRequests,
    sessionAccessType,
  ]);

  async function handleRespondToJoinRequest(
    requesterUserId: string,
    decision: "approved" | "rejected"
  ) {
    const requesterName =
      pendingJoinRequests?.find(
        (request) => request.requesterUserId === requesterUserId
      )?.requesterName ?? "User";

    setRespondingJoinRequestUserId(requesterUserId);
    try {
      await respondToJoinRequest({
        sessionId,
        requesterUserId: requesterUserId as Id<"profiles">,
        decision,
      });

      setAccessNotifications((prev) => [
        {
          id: `decision:${requesterUserId}:${Date.now()}`,
          kind: "decision",
          requesterUserId,
          title:
            decision === "approved"
              ? "Access request approved"
              : "Access request rejected",
          description: `${requesterName} was ${
            decision === "approved" ? "approved" : "rejected"
          }.`,
          createdAt: Date.now(),
          isRead: false,
        },
        ...prev.map((item) =>
          item.requesterUserId === requesterUserId && item.kind === "request"
            ? { ...item, isRead: true }
            : item
        ),
      ]);

      toast.success(
        decision === "approved"
          ? `${requesterName} approved.`
          : `${requesterName} rejected.`
      );
    } finally {
      setRespondingJoinRequestUserId(null);
    }
  }

  if (!canManageAccessRequests && !canManagePush) {
    return null;
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={`relative shrink-0 rounded-full border ${
            isPushSubscribed || badgeCount > 0
              ? "border-indigo-400/50 bg-indigo-500/10 text-indigo-600 hover:bg-indigo-500/15 dark:border-indigo-400/35 dark:bg-indigo-400/15 dark:text-indigo-300"
              : "border-black/8 bg-white/70 text-muted-foreground hover:bg-white dark:border-white/12 dark:bg-white/10 dark:text-muted-foreground"
          }`}
          aria-label="Notifications"
        >
          {isPushSubscribed ? (
            <BellRing className="size-4" />
          ) : (
            <Bell className="size-4" />
          )}
          {badgeCount > 0 ? (
            <Badge className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-indigo-500 p-0 text-xs text-white hover:bg-indigo-500">
              {badgeCount > 9 ? "9+" : badgeCount}
            </Badge>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[22rem] space-y-3 border-white/30 bg-white/90 p-3 backdrop-blur-xl dark:border-white/12 dark:bg-[#0d1222]/90"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-foreground">Notification box</p>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setAccessNotifications((prev) =>
                  prev.map((item) => ({ ...item, isRead: true }))
                );
              }}
              disabled={accessNotifications.length === 0}
              className="h-6 px-2 text-xs"
            >
              <CheckCheck className="mr-1 size-3" />
              Read all
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setAccessNotifications([]);
              }}
              disabled={accessNotifications.length === 0}
              className="h-6 px-2 text-xs"
            >
              Clear
            </Button>
          </div>
        </div>

        {canManagePush ? (
          <div className="space-y-2 rounded-lg border border-white/30 bg-white/55 p-2.5 dark:border-white/10 dark:bg-white/4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-foreground">Turn alerts</p>
              <Badge
                variant="secondary"
                className={`rounded-full px-2 text-xs ${
                  isPushSubscribed
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : ""
                }`}
              >
                {pushPermission === "denied"
                  ? "Blocked"
                  : isPushSubscribed
                    ? "Active"
                    : "Off"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {pushPermission === "denied"
                ? "Browser notifications are blocked. Enable them in browser settings."
                : isPushSubscribed
                  ? "You will get notified when it is your turn."
                  : "Enable alerts to get a notification when your turn starts."}
            </p>
            {pushError && !isPushSubscribed ? (
              <p role="alert" className="text-xs text-destructive">
                {pushError}
              </p>
            ) : null}
            {pushPermission !== "denied" ? (
              <Button
                type="button"
                variant={isPushSubscribed ? "destructive" : "outline"}
                size="sm"
                onClick={() => {
                  void (isPushSubscribed ? unsubscribeFromPush() : subscribeToPush());
                }}
                disabled={isPushLoading}
                className="h-8 text-xs"
              >
                {isPushLoading
                  ? "..."
                  : isPushSubscribed
                    ? "Disable notifications"
                    : "Enable notifications"}
              </Button>
            ) : null}
          </div>
        ) : null}

        {canManageAccessRequests ? (
          <div className="space-y-2 rounded-lg border border-white/30 bg-white/55 p-2.5 dark:border-white/10 dark:bg-white/4">
            <p className="text-xs font-medium text-foreground">Access requests</p>
            {pendingJoinRequests === undefined ? (
              <p className="text-xs text-muted-foreground">Loading requests...</p>
            ) : pendingJoinRequests.length === 0 ? (
              <p className="text-xs text-muted-foreground">No pending requests.</p>
            ) : (
              <div className="max-h-40 space-y-2 overflow-y-auto pr-0.5">
                {pendingJoinRequests.map((request) => {
                  const isResponding =
                    respondingJoinRequestUserId === request.requesterUserId;
                  return (
                    <div
                      key={request.requesterUserId}
                      className="flex flex-col gap-2 rounded-lg border border-white/30 bg-white/55 p-2 dark:border-white/10 dark:bg-white/4 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="inline-flex items-center gap-2">
                        <Avatar className="size-6">
                          <AvatarImage src={request.requesterImage ?? undefined} />
                          <AvatarFallback className="text-xs">
                            {getInitials(request.requesterName)}
                          </AvatarFallback>
                        </Avatar>
                        <p className="truncate text-xs font-medium text-foreground">
                          {request.requesterName}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            void handleRespondToJoinRequest(
                              request.requesterUserId,
                              "approved"
                            );
                          }}
                          disabled={isResponding}
                          className="h-7 px-2.5 text-xs"
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            void handleRespondToJoinRequest(
                              request.requesterUserId,
                              "rejected"
                            );
                          }}
                          disabled={isResponding}
                          className="h-7 px-2.5 text-xs"
                        >
                          Reject
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        <div className="space-y-2 rounded-lg border border-white/30 bg-white/55 p-2.5 dark:border-white/10 dark:bg-white/4">
          <p className="text-xs font-medium text-foreground">Activity</p>
          {accessNotifications.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              New access request toasts will appear here.
            </p>
          ) : (
            <div className="max-h-32 space-y-1.5 overflow-y-auto pr-0.5">
              {accessNotifications.map((item) => (
                <div
                  key={item.id}
                  className="rounded-md border border-white/25 bg-white/60 px-2 py-1.5 dark:border-white/10 dark:bg-white/[0.05]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-medium text-foreground">
                      {item.title}
                    </p>
                    {!item.isRead ? (
                      <span className="size-1.5 shrink-0 rounded-full bg-indigo-500" />
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {item.description}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatNotificationTime(item.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
