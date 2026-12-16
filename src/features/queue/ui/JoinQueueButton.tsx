"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { userErrorMessage } from "@/lib/errorMessage";

type JoinQueueButtonProps = {
  isParticipant: boolean;
  isInQueue: boolean;
  isSessionEnded: boolean;
  onJoin: () => Promise<void>;
  onLeave: () => Promise<void>;
};

export function JoinQueueButton({
  isParticipant,
  isInQueue,
  isSessionEnded,
  onJoin,
  onLeave,
}: JoinQueueButtonProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function callQueueMutation(path: "join" | "leave") {
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      if (path === "join") {
        await onJoin();
      } else {
        await onLeave();
      }
    } catch (error) {
      const message = userErrorMessage(error, "Queue action failed.");
      setErrorMessage(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!isParticipant) {
    return (
      <p className="text-xs text-muted-foreground">
        Join the session first to join the reading queue.
      </p>
    );
  }

  if (isSessionEnded) {
    return <p className="text-xs text-muted-foreground">Queue is closed for ended sessions.</p>;
  }

  return (
    <div className="space-y-1.5">
      {isInQueue ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isSubmitting}
          onClick={() => {
            void callQueueMutation("leave");
          }}
          className="text-muted-foreground hover:text-destructive"
        >
          {isSubmitting ? "Leaving..." : "Leave queue"}
        </Button>
      ) : (
        <Button
          type="button"
          size="sm"
          disabled={isSubmitting}
          onClick={() => {
            void callQueueMutation("join");
          }}
        >
          {isSubmitting ? "Joining..." : "Join queue"}
        </Button>
      )}

      {errorMessage ? <p className="text-xs text-red-500">{errorMessage}</p> : null}
    </div>
  );
}
