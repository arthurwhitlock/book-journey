"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { usePathname, useRouter } from "next/navigation";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BookCheck, SearchX } from "lucide-react";

import { useBackgroundTheme } from "@/components/background/BackgroundProvider";
import { DEFAULT_THEME_ID } from "@/components/background/themes";
import { handwriting } from "@/components/table/fonts";
import styles from "@/components/table/room.module.css";
import table from "@/components/table/table.module.css";
import { TableScene } from "@/components/table/TableScene";
import { buildPremidSessionState } from "@/features/presence/buildPremidSessionState";
import type { PremidSessionState } from "@/features/presence/types";
import { useSessionPagePresence } from "@/features/queue/ui/useSessionPagePresence";
import { SessionLookSync } from "@/features/sessions/ui/SessionLookPanel";
import { useSessionToasts } from "@/hooks/useSessionToasts";
import { buildSessionInviteUrl, buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import { useTakeSeat } from "@/features/sessions/hooks/useTakeSeat";
import { Invitation, type InvitationInfo } from "./Invitation";
import { RoomOpenedNote, useJustOpened } from "./RoomOpenedNote";
import { type CardActions, CardRail } from "./room/CardRail";
import { MyPlace } from "./room/MyPlace";
import { RoomBar, type RoomSheetName } from "./room/RoomBar";
import { RoomPanel } from "./room/RoomPanel";
import { RoomSheet } from "./room/RoomSheet";
import { SessionNotificationsPopover } from "./SessionNotificationsPopover";
import { SessionRoomSkeleton, SessionStatePage } from "./SessionStatePage";
import { WordsList } from "./WordsList";
import { SessionStreakNote } from "@/features/streaks/ui/SessionStreakNote";
import { sessionTour } from "@/features/tour/sessionTour";
import { GuidedTour } from "@/features/tour/ui/GuidedTour";
import { TourInvite } from "@/features/tour/ui/TourInvite";
import { useTour } from "@/features/tour/useTour";
import { SessionReader } from "@/features/reader/ui/SessionReader";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { userErrorMessage } from "@/lib/errorMessage";
import { cn } from "@/lib/utils";

type SessionRoomPageClientProps = {
  sessionId: string;
  /** What the invitation can say before the visitor has an account. */
  invitation: InvitationInfo & { hasEnded: boolean };
};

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

function PremidStateScript({ state }: { state: PremidSessionState }) {
  const serializedState = JSON.stringify(state).replace(/</g, "\\u003c");

  return (
    <script
      id="bookjourney-premid-state"
      type="application/json"
      dangerouslySetInnerHTML={{ __html: serializedState }}
    />
  );
}

export function SessionRoomPageClient({
  sessionId,
  invitation,
}: SessionRoomPageClientProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isLoading: isAuthLoading, isAuthenticated } = useConvexAuth();

  const addUserToQueue = useMutation(api.queue.addUserToQueueServer);
  const removeFromQueue = useMutation(api.queue.removeFromQueueServer);
  const reorderQueue = useMutation(api.queue.reorderQueueServer);
  const hostSkipTurn = useMutation(api.queue.hostSkipTurnServer);
  const hostPostpone = useMutation(api.queue.hostPostponeServer);
  const setParticipantRole = useMutation(api.sessions.setParticipantRoleServer);
  const kickParticipant = useMutation(api.sessions.kickParticipantServer);

  const sessionIdAsConvex = sessionId as Id<"sessions">;

  const queryArgs = isAuthenticated ? { sessionId: sessionIdAsConvex } : "skip";
  // In a Discord voice session, readers off voice count as here while this page is open.
  useSessionPagePresence(sessionIdAsConvex, isAuthenticated);

  const sessionDetails = useQuery(api.sessions.getSessionByIdServer, queryArgs);
  const participants = useQuery(api.sessions.listParticipantsServer, queryArgs);
  const isCurrentUserParticipant = useQuery(
    api.sessions.isParticipantServer,
    queryArgs,
  );
  const queue = useQuery(api.queue.getQueueServer, queryArgs);

  useSessionToasts(participants, queue, sessionDetails?.viewerUserId);

  // Detect if viewer was kicked (was participant, now isn't)
  const wasParticipant = useRef(false);
  useEffect(() => {
    if (isCurrentUserParticipant === undefined) return;
    if (wasParticipant.current && !isCurrentUserParticipant) {
      toast.error("You have been removed from this session");
      router.replace("/dashboard");
    }
    wasParticipant.current = isCurrentUserParticipant;
  }, [isCurrentUserParticipant, router]);

  const [isPasscodeVerified, setIsPasscodeVerified] = useState(false);
  const [previewUnlocked, setPreviewUnlocked] = useState(false);
  const [sheet, setSheet] = useState<RoomSheetName | null>(null);
  // Where the book puts what belongs to it but lies elsewhere in the room.
  const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
  const [bookTools, setBookTools] = useState<HTMLElement | null>(null);
  const [partSettings, setPartSettings] = useState<HTMLElement | null>(null);
  const slots = useMemo(() => ({ action: actionSlot, bookTools, partSettings }), [actionSlot, bookTools, partSettings]);

  /** Puts the sheet away. Focus goes back to its button, so the keyboard never lands nowhere. */
  const closeSheet = useCallback(() => {
    if (sheet) document.querySelector<HTMLElement>(`[data-sheet-button="${sheet}"]`)?.focus({ preventScroll: true });
    setSheet(null);
  }, [sheet]);
  const toggleSheet = useCallback(
    (name: RoomSheetName) => (sheet === name ? closeSheet() : setSheet(name)),
    [closeSheet, sheet],
  );

  // Shift+Q takes out the Room sheet or puts it away, next to the hosts' Shift+S and Shift+P. Not while typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (event.code !== "KeyQ" || isTypingIn(event.target)) return;
      event.preventDefault();
      toggleSheet("room");
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggleSheet]);

  const tour = useTour("session");
  const viewerIsHostOrMod = Boolean(sessionDetails?.isHost || sessionDetails?.isModerator);
  const tourSteps = useMemo(() => sessionTour({ isHostOrMod: viewerIsHostOrMod }), [viewerIsHostOrMod]);
  function showTour() {
    // The tour points at the cards and the bar, which a sheet would cover.
    setSheet(null);
    tour.start();
  }

  // The picked room colors the table. The library is the wood as it is.
  const { theme } = useBackgroundTheme();
  const look =
    theme.id === DEFAULT_THEME_ID
      ? undefined
      : ({ "--look": `color-mix(in srgb, ${theme.orb1} 62%, transparent)` } as CSSProperties);

  useEffect(() => {
    setIsPasscodeVerified(false);
    setPreviewUnlocked(false);
    setSheet(null);
  }, [sessionId]);

  useEffect(() => {
    if (!sessionDetails) {
      return;
    }

    if (
      sessionDetails.isHost ||
      !sessionDetails.isPasscodeProtected ||
      sessionDetails.hasPasscodeAccess
    ) {
      setIsPasscodeVerified(true);
      return;
    }

    setIsPasscodeVerified(false);
  }, [sessionDetails]);

  // A passcode already given here counts as an open door.
  const doorAccess =
    sessionDetails?.accessType === "passcode" && sessionDetails.hasPasscodeAccess
      ? "public"
      : (sessionDetails?.accessType ?? invitation.access);
  const seat = useTakeSeat({
    sessionId: sessionIdAsConvex,
    access: doorAccess,
    knock: sessionDetails?.viewerJoinRequestStatus ?? null,
    isSeated: isCurrentUserParticipant === true,
  });
  const viewer = useQuery(api.users.getCurrentUser, isAuthenticated ? {} : "skip");
  const { note: openedNote, close: closeOpenedNote } = useJustOpened(sessionId);

  const isDataLoading =
    isAuthenticated &&
    (sessionDetails === undefined ||
      participants === undefined ||
      isCurrentUserParticipant === undefined ||
      queue === undefined);

  const safeParticipants = useMemo(() => participants ?? [], [participants]);
  // People who left the voice channel stay on record but are not shown in the queue.
  const safeQueue = useMemo(() => (queue ?? []).filter((item) => !item.isAway), [queue]);
  const safeIsCurrentUserParticipant = Boolean(isCurrentUserParticipant);
  const premidState = useMemo(
    () =>
      buildPremidSessionState({
        routePath: pathname || buildSessionPathFromSessionId(sessionId),
        sessionId,
        isAuthLoading,
        isAuthenticated,
        isDataLoading,
        sessionDetails,
        queue,
        participantsCount: safeParticipants.length,
        isCurrentUserParticipant: safeIsCurrentUserParticipant,
      }),
    [
      isAuthLoading,
      isAuthenticated,
      isDataLoading,
      pathname,
      queue,
      safeIsCurrentUserParticipant,
      safeParticipants.length,
      sessionDetails,
      sessionId,
    ],
  );

  function renderWithPremid(content: ReactNode) {
    return (
      <>
        <PremidStateScript state={premidState} />
        {content}
      </>
    );
  }

  function renderInvitation(onLookIn?: () => void) {
    return renderWithPremid(
      <Invitation
        sessionId={sessionId}
        info={
          sessionDetails
            ? {
                access: doorAccess,
                bookTitle: sessionDetails.session.bookTitle,
                authorName: sessionDetails.session.authorName,
                bookCoverUrl: sessionDetails.session.bookCoverUrl,
                hostName: sessionDetails.hostName,
                seated: safeParticipants.length || invitation.seated,
              }
            : invitation
        }
        knock={sessionDetails?.viewerJoinRequestStatus ?? null}
        signedInName={viewer ? viewer.displayName?.trim() || viewer.name : null}
        isSitting={seat.isSitting}
        error={seat.error}
        onSit={(wish) => void seat.sit(wish)}
        onLookIn={onLookIn}
      />,
    );
  }

  if (isAuthLoading || isDataLoading) {
    // Someone on their way from the invitation keeps it until the room is ready.
    return seat.hasAsked ? renderInvitation() : renderWithPremid(<SessionRoomSkeleton />);
  }

  if (!isAuthenticated) {
    if (!invitation.hasEnded) return renderInvitation();
    return renderWithPremid(
      <SessionStatePage
        icon={<BookCheck />}
        eyebrow="Session ended"
        title="This session has ended"
        description="This reading session is over, so there's nothing to join now. Ask the host for the link to the next one, or sign in if you were in it."
        actions={[
          { label: "Open your own room", href: "/#books", primary: true },
          { label: "Sign in", href: "/auth" },
        ]}
      />,
    );
  }

  if (sessionDetails === null) {
    return renderWithPremid(
      <SessionStatePage
        icon={<SearchX />}
        tone="warning"
        eyebrow="Session not found"
        title="This session isn't here"
        description="It may have been deleted, or the link is missing a part. Ask the host for a fresh link, or start your own session."
        actions={[
          { label: "Go to dashboard", href: "/dashboard", primary: true },
          { label: "Home", href: "/" },
        ]}
      />,
    );
  }

  if (!sessionDetails) {
    return renderWithPremid(null);
  }

  // Guests have no reason to view ended sessions
  if (
    sessionDetails.viewerIsGuest &&
    sessionDetails.session.status === "ended"
  ) {
    return renderWithPremid(
      <SessionStatePage
        icon={<BookCheck />}
        eyebrow="Session ended"
        title="This session has ended"
        description="This reading session is over, so there's nothing to join now. Ask the host for the link to the next one."
        actions={[{ label: "Back to home", href: "/", primary: true }]}
      />,
    );
  }

  const details = sessionDetails;

  const isSessionEnded = details.session.status === "ended";
  const isHostOrMod = details.isHost || details.isModerator;
  const shouldShowEntryLayer =
    !isSessionEnded && !safeIsCurrentUserParticipant && !previewUnlocked;
  const showPasscodePrompt = Boolean(
    !isSessionEnded &&
      details.isPasscodeProtected &&
      !isHostOrMod &&
      !isPasscodeVerified,
  );
  if (shouldShowEntryLayer) {
    return renderInvitation(details.accessType === "public" ? () => setPreviewUnlocked(true) : undefined);
  }

  const forTarget = (userId: string) => ({ sessionId: sessionIdAsConvex, targetUserId: userId as Id<"profiles"> });
  const tell = (failure: string) => (error: unknown) => void toast.error(userErrorMessage(error, failure));
  const actions: CardActions | undefined =
    isHostOrMod && !isSessionEnded
      ? {
          onSkipTurn: (userId) => void hostSkipTurn(forTarget(userId)).catch(tell("Couldn't skip that turn.")),
          onPostpone: (userId) => void hostPostpone(forTarget(userId)).catch(tell("Couldn't move them back.")),
          onRemove: (userId) => void removeFromQueue(forTarget(userId)).catch(tell("Couldn't take them off the list.")),
          onSetRole: details.isHost
            ? (userId, newRole) =>
                void setParticipantRole({ ...forTarget(userId), newRole }).catch(tell("Couldn't change their role."))
            : undefined,
        }
      : undefined;
  const seatOfViewer = safeQueue.find((item) => item.userId === details.viewerUserId);
  const inviteLink = buildSessionInviteUrl(window.location.origin, sessionId);
  const { bookTitle, authorName, title } = details.session;

  return renderWithPremid(
    <div className={cn(table.site, handwriting)} style={look}>
      <TableScene as="main" className={styles.room} data-look={look ? "" : undefined}>
        <SessionLookSync themeId={isSessionEnded ? null : details.sessionLook ?? null} />
        <RoomBar
          title={title || bookTitle}
          subtitle={[title ? bookTitle : null, authorName].filter(Boolean).join(", ")}
          sheet={sheet}
          onSheet={toggleSheet}
        >
          <span className={styles.bell} data-tour="session-alerts">
            <SessionNotificationsPopover
              sessionId={sessionIdAsConvex}
              isHost={details.isHost}
              isParticipant={safeIsCurrentUserParticipant}
              sessionAccessType={details.accessType}
              isSessionEnded={isSessionEnded}
            />
          </span>
        </RoomBar>

        <div className={cn(styles.notes, "empty:hidden")}>
          {openedNote && details.isHost && !isSessionEnded ? (
            <RoomOpenedNote sessionId={sessionId} passcode={openedNote.passcode} onClose={closeOpenedNote} />
          ) : !tour.seen && !tour.open && !isSessionEnded ? (
            <TourInvite onStart={showTour} onDismiss={tour.dismiss} />
          ) : null}
          {isSessionEnded ? <SessionStreakNote sessionId={sessionIdAsConvex} /> : null}
        </div>

        <div className={styles.stage}>
          <div className={styles.open} data-tour="session-book">
            <SessionReader
              className={styles.page}
              sessionId={sessionIdAsConvex}
              viewerUserId={details.viewerUserId}
              isHostOrMod={isHostOrMod}
              isParticipant={safeIsCurrentUserParticipant}
              isSessionEnded={isSessionEnded}
              queue={safeQueue}
              bookTitle={bookTitle}
              authorName={authorName}
              slots={slots}
              onLeaveTools={closeSheet}
            />
          </div>
        </div>

        <CardRail
          queue={safeQueue}
          participants={safeParticipants}
          viewerUserId={details.viewerUserId}
          actions={actions}
          isEnded={isSessionEnded}
          inviteLink={isSessionEnded ? null : inviteLink}
          onShowPeople={() => setSheet("room")}
        >
          {isSessionEnded ? (
            <p>This session has ended.</p>
          ) : (
            <MyPlace
              sessionId={sessionIdAsConvex}
              seat={seatOfViewer}
              isSeated={safeIsCurrentUserParticipant}
              bookHasButton={isHostOrMod || seatOfViewer?.status === "reading"}
              needsPasscode={showPasscodePrompt}
              onEnterPasscode={() => setSheet("room")}
              slotRef={setActionSlot}
            />
          )}
        </CardRail>

        {sheet === "words" ? (
          <RoomSheet key="words" title="Words" onClose={closeSheet}>
            <WordsList
              sessionId={sessionIdAsConvex}
              isParticipant={safeIsCurrentUserParticipant}
              isSessionEnded={isSessionEnded}
              viewerUserId={details.viewerUserId}
              isHost={details.isHost}
              bookTitle={bookTitle}
            />
          </RoomSheet>
        ) : sheet === "book" ? (
          <RoomSheet key="book" title="Book" onClose={closeSheet}>
            <div ref={setBookTools} className={styles.toolbox} />
          </RoomSheet>
        ) : sheet === "room" ? (
          <RoomSheet key="room" title="Room" onClose={closeSheet}>
            <RoomPanel
              sessionId={sessionIdAsConvex}
              details={details}
              sessionLook={details.sessionLook ?? null}
              participants={safeParticipants}
              queue={safeQueue}
              isSeated={safeIsCurrentUserParticipant}
              isEnded={isSessionEnded}
              inviteLink={inviteLink}
              actions={actions}
              onGiveTurn={(userId) => addUserToQueue(forTarget(userId)).then(() => undefined)}
              onReorder={(orderedUserIds) =>
                void reorderQueue({
                  sessionId: sessionIdAsConvex,
                  orderedUserIds: orderedUserIds.map((id) => id as Id<"profiles">),
                }).catch(tell("The order couldn't be changed."))
              }
              onKick={(userId) => void kickParticipant(forTarget(userId)).catch(tell("Couldn't remove them."))}
              needsPasscode={showPasscodePrompt}
              onPasscodeVerified={() => setIsPasscodeVerified(true)}
              partSettingsRef={setPartSettings}
              onShowTour={showTour}
            />
          </RoomSheet>
        ) : null}
      </TableScene>
      <GuidedTour label="Session tour" steps={tourSteps} open={tour.open} onClose={tour.close} />
    </div>,
  );
}
