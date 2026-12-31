"use client";

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CircleHelp, Clock3 } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { SessionNotificationsPopover } from "./SessionNotificationsPopover";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { SESSION_IDLE_TEXT } from "../../../../convex/lib/idleTime";
import { userErrorMessage } from "@/lib/errorMessage";

type SessionTopBarProps = {
  sessionId: Id<"sessions">;
  isHost: boolean;
  isParticipant: boolean;
  sessionAccessType: "public" | "passcode" | "private";
  isSessionEnded: boolean;
  createdAt: number;
  endedAt?: number;
  cardShadow?: string;
  /** Starts the tour of the session page. */
  onShowTour?: () => void;
};

function formatStartedAt(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

function formatElapsed(ms: number) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }

  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }

  return `${seconds}s`;
}

export function SessionTopBar({
  sessionId,
  isHost,
  isParticipant,
  sessionAccessType,
  isSessionEnded,
  createdAt,
  endedAt,
  onShowTour,
}: SessionTopBarProps) {
  const router = useRouter();
  const endSession = useMutation(api.sessions.endSessionServer);
  const leaveSession = useMutation(api.sessions.leaveSessionServer);
  const [isEndingSession, setIsEndingSession] = useState(false);
  const [endSessionErrorMessage, setEndSessionErrorMessage] = useState<string | null>(null);
  const [isLeavingSession, setIsLeavingSession] = useState(false);
  const [leaveSessionErrorMessage, setLeaveSessionErrorMessage] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (isSessionEnded) {
      return;
    }

    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1_000);

    return () => {
      window.clearInterval(timer);
    };
  }, [isSessionEnded]);

  const elapsedLabel = useMemo(() => {
    const endTimestamp = isSessionEnded ? (endedAt ?? now) : now;
    return formatElapsed(endTimestamp - createdAt);
  }, [createdAt, endedAt, isSessionEnded, now]);

  async function handleEndSession() {
    setIsEndingSession(true);
    setEndSessionErrorMessage(null);
    try {
      await endSession({ sessionId });
      router.replace("/dashboard");
    } catch (error) {
      setEndSessionErrorMessage(
        userErrorMessage(error, "Failed to end session."),
      );
    } finally {
      setIsEndingSession(false);
    }
  }

  async function handleLeaveSession() {
    setIsLeavingSession(true);
    setLeaveSessionErrorMessage(null);
    try {
      await leaveSession({ sessionId });
      router.replace("/dashboard");
    } catch (error) {
      setLeaveSessionErrorMessage(
        userErrorMessage(error, "Failed to leave session."),
      );
    } finally {
      setIsLeavingSession(false);
    }
  }

  return (
    <div className="animate-in fade-in slide-in-from-top-1 duration-500">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card/92 px-2 py-1.5 shadow-sm backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => { router.push("/dashboard"); }}
            className="w-fit text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="mr-1.5 size-4" />
            Dashboard
          </Button>
          <span aria-hidden className="hidden h-4 w-px bg-border sm:block" />
          <span className="inline-flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
            <Clock3 className="size-3.5" />
            Started {formatStartedAt(createdAt)}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-sm bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-foreground">
            <span
              aria-hidden
              className={`size-1.5 rounded-full ${isSessionEnded ? "bg-muted-foreground" : "bg-emerald-600 motion-safe:animate-pulse"}`}
            />
            {isSessionEnded ? "Ended" : "Live"} {elapsedLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onShowTour ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onShowTour}
              aria-label="How a session works"
              title="How a session works"
              className="size-8 text-muted-foreground hover:text-foreground"
            >
              <CircleHelp className="size-4" aria-hidden="true" />
            </Button>
          ) : null}
          <span data-tour="session-alerts" className="inline-flex">
            <SessionNotificationsPopover
              sessionId={sessionId}
              isHost={isHost}
              isParticipant={isParticipant}
              sessionAccessType={sessionAccessType}
              isSessionEnded={isSessionEnded}
            />
          </span>
          {!isHost && isParticipant && !isSessionEnded ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => { void handleLeaveSession(); }}
              disabled={isLeavingSession}
            >
              {isLeavingSession ? "Leaving..." : "Leave session"}
            </Button>
          ) : null}
          {isHost && !isSessionEnded ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isEndingSession}
                  className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  End session
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>End this session?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will mark the session as ended and block further
                    join/queue actions. If you forget, it ends by itself after{" "}
                    {SESSION_IDLE_TEXT} with nobody in it.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={isEndingSession}>
                    Cancel
                  </AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    disabled={isEndingSession}
                    onClick={() => { void handleEndSession(); }}
                  >
                    {isEndingSession ? "Ending..." : "End session"}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
        </div>
      </div>
      {endSessionErrorMessage || leaveSessionErrorMessage ? (
        <p className="mt-2 text-xs text-destructive">
          {endSessionErrorMessage ?? leaveSessionErrorMessage}
        </p>
      ) : null}
    </div>
  );
}
