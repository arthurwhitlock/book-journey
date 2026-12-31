"use client";

import { useMutation } from "convex/react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { PanelSection, PanelSectionHeader, PanelSectionTitle } from "@/components/ui/panel-section";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { JoinSessionButton } from "@/features/participants/ui/JoinSessionButton";
import { JoinQueueButton } from "@/features/queue/ui/JoinQueueButton";
import { SkipTurnButton } from "@/features/queue/ui/SkipTurnButton";
import type { ParticipantListItem } from "@/features/participants/types";
import type { QueueItem } from "@/features/queue/types";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { SESSION_IDLE_TEXT } from "../../../../convex/lib/idleTime";
import { userErrorMessage } from "@/lib/errorMessage";

type SessionControlsCardProps = {
  sessionId: Id<"sessions">;
  isHost: boolean;
  isModerator: boolean;
  isRepeatEnabled: boolean;
  viewerUserId: string | null | undefined;
  safeIsCurrentUserParticipant: boolean;
  safeQueue: QueueItem[];
  safeParticipants: ParticipantListItem[];
  canUseQueueControls: boolean;
  isSessionEnded: boolean;
  endedByItself: boolean;
  showPasscodePrompt: boolean;
  onPasscodeVerified: () => void;
  /** No longer used: the panel draws its own frame. */
  cardShadow?: string;
};

export function SessionControlsCard({
  sessionId,
  isHost,

  isRepeatEnabled,
  viewerUserId,
  safeIsCurrentUserParticipant,
  safeQueue,
  safeParticipants,
  canUseQueueControls,
  isSessionEnded,
  endedByItself,
  showPasscodePrompt,
  onPasscodeVerified,
}: SessionControlsCardProps) {
  const joinSession = useMutation(api.sessions.joinSessionServer);
  const verifySessionPasscode = useMutation(
    api.sessions.verifySessionPasscodeServer
  );
  const joinQueue = useMutation(api.queue.joinQueueServer);
  const leaveQueue = useMutation(api.queue.leaveQueueServer);
  const skipMyTurn = useMutation(api.queue.skipMyTurnServer);
  const setMySkipTag = useMutation(api.queue.setMySkipTagServer);
  const toggleRepeatMode = useMutation(api.sessions.toggleRepeatModeServer);

  const [passcodeValue, setPasscodeValue] = useState("");
  const [passcodeErrorMessage, setPasscodeErrorMessage] = useState<
    string | null
  >(null);
  const [isVerifyingPasscode, setIsVerifyingPasscode] = useState(false);
  const [isComingBack, setIsComingBack] = useState(false);
  const [comeBackError, setComeBackError] = useState<string | null>(null);

  const viewerQueueItem = viewerUserId
    ? safeQueue.find((item) => item.userId === viewerUserId)
    : undefined;

  async function handleJoin() {
    await joinSession({ sessionId });
  }

  async function handleJoinQueue() {
    await joinQueue({ sessionId });
  }

  async function handleLeaveQueue() {
    await leaveQueue({ sessionId });
  }

  async function handleSkipTurn() {
    await skipMyTurn({ sessionId });
  }

  async function handlePasscodeVerify() {
    if (!passcodeValue.trim()) {
      setPasscodeErrorMessage("Passcode is required.");
      return;
    }

    setIsVerifyingPasscode(true);
    setPasscodeErrorMessage(null);

    try {
      const result = await verifySessionPasscode({
        sessionId,
        passcode: passcodeValue,
      });

      if (!result.verified) {
        setPasscodeErrorMessage("Invalid passcode.");
        return;
      }

      onPasscodeVerified();
      setPasscodeValue("");
    } catch (error) {
      const message =
        userErrorMessage(error, "Failed to verify passcode.");
      setPasscodeErrorMessage(message);
    } finally {
      setIsVerifyingPasscode(false);
    }
  }

  async function handleComeBack() {
    setIsComingBack(true);
    setComeBackError(null);
    try {
      await setMySkipTag({ sessionId, isSkipped: false });
    } catch (error) {
      setComeBackError(userErrorMessage(error, "Couldn't put you back in turn. Try again."));
    } finally {
      setIsComingBack(false);
    }
  }

  return (
    <PanelSection data-tour="session-actions">
      <PanelSectionHeader>
        <PanelSectionTitle>Your actions</PanelSectionTitle>
      </PanelSectionHeader>
      <div className="space-y-4">
        <JoinSessionButton
          isParticipant={safeIsCurrentUserParticipant}
          isSessionEnded={isSessionEnded}
          onJoin={handleJoin}
        />

        {showPasscodePrompt ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">
              Session Passcode
            </p>
            <Input
              type="password"
              value={passcodeValue}
              onChange={(event) => setPasscodeValue(event.target.value)}
              placeholder="Enter host passcode"
            />
            <Button
              type="button"
              onClick={() => {
                void handlePasscodeVerify();
              }}
              disabled={isVerifyingPasscode}
            >
              {isVerifyingPasscode ? "Verifying..." : "Unlock queue controls"}
            </Button>
            {passcodeErrorMessage ? (
              <p className="text-xs text-red-500">{passcodeErrorMessage}</p>
            ) : null}
          </div>
        ) : null}

        {canUseQueueControls ? (
          <div className="flex flex-wrap items-center gap-2">
              <JoinQueueButton
                isParticipant={safeIsCurrentUserParticipant}
                isInQueue={Boolean(viewerQueueItem)}
                isSessionEnded={isSessionEnded}
                onJoin={handleJoinQueue}
                onLeave={handleLeaveQueue}
              />
              <SkipTurnButton
                canSkip={viewerQueueItem?.status === "reading"}
                onSkip={handleSkipTurn}
              />
          </div>
        ) : null}

        {/* Only Discord can still set this, so here there is only the way back. */}
        {canUseQueueControls && safeIsCurrentUserParticipant && viewerQueueItem?.isSkipped ? (
          <div className="space-y-2 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-foreground">Your turns pass by for now.</p>
              <Button type="button" size="sm" disabled={isComingBack} onClick={() => void handleComeBack()}>
                {isComingBack ? "Saving..." : "Take turns again"}
              </Button>
            </div>
            {comeBackError ? (
              <p role="alert" className="text-xs text-red-500">{comeBackError}</p>
            ) : null}
          </div>
        ) : null}

        {isHost && canUseQueueControls ? (
          <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
            <div>
              <p className="text-sm font-medium text-foreground">Repeat queue</p>
              <p className="mt-1 text-xs text-muted-foreground">Start again when everyone has read.</p>
            </div>
            <Switch
              size="default"
              checked={Boolean(isRepeatEnabled)}
              onCheckedChange={() => {
                void toggleRepeatMode({ sessionId });
              }}
            />
          </div>
        ) : null}

        {isSessionEnded ? (
          <p className="text-xs text-muted-foreground">
            {endedByItself
              ? `This session ended by itself after ${SESSION_IDLE_TEXT} with nobody in it.`
              : "This session has ended, so the queue is closed."}{" "}
            It deletes itself in 7 days.
          </p>
        ) : null}
      </div>
    </PanelSection>
  );
}
