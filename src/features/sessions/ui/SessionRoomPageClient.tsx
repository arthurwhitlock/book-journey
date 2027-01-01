"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BookCheck, SearchX } from "lucide-react";

import { ParticipantsList } from "@/features/participants/ui/ParticipantsList";
import { buildPremidSessionState } from "@/features/presence/buildPremidSessionState";
import type { PremidSessionState } from "@/features/presence/types";
import { QueueList } from "@/features/queue/ui/QueueList";
import { VoiceRoomPanel } from "@/features/queue/ui/VoiceRoomPanel";
import { useSessionPagePresence } from "@/features/queue/ui/useSessionPagePresence";
import { SessionLookPanel, SessionLookSync } from "@/features/sessions/ui/SessionLookPanel";
import { QueueStatusBar } from "@/features/queue/ui/QueueStatusBar";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useSessionToasts } from "@/hooks/useSessionToasts";
import { hexToRgba, useThemeGlow } from "@/hooks/useThemeGlow";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import { useTakeSeat } from "@/features/sessions/hooks/useTakeSeat";
import { Invitation, type InvitationInfo } from "./Invitation";
import { RoomOpenedNote, useJustOpened } from "./RoomOpenedNote";
import { SessionControlsCard } from "./SessionControlsCard";
import { SessionHeaderCard } from "./SessionHeaderCard";
import { SessionRoomSkeleton, SessionStatePage } from "./SessionStatePage";
import { SessionTopBar } from "./SessionTopBar";
import { SessionSidebarRail } from "./SessionSidebarRail";
import { SIDEBAR_FRAME, SessionSidebarTabs } from "./SessionSidebarTabs";
import { SidebarSplitter, useSidebarSize } from "./SidebarSplitter";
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

type SessionRoomPageClientProps = {
  sessionId: string;
  /** What the invitation can say before the visitor has an account. */
  invitation: InvitationInfo & { hasEnded: boolean };
};

type SessionPanel = "queue" | "words" | "people" | "session";

/** Remembers on this device whether the session sidebar was left open or closed. */
const SIDEBAR_KEY = "bj-session-sidebar";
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
  const [isParticipantsExpanded, setIsParticipantsExpanded] = useState(true);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [activePanel, setActivePanel] = useState<SessionPanel>("queue");
  const sidebarRef = useRef<HTMLElement>(null);
  const railButtonRef = useRef<HTMLButtonElement>(null);
  // Where focus goes after the sidebar opens or closes, so the keyboard never lands nowhere.
  const pendingFocus = useRef<"sidebar" | "rail" | null>(null);

  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_KEY) === "closed") {
        setIsSidebarOpen(false);
      }
    } catch {
      // Storage is a convenience only; the sidebar still works without it.
    }
  }, []);

  function setSidebarOpen(open: boolean, panel?: SessionPanel) {
    if (panel) setActivePanel(panel);
    setIsSidebarOpen(open);
    try {
      localStorage.setItem(SIDEBAR_KEY, open ? "open" : "closed");
    } catch {
      // ignore
    }
  }

  const { gridRef, gridStyle, splitter } = useSidebarSize(isSidebarOpen, setSidebarOpen);

  function toggleSidebarFromUi(open: boolean, panel?: SessionPanel) {
    pendingFocus.current = open ? "sidebar" : "rail";
    setSidebarOpen(open, panel);
  }

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    if (target === "rail") {
      railButtonRef.current?.focus();
    } else {
      sidebarRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    }
  }, [isSidebarOpen]);

  // Shift+Q opens or closes the sidebar, next to the hosts' Shift+S and Shift+P. Not while typing.
  const isSidebarOpenRef = useRef(isSidebarOpen);
  useEffect(() => {
    isSidebarOpenRef.current = isSidebarOpen;
  }, [isSidebarOpen]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (event.code !== "KeyQ" || isTypingIn(event.target)) return;
      event.preventDefault();
      const open = !isSidebarOpenRef.current;
      pendingFocus.current = open ? "sidebar" : "rail";
      setIsSidebarOpen(open);
      try {
        localStorage.setItem(SIDEBAR_KEY, open ? "open" : "closed");
      } catch {
        // ignore
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const tour = useTour("session");
  const viewerIsHostOrMod = Boolean(sessionDetails?.isHost || sessionDetails?.isModerator);
  const tourSteps = useMemo(() => sessionTour({ isHostOrMod: viewerIsHostOrMod }), [viewerIsHostOrMod]);
  function showTour() {
    // The tour points at the queue, so its tab has to be out. The reader's own sidebar choice stays saved.
    setIsSidebarOpen(true);
    setActivePanel("queue");
    tour.start();
  }

  const prefersReducedMotion = useReducedMotion();

  const { cardShadow, orb, isDark } = useThemeGlow();
  const shellBackdropStyle = {
    background: isDark
      ? `radial-gradient(70% 56% at 50% 0%, ${hexToRgba(orb, 0.34)}, transparent 72%), linear-gradient(145deg, rgba(15,23,42,0.78), ${hexToRgba(orb, 0.18)} 45%, rgba(15,23,42,0.22))`
      : `radial-gradient(70% 52% at 50% 0%, ${hexToRgba(orb, 0.22)}, transparent 72%), linear-gradient(145deg, rgba(255,255,255,0.8), ${hexToRgba(orb, 0.08)} 45%, rgba(255,255,255,0.42))`,
  };

  useEffect(() => {
    setIsPasscodeVerified(false);
    setPreviewUnlocked(false);
    setActivePanel("queue");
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
  const addableParticipants = useMemo(
    () =>
      safeParticipants.filter(
        (participant) =>
          !(queue ?? []).some(
            // Someone away has left the list, so the host can put them back.
            (queueItem) => queueItem.userId === participant.userId && !queueItem.isAway,
          ),
      ),
    [safeParticipants, queue],
  );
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
  const canUseQueueControls = Boolean(
    !isSessionEnded &&
      (!details.isPasscodeProtected || isHostOrMod || isPasscodeVerified),
  );
  const activeQueueCount = safeQueue.filter(
    (item) => item.status !== "done",
  ).length;
  const baseTransition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.56, ease: [0.22, 1, 0.36, 1] as const };
  const itemVariants = prefersReducedMotion
    ? {
        hidden: { opacity: 1 },
        show: { opacity: 1 },
      }
    : {
        hidden: { opacity: 0, y: 16, scale: 0.985 },
        show: {
          opacity: 1,
          y: 0,
          scale: 1,
          transition: baseTransition,
        },
      };
  const panelVariants = prefersReducedMotion
    ? {
        initial: { opacity: 1 },
        animate: { opacity: 1 },
        exit: { opacity: 1 },
      }
    : {
        initial: { opacity: 0, y: 10 },
        animate: {
          opacity: 1,
          y: 0,
          transition: { ...baseTransition, duration: 0.28 },
        },
        exit: {
          opacity: 0,
          y: -6,
          transition: { duration: 0.14, ease: "easeOut" as const },
        },
      };
  // A still glow: an endless pulse here kept the GPU busy and smeared on screen share.
  const glowVariants = {
    initial: { opacity: 0.18, scale: 1 },
    animate: { opacity: 0.18, scale: 1 },
  };

  if (shouldShowEntryLayer) {
    return renderInvitation(details.accessType === "public" ? () => setPreviewUnlocked(true) : undefined);
  }

  return renderWithPremid(
    <main className="relative min-h-screen lg:h-dvh lg:min-h-0 lg:overflow-hidden">
      <div
        className="pointer-events-none absolute inset-0 -z-20"
        style={shellBackdropStyle}
      />
      <motion.div
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-72"
        style={{
          background: `radial-gradient(circle at top, ${hexToRgba(orb, isDark ? 0.24 : 0.16)} 0%, transparent 68%)`,
        }}
        variants={glowVariants}
        initial="initial"
        animate="animate"
      />
      <SessionLookSync themeId={isSessionEnded ? null : details.sessionLook ?? null} />
      <div className="relative z-10 mx-auto flex w-full max-w-[1680px] flex-col gap-2 px-2 py-2 sm:px-3 lg:h-dvh lg:min-h-0">
        <motion.div className="shrink-0" variants={itemVariants} initial="hidden" animate="show">
          <SessionTopBar
            sessionId={sessionIdAsConvex}
            isHost={details.isHost}
            isParticipant={safeIsCurrentUserParticipant}
            sessionAccessType={details.accessType}
            isSessionEnded={isSessionEnded}
            createdAt={details.session.createdAt}
            endedAt={details.session.endedAt}
            cardShadow={cardShadow}
            onShowTour={isSessionEnded ? undefined : showTour}
          />
        </motion.div>

        {openedNote && details.isHost && !isSessionEnded ? (
          <RoomOpenedNote sessionId={sessionId} passcode={openedNote.passcode} onClose={closeOpenedNote} />
        ) : !tour.seen && !tour.open && !isSessionEnded ? (
          <TourInvite onStart={showTour} onDismiss={tour.dismiss} />
        ) : null}

        {isSessionEnded ? <SessionStreakNote sessionId={sessionIdAsConvex} /> : null}

        {/* One screen on wide displays: the book on the left, one sidebar on the right.
            Closed, the sidebar shrinks to a slim column of the people in the room.
            The handle between them sets how wide each is. */}
        <div
          ref={gridRef}
          style={gridStyle}
          className="relative grid gap-2 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_var(--sidebar)] lg:grid-rows-[minmax(0,1fr)]"
        >
          <div className="h-[82dvh] min-h-0 min-w-0 lg:h-auto" data-tour="session-book">
            <SessionReader
              className="h-full"
              sessionId={sessionIdAsConvex}
              viewerUserId={details.viewerUserId}
              isHostOrMod={isHostOrMod}
              isParticipant={safeIsCurrentUserParticipant}
              isSessionEnded={isSessionEnded}
              queue={safeQueue}
              bookTitle={details.session.bookTitle}
              authorName={details.session.authorName}
            />
          </div>

          <SidebarSplitter {...splitter} />

          {isSidebarOpen ? null : (
            <SessionSidebarRail
              ref={railButtonRef}
              participants={safeParticipants}
              queue={safeQueue}
              viewerUserId={details.viewerUserId}
              activeQueueCount={activeQueueCount}
              onOpen={(panel) => toggleSidebarFromUi(true, panel)}
            />
          )}

          {/* Kept mounted while closed, so the hosts' Shift+S and Shift+P still work. */}
          <aside
            ref={sidebarRef}
            id="session-sidebar"
            aria-label="Session panel"
            hidden={!isSidebarOpen}
            className={isSidebarOpen ? SIDEBAR_FRAME : "hidden"}
          >
            <Tabs
              value={activePanel}
              onValueChange={(value) => setActivePanel(value as SessionPanel)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <SessionSidebarTabs
                activeQueueCount={activeQueueCount}
                sidebarId="session-sidebar"
                onClose={() => toggleSidebarFromUi(false)}
              />
              {/* Only the panel scrolls, never the page. */}
              <div className="mt-1 min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <AnimatePresence mode="wait" initial={false}>
                  {activePanel === "queue" ? (
                    <TabsContent forceMount asChild value="queue">
                      <motion.div
                        key="queue-panel"
                        className="mt-0 divide-y divide-border"
                        variants={panelVariants}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                      >
                        <div data-tour="session-queue">
                          <QueueStatusBar
                            queue={safeQueue}
                            viewerUserId={details.viewerUserId}
                            isPasscodeProtected={details.isPasscodeProtected}
                          />
                        </div>
                        <QueueList
                          queue={safeQueue}
                          isLoading={false}
                          errorMessage={null}
                          hideCompleted
                          canManageQueue={isHostOrMod}
                          canReorder={isHostOrMod && !isSessionEnded}
                          addableParticipants={addableParticipants}
                          onRemove={(userId) => {
                            void removeFromQueue({
                              sessionId: sessionIdAsConvex,
                              targetUserId: userId as Id<"profiles">,
                            });
                          }}
                          onReorder={(orderedUserIds) => {
                            void reorderQueue({
                              sessionId: sessionIdAsConvex,
                              orderedUserIds: orderedUserIds.map(
                                (id) => id as Id<"profiles">,
                              ),
                            });
                          }}
                          onAddParticipant={async (userId) => {
                            await addUserToQueue({
                              sessionId: sessionIdAsConvex,
                              targetUserId: userId as Id<"profiles">,
                            });
                          }}
                          onSkipTurn={
                            isSessionEnded
                              ? undefined
                              : (userId) => {
                                  hostSkipTurn({
                                    sessionId: sessionIdAsConvex,
                                    targetUserId: userId as Id<"profiles">,
                                  }).catch((error: unknown) => {
                                    toast.error(userErrorMessage(error, "Couldn't skip that turn."));
                                  });
                                }
                          }
                          onPostpone={
                            isSessionEnded
                              ? undefined
                              : (userId) => {
                                  hostPostpone({
                                    sessionId: sessionIdAsConvex,
                                    targetUserId: userId as Id<"profiles">,
                                  }).catch((error: unknown) => {
                                    toast.error(userErrorMessage(error, "Couldn't move them back."));
                                  });
                                }
                          }
                        />
                        {details.isHost && !isSessionEnded ? (
                          <VoiceRoomPanel sessionId={sessionIdAsConvex} />
                        ) : null}
                        {details.isHost && !isSessionEnded ? (
                          <SessionLookPanel sessionId={sessionIdAsConvex} themeId={details.sessionLook ?? null} />
                        ) : null}
                        <SessionControlsCard
                          sessionId={sessionIdAsConvex}
                          isHost={details.isHost}
                          isModerator={details.isModerator}
                          isRepeatEnabled={details.session.isRepeatEnabled !== false}
                          viewerUserId={details.viewerUserId}
                          safeIsCurrentUserParticipant={safeIsCurrentUserParticipant}
                          safeQueue={safeQueue}
                          safeParticipants={safeParticipants}
                          canUseQueueControls={canUseQueueControls}
                          isSessionEnded={isSessionEnded}
                          endedByItself={details.session.endedByItself === true}
                          showPasscodePrompt={showPasscodePrompt}
                          onPasscodeVerified={() => setIsPasscodeVerified(true)}
                          cardShadow={cardShadow}
                        />
                      </motion.div>
                    </TabsContent>
                  ) : null}
                  {activePanel === "words" ? (
                    <TabsContent forceMount asChild value="words">
                      <motion.div
                        key="words-panel"
                        className="mt-0 p-2"
                        variants={panelVariants}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                      >
                        <WordsList
                          sessionId={sessionIdAsConvex}
                          isParticipant={safeIsCurrentUserParticipant}
                          isSessionEnded={isSessionEnded}
                          viewerUserId={details.viewerUserId}
                          isHost={details.isHost}
                          bookTitle={details.session.bookTitle}
                        />
                      </motion.div>
                    </TabsContent>
                  ) : null}
                  {activePanel === "people" ? (
                    <TabsContent forceMount asChild value="people">
                      <motion.div
                        key="people-panel"
                        className="mt-0 p-2"
                        variants={panelVariants}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                      >
                        <ParticipantsList
                          participants={safeParticipants}
                          isLoading={false}
                          errorMessage={null}
                          isExpanded={isParticipantsExpanded}
                          onExpandedChange={setIsParticipantsExpanded}
                          isHost={details.isHost}
                          isModerator={details.isModerator}
                          viewerUserId={details.viewerUserId}
                          isSessionEnded={isSessionEnded}
                          onSetRole={(targetUserId, newRole) => {
                            void setParticipantRole({
                              sessionId: sessionIdAsConvex,
                              targetUserId: targetUserId as Id<"profiles">,
                              newRole,
                            });
                          }}
                          onKick={(targetUserId) => {
                            void kickParticipant({
                              sessionId: sessionIdAsConvex,
                              targetUserId: targetUserId as Id<"profiles">,
                            });
                          }}
                        />
                      </motion.div>
                    </TabsContent>
                  ) : null}
                  {activePanel === "session" ? (
                    <TabsContent forceMount asChild value="session">
                      <motion.div
                        key="session-panel"
                        className="mt-0 p-2"
                        variants={panelVariants}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                      >
                        <SessionHeaderCard
                          session={details.session}
                          hostName={details.hostName}
                          hostImage={details.hostImage}
                          memberCount={safeParticipants.length}
                          bookCoverUrl={details.session.bookCoverUrl}
                          isHost={details.isHost}
                          isModerator={details.isModerator}
                          sessionId={sessionIdAsConvex}
                          isSessionEnded={isSessionEnded}
                        />
                      </motion.div>
                    </TabsContent>
                  ) : null}
                </AnimatePresence>
              </div>
            </Tabs>
          </aside>
        </div>
      </div>
      <GuidedTour label="Session tour" steps={tourSteps} open={tour.open} onClose={tour.close} />
    </main>,
  );
}
