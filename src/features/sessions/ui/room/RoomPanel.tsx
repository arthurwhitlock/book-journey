"use client";

import { useMutation } from "convex/react";
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { ParticipantListItem } from "@/features/participants/types";
import { QueueList } from "@/features/queue/ui/QueueList";
import { VoiceRoomPanel } from "@/features/queue/ui/VoiceRoomPanel";
import type { QueueItem } from "@/features/queue/types";
import type { SessionDetailsPayload } from "@/features/sessions/types";
import { useCopied } from "@/hooks/useCopied";
import { userErrorMessage } from "@/lib/errorMessage";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { SESSION_IDLE_TEXT } from "../../../../../convex/lib/idleTime";
import { EditSessionDialog, getAccessOption } from "../EditSessionDialog";
import { SessionLookPanel } from "../SessionLookPanel";
import type { CardActions } from "./CardRail";
import { LeaveRoom } from "./LeaveRoom";
import { PeopleList } from "./PeopleList";

/** Everything about the room itself, on the "Room" sheet: who is here, how you read, and the way out. */
export function RoomPanel({
  sessionId,
  details,
  sessionLook,
  participants,
  queue,
  isSeated,
  isEnded,
  inviteLink,
  actions,
  onGiveTurn,
  onReorder,
  onKick,
  needsPasscode,
  onPasscodeVerified,
  partSettingsRef,
  onShowTour,
}: {
  sessionId: Id<"sessions">;
  details: SessionDetailsPayload;
  sessionLook: string | null;
  participants: ParticipantListItem[];
  queue: QueueItem[];
  isSeated: boolean;
  isEnded: boolean;
  inviteLink: string;
  /** Hosts and moderators of an open room. */
  actions?: CardActions;
  onGiveTurn: (userId: string) => Promise<void>;
  onReorder: (orderedUserIds: string[]) => void;
  onKick: (userId: string) => void;
  needsPasscode: boolean;
  onPasscodeVerified: () => void;
  /** Where the book puts how the room reads. */
  partSettingsRef: (element: HTMLElement | null) => void;
  onShowTour: () => void;
}) {
  const { session, isHost, viewerUserId } = details;
  const access = getAccessOption(details.accessType);

  return (
    <>
      {needsPasscode ? <PasscodeForm sessionId={sessionId} onVerified={onPasscodeVerified} /> : null}

      {isEnded ? (
        <p className="text-sm text-muted-foreground">
          {session.endedByItself
            ? `This session ended by itself after ${SESSION_IDLE_TEXT} with nobody in it.`
            : "This session has ended, so there are no more turns."}{" "}
          It deletes itself in 7 days.
        </p>
      ) : (
        <section>
          <h3>Bring a friend</h3>
          <p className="mt-1 text-sm text-muted-foreground">{access.description}</p>
          <CopyLink link={inviteLink} />
        </section>
      )}

      <section>
        <h3>
          At the table <small>{participants.length}</small>
        </h3>
        <PeopleList
          participants={participants}
          viewerUserId={viewerUserId}
          queue={queue}
          isHost={isHost}
          onGiveTurn={
            actions
              ? (userId) =>
                  void onGiveTurn(userId).catch((error: unknown) => {
                    toast.error(userErrorMessage(error, "Couldn't give them a turn."));
                  })
              : undefined
          }
          onSetRole={(userId, role) => actions?.onSetRole?.(userId, role)}
          onKick={actions ? onKick : undefined}
        />
      </section>

      {actions ? (
        <section data-flat="">
          <details>
            <summary>Change the turn order</summary>
            <QueueList
              queue={queue}
              isLoading={false}
              errorMessage={null}
              canManageQueue
              canReorder
              // The cards on the table listen for the hosts' keys.
              shortcuts={false}
              onRemove={actions.onRemove}
              onReorder={onReorder}
              onSkipTurn={actions.onSkipTurn}
              onPostpone={actions.onPostpone}
            />
          </details>
          {isHost ? <RepeatSwitch sessionId={sessionId} isOn={session.isRepeatEnabled !== false} /> : null}
        </section>
      ) : null}

      <div ref={partSettingsRef} className="empty:hidden" />

      {isHost && !isEnded ? (
        <section data-flat="">
          <VoiceRoomPanel sessionId={sessionId} />
          <SessionLookPanel sessionId={sessionId} themeId={sessionLook} />
        </section>
      ) : null}

      <section>
        <h3>About this room</h3>
        <p className="mt-1">
          {session.bookTitle}
          {session.authorName ? ` by ${session.authorName}` : null}
        </p>
        {session.synopsis ? <p className="mt-1 text-sm text-muted-foreground">{session.synopsis}</p> : null}
        <p className="mt-1 text-sm text-muted-foreground">
          {details.hostName ? `${details.hostName} hosts. ` : null}
          <OpenFor from={session.createdAt} until={isEnded ? (session.endedAt ?? session.createdAt) : null} />
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {actions ? (
            <EditSessionDialog
              session={session}
              memberCount={participants.length}
              bookCoverUrl={session.bookCoverUrl}
              sessionId={sessionId}
            />
          ) : null}
          {isEnded ? null : (
            <Button type="button" size="sm" variant="ghost" onClick={onShowTour}>
              How a room works
            </Button>
          )}
        </div>
      </section>

      {isEnded ? null : <LeaveRoom sessionId={sessionId} isHost={isHost} isSeated={isSeated} />}
    </>
  );
}

function CopyLink({ link }: { link: string }) {
  const { copied, failed, copy } = useCopied();
  return (
    <>
      <Button type="button" className="mt-3 w-full" onClick={() => void copy(link)}>
        {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        <span aria-live="polite">{copied ? "Copied" : "Copy the invite link"}</span>
      </Button>
      {failed ? <p className="mt-2 text-sm break-all select-all">{link}</p> : null}
    </>
  );
}

function RepeatSwitch({ sessionId, isOn }: { sessionId: Id<"sessions">; isOn: boolean }) {
  const toggle = useMutation(api.sessions.toggleRepeatModeServer);
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <label htmlFor="repeat-turns">
        Go round again
        <span className="block text-sm text-muted-foreground">Start over when everyone has read</span>
      </label>
      <Switch id="repeat-turns" checked={isOn} onCheckedChange={() => void toggle({ sessionId })} />
    </div>
  );
}

function PasscodeForm({ sessionId, onVerified }: { sessionId: Id<"sessions">; onVerified: () => void }) {
  const verify = useMutation(api.sessions.verifySessionPasscodeServer);
  const [passcode, setPasscode] = useState("");
  const [isChecking, setIsChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function check() {
    if (!passcode.trim()) {
      setProblem("Type the passcode the host sent you.");
      return;
    }
    setIsChecking(true);
    setProblem(null);
    try {
      const { verified } = await verify({ sessionId, passcode });
      if (verified) onVerified();
      else setProblem("That isn't the passcode. Check it with the host.");
    } catch (error) {
      setProblem(userErrorMessage(error, "The passcode couldn't be checked. Try again."));
    } finally {
      setIsChecking(false);
    }
  }

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        void check();
      }}
    >
      <label htmlFor="room-passcode" className="font-medium">
        This room has a passcode
      </label>
      <div className="flex gap-2">
        <Input
          id="room-passcode"
          value={passcode}
          onChange={(event) => setPasscode(event.target.value)}
          autoComplete="off"
          placeholder="Passcode"
        />
        <Button type="submit" disabled={isChecking}>
          {isChecking ? "Checking…" : "Go on"}
        </Button>
      </div>
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
    </form>
  );
}

/** How long the room has been open, to the minute. */
function OpenFor({ from, until }: { from: number; until: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until !== null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [until]);
  const minutes = Math.max(0, Math.floor(((until ?? now) - from) / 60_000));
  const hours = Math.floor(minutes / 60);
  const length = hours > 0 ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
  const started = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(from);
  return `Started ${started}, ${until === null ? "open for" : "was open for"} ${length}.`;
}
