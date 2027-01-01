"use client";

import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { userErrorMessage } from "@/lib/errorMessage";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { SESSION_IDLE_TEXT } from "../../../../../convex/lib/idleTime";

/** The host ends the session for everyone; anyone else gives up their own seat. */
export function LeaveRoom({
  sessionId,
  isHost,
  isSeated,
}: {
  sessionId: Id<"sessions">;
  isHost: boolean;
  isSeated: boolean;
}) {
  const router = useRouter();
  const endSession = useMutation(api.sessions.endSessionServer);
  const leaveSession = useMutation(api.sessions.leaveSessionServer);
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function go(step: () => Promise<unknown>, failure: string) {
    setIsBusy(true);
    setProblem(null);
    try {
      await step();
      router.replace("/dashboard");
    } catch (error) {
      setProblem(userErrorMessage(error, failure));
    } finally {
      setIsBusy(false);
    }
  }

  if (!isHost && !isSeated) return null;
  const look = "w-full border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive";
  return (
    <section>
      {isHost ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline" disabled={isBusy} className={look}>
              End session
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>End this session?</AlertDialogTitle>
              <AlertDialogDescription>
                It ends for everyone, and nobody can join or take a turn any more. If you forget, it ends by itself after{" "}
                {SESSION_IDLE_TEXT} with nobody in it.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isBusy}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={isBusy}
                onClick={() => void go(() => endSession({ sessionId }), "The session couldn't be ended. Try again.")}
              >
                End session
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : (
        <Button
          type="button"
          variant="outline"
          disabled={isBusy}
          className={look}
          onClick={() => void go(() => leaveSession({ sessionId }), "You couldn't leave the session. Try again.")}
        >
          {isBusy ? "Leaving…" : "Leave session"}
        </Button>
      )}
      {problem ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {problem}
        </p>
      ) : null}
    </section>
  );
}
