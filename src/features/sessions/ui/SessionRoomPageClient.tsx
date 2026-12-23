"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BookCheck, PanelRightClose, SearchX, ShieldCheck, UsersRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LoginButton } from "@/features/auth/ui/LoginButton";
import { ParticipantsList } from "@/features/participants/ui/ParticipantsList";
import { buildPremidSessionState } from "@/features/presence/buildPremidSessionState";
import type { PremidSessionState } from "@/features/presence/types";
import { QueueList } from "@/features/queue/ui/QueueList";
import { VoiceRoomPanel } from "@/features/queue/ui/VoiceRoomPanel";
import { useSessionPagePresence } from "@/features/queue/ui/useSessionPagePresence";
import { SessionLookPanel, SessionLookSync } from "@/features/sessions/ui/SessionLookPanel";
import { QueueStatusBar } from "@/features/queue/ui/QueueStatusBar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSessionToasts } from "@/hooks/useSessionToasts";
import { hexToRgba, useThemeGlow } from "@/hooks/useThemeGlow";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import { SessionControlsCard } from "./SessionControlsCard";
import { SessionHeaderCard } from "./SessionHeaderCard";
import { SessionRoomSkeleton, SessionStatePage } from "./SessionStatePage";
import { SessionTopBar } from "./SessionTopBar";
import { SIDEBAR_SHORTCUT_HINT, SessionSidebarRail } from "./SessionSidebarRail";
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
};

type SessionPanel = "queue" | "words" | "people" | "session";

/** Remembers on this device whether the session sidebar was left open or closed. */
const SIDEBAR_KEY = "bj-session-sidebar";
/** Four tabs and the close button share the sidebar's narrowest width. */
const PANEL_TAB = "flex-1 px-1 text-xs @min-[21rem]/panel:px-2 @min-[21rem]/panel:text-sm";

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
}: SessionRoomPageClientProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { isLoading: isAuthLoading, isAuthenticated } = useConvexAuth();
  const { signIn } = useAuthActions();

  const joinSession = useMutation(api.sessions.joinSessionServer);
  const verifySessionPasscode = useMutation(
    api.sessions.verifySessionPasscodeServer,
  );
  const requestPrivateJoin = useMutation(
    api.sessions.requestPrivateSessionJoinServer,
  );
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
  const previousJoinRequestStatus = useRef<
    "pending" | "approved" | "rejected" | null
  >(null);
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
  const [entryPasscode, setEntryPasscode] = useState("");
  const [entryErrorMessage, setEntryErrorMessage] = useState<string | null>(
    null,
  );
  const [isEntrySubmitting, setIsEntrySubmitting] = useState(false);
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

  const sidebarSize = useSidebarSize(isSidebarOpen, setSidebarOpen);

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

  const [isJoiningAsGuest, setIsJoiningAsGuest] = useState(false);
  const [guestJoinError, setGuestJoinError] = useState<string | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const { cardShadow, sectionShadow, orb, isDark } = useThemeGlow();
  const shellStyle = {
    boxShadow: sectionShadow,
    backgroundColor: isDark ? hexToRgba(orb, 0.16) : "rgba(255,255,255,0.24)",
  };
  const shellBackdropStyle = {
    background: isDark
      ? `radial-gradient(70% 56% at 50% 0%, ${hexToRgba(orb, 0.34)}, transparent 72%), linear-gradient(145deg, rgba(15,23,42,0.78), ${hexToRgba(orb, 0.18)} 45%, rgba(15,23,42,0.22))`
      : `radial-gradient(70% 52% at 50% 0%, ${hexToRgba(orb, 0.22)}, transparent 72%), linear-gradient(145deg, rgba(255,255,255,0.8), ${hexToRgba(orb, 0.08)} 45%, rgba(255,255,255,0.42))`,
  };

  useEffect(() => {
    setIsPasscodeVerified(false);
    setPreviewUnlocked(false);
    setEntryPasscode("");
    setEntryErrorMessage(null);
    setActivePanel("queue");
    previousJoinRequestStatus.current = null;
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

  useEffect(() => {
    if (!sessionDetails) {
      return;
    }

    if (sessionDetails.accessType !== "private") {
      previousJoinRequestStatus.current =
        sessionDetails.viewerJoinRequestStatus;
      return;
    }

    const previousStatus = previousJoinRequestStatus.current;
    const currentStatus = sessionDetails.viewerJoinRequestStatus;

    if (previousStatus === "pending" && currentStatus === "approved") {
      toast.success("Host approved your request. You can join now.");
    }

    if (previousStatus === "pending" && currentStatus === "rejected") {
      toast.error("Host rejected your request.");
    }

    previousJoinRequestStatus.current = currentStatus;
  }, [sessionDetails]);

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

  if (isAuthLoading || isDataLoading) {
    return renderWithPremid(<SessionRoomSkeleton />);
  }

  if (!isAuthenticated) {
    return renderWithPremid(
      <main className="relative min-h-screen overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 -z-20"
          style={shellBackdropStyle}
        />
        <div className="relative z-10 mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 sm:py-8">
          <section
            className="rounded-md border border-border bg-card/70 p-4 sm:p-5"
            style={shellStyle}
          >
            <div className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col justify-center gap-5">
              <div>
                <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
                  Enter session
                </h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-white/75">
                  Sign in or continue as guest to open the room.
                </p>
              </div>

              <div className="w-full rounded-md border border-border bg-card p-6 text-center">
                <p className="mb-1 text-sm font-medium text-foreground">
                  Sign in with Discord
                </p>
                <p className="mb-4 text-xs text-muted-foreground">
                  Use a persistent Discord profile and identity.
                </p>
                <LoginButton />
              </div>

              <div className="flex w-full items-center gap-3">
                <div className="h-px flex-1 bg-border" />
                <span className="text-xs text-muted-foreground">or</span>
                <div className="h-px flex-1 bg-border" />
              </div>

              <div className="w-full rounded-md border border-border bg-card p-6">
                <p className="mb-1 text-sm font-medium text-foreground">
                  Join as Guest
                </p>
                <p className="mb-4 text-xs text-muted-foreground">
                  A temporary name and avatar will be created for this session.
                </p>
                <div className="space-y-3">
                  <Button
                    type="button"
                    className="w-full"
                    onClick={() => void handleGuestJoin()}
                    disabled={isJoiningAsGuest}
                  >
                    {isJoiningAsGuest ? "Generating guest..." : "Continue"}
                  </Button>
                  {guestJoinError ? (
                    <p className="text-xs text-red-500">{guestJoinError}</p>
                  ) : null}
                </div>
              </div>

              <Button
                asChild
                variant="ghost"
                className="w-fit px-0 text-slate-600 hover:text-slate-900 dark:text-white/75 dark:hover:text-white"
              >
                <Link href="/">Back to home</Link>
              </Button>
            </div>
          </section>
        </div>
      </main>,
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
        description="The host ended this reading session, so there's nothing to join now. Ask them for the link to the next one."
        actions={[{ label: "Back to home", href: "/", primary: true }]}
      />,
    );
  }

  const details = sessionDetails;

  async function handleGuestJoin() {
    setIsJoiningAsGuest(true);
    setGuestJoinError(null);
    try {
      await signIn("anonymous");
    } catch (error) {
      setGuestJoinError(
        userErrorMessage(error, "Failed to sign in as guest."),
      );
    } finally {
      setIsJoiningAsGuest(false);
    }
  }

  async function handleJoinFromEntryLayer() {
    setIsEntrySubmitting(true);
    setEntryErrorMessage(null);
    try {
      await joinSession({ sessionId: sessionIdAsConvex });
    } catch (error) {
      setEntryErrorMessage(
        userErrorMessage(error, "Failed to join session."),
      );
    } finally {
      setIsEntrySubmitting(false);
    }
  }

  async function handleJoinWithPasscodeFromEntryLayer() {
    const passcode = entryPasscode.trim();
    if (!passcode) {
      setEntryErrorMessage("Passcode is required.");
      return;
    }

    setIsEntrySubmitting(true);
    setEntryErrorMessage(null);
    try {
      const result = await verifySessionPasscode({
        sessionId: sessionIdAsConvex,
        passcode,
      });
      if (!result.verified) {
        setEntryErrorMessage("Invalid passcode.");
        return;
      }
      await joinSession({ sessionId: sessionIdAsConvex });
    } catch (error) {
      setEntryErrorMessage(
        userErrorMessage(error, "Failed to verify passcode."),
      );
    } finally {
      setIsEntrySubmitting(false);
    }
  }

  async function handleRequestPrivateAccessFromEntryLayer() {
    setIsEntrySubmitting(true);
    setEntryErrorMessage(null);
    try {
      await requestPrivateJoin({ sessionId: sessionIdAsConvex });
      toast.success("Access request sent to host.");
    } catch (error) {
      setEntryErrorMessage(
        userErrorMessage(error, "Failed to send join request."),
      );
    } finally {
      setIsEntrySubmitting(false);
    }
  }

  const isSessionEnded = details.session.status === "ended";
  const currentReader = safeQueue.find((item) => item.status === "reading");
  const isHostOrMod = details.isHost || details.isModerator;
  const isPublicSession = details.accessType === "public";
  const isPasscodeSession = details.accessType === "passcode";
  const isPrivateSession = details.accessType === "private";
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
  const accessLabel = isPublicSession
    ? "Public"
    : isPasscodeSession
      ? "Passcode"
      : "Private";
  const sessionTitle = details.session.title ?? details.session.bookTitle;
  const hostLabel = details.hostName ?? "Unknown host";
  const activeQueueCount = safeQueue.filter(
    (item) => item.status !== "done",
  ).length;
  const baseTransition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.56, ease: [0.22, 1, 0.36, 1] as const };
  const containerVariants = prefersReducedMotion
    ? {
        hidden: { opacity: 1 },
        show: { opacity: 1 },
      }
    : {
        hidden: { opacity: 0, y: 18 },
        show: {
          opacity: 1,
          y: 0,
          transition: {
            ...baseTransition,
            staggerChildren: 0.08,
            delayChildren: 0.04,
          },
        },
      };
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
    return renderWithPremid(
      <main className="relative min-h-screen overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 -z-20"
          style={shellBackdropStyle}
        />
        <div className="relative z-10 mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
          <section
            className="rounded-md border border-border bg-card/70 p-4 sm:p-5"
            style={shellStyle}
          >
            <motion.div
              className="mx-auto grid min-h-[70vh] items-center gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]"
              variants={containerVariants}
              initial="hidden"
              animate="show"
            >
              <motion.div className="space-y-4" variants={itemVariants}>
                <motion.div
                  className="flex flex-wrap items-center gap-2"
                  variants={itemVariants}
                >
                  <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-card px-3 py-1 text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                    <ShieldCheck className="size-3.5 text-indigo-500" />
                    {accessLabel}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-card px-3 py-1 text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                    <UsersRound className="size-3.5 text-indigo-500" />
                    {safeParticipants.length} member
                    {safeParticipants.length === 1 ? "" : "s"}
                  </span>
                </motion.div>

                <motion.div variants={itemVariants}>
                  <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
                    {sessionTitle}
                  </h1>
                  <p className="mt-2 max-w-xl text-sm text-slate-600 dark:text-white/75">
                    {isPublicSession
                      ? "Public session: you can preview or join immediately."
                      : isPasscodeSession
                        ? "This room uses a passcode before entry."
                        : "Private session: join requests wait for host approval."}
                  </p>
                </motion.div>

                <motion.div
                  className="grid gap-3 sm:grid-cols-3"
                  variants={itemVariants}
                >
                  <motion.div
                    className="rounded-md border border-border bg-card px-4 py-3"
                    variants={itemVariants}
                  >
                    <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                      Host
                    </p>
                    <p className="mt-2 text-sm font-semibold text-foreground">
                      {hostLabel}
                    </p>
                  </motion.div>
                  <motion.div
                    className="rounded-md border border-border bg-card px-4 py-3"
                    variants={itemVariants}
                  >
                    <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                      Queue
                    </p>
                    <p className="mt-2 text-sm font-semibold text-foreground">
                      {activeQueueCount} active
                    </p>
                  </motion.div>
                  <motion.div
                    className="rounded-md border border-border bg-card px-4 py-3"
                    variants={itemVariants}
                  >
                    <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground">
                      Status
                    </p>
                    <p className="mt-2 text-sm font-semibold text-foreground">
                      {currentReader
                        ? `${currentReader.name} reading`
                        : "Ready to start"}
                    </p>
                  </motion.div>
                </motion.div>
              </motion.div>

              <motion.div className="relative" variants={itemVariants}>
                <motion.div
                  className="pointer-events-none absolute inset-x-[10%] top-6 -z-10 h-40 rounded-full"
                  style={{
                    background: `radial-gradient(circle, ${hexToRgba(orb, isDark ? 0.22 : 0.18)} 0%, transparent 72%)`,
                  }}
                  variants={glowVariants}
                  initial="initial"
                  animate="animate"
                />
                <Card
                  className="w-full border-border bg-card"
                  style={{ boxShadow: cardShadow }}
                >
                  <CardHeader className="space-y-2">
                    <CardTitle className="text-xl">Enter room</CardTitle>
                    <p className="text-sm text-muted-foreground">
                      {isPublicSession
                        ? "Choose whether to join now or preview first."
                        : isPasscodeSession
                          ? "Verify the session passcode to continue."
                          : "Request access or enter once the host approves you."}
                    </p>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {isPublicSession ? (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Button
                          type="button"
                          onClick={() => {
                            void handleJoinFromEntryLayer();
                          }}
                          disabled={isEntrySubmitting}
                          className="w-full sm:w-auto"
                        >
                          {isEntrySubmitting ? "Joining..." : "Join session"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setPreviewUnlocked(true);
                          }}
                          disabled={isEntrySubmitting}
                          className="w-full sm:w-auto"
                        >
                          Preview session
                        </Button>
                      </div>
                    ) : null}

                    {isPasscodeSession ? (
                      <div className="space-y-3">
                        <Input
                          value={entryPasscode}
                          onChange={(event) =>
                            setEntryPasscode(event.target.value)
                          }
                          placeholder="Enter session passcode"
                          type="password"
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              void handleJoinWithPasscodeFromEntryLayer();
                            }
                          }}
                        />
                        <Button
                          type="button"
                          onClick={() => {
                            void handleJoinWithPasscodeFromEntryLayer();
                          }}
                          disabled={isEntrySubmitting}
                          className="w-full sm:w-auto"
                        >
                          {isEntrySubmitting
                            ? "Checking..."
                            : "Verify and join"}
                        </Button>
                      </div>
                    ) : null}

                    {isPrivateSession ? (
                      <div className="space-y-3">
                        {details.viewerJoinRequestStatus === "approved" ? (
                          <Button
                            type="button"
                            onClick={() => {
                              void handleJoinFromEntryLayer();
                            }}
                            disabled={isEntrySubmitting}
                            className="w-full sm:w-auto"
                          >
                            {isEntrySubmitting ? "Joining..." : "Join session"}
                          </Button>
                        ) : details.viewerJoinRequestStatus === "pending" ? (
                          <p className="text-sm text-muted-foreground">
                            Your request is pending host approval.
                          </p>
                        ) : (
                          <Button
                            type="button"
                            onClick={() => {
                              void handleRequestPrivateAccessFromEntryLayer();
                            }}
                            disabled={isEntrySubmitting}
                            className="w-full sm:w-auto"
                          >
                            {isEntrySubmitting
                              ? "Sending..."
                              : "Request access"}
                          </Button>
                        )}
                      </div>
                    ) : null}

                    {entryErrorMessage ? (
                      <p className="text-xs text-red-500">
                        {entryErrorMessage}
                      </p>
                    ) : null}
                    {isPrivateSession &&
                    details.viewerJoinRequestStatus === "rejected" ? (
                      <p className="text-xs text-muted-foreground">
                        Host rejected your previous request. You can send a new
                        one.
                      </p>
                    ) : null}
                    <Button asChild variant="ghost">
                      <Link href="/dashboard">Back to dashboard</Link>
                    </Button>
                  </CardContent>
                </Card>
              </motion.div>
            </motion.div>
          </section>
        </div>
      </main>,
    );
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

        {!tour.seen && !tour.open && !isSessionEnded ? (
          <TourInvite onStart={showTour} onDismiss={tour.dismiss} />
        ) : null}

        {isSessionEnded ? <SessionStreakNote sessionId={sessionIdAsConvex} /> : null}

        {/* One screen on wide displays: the book on the left, one sidebar on the right.
            Closed, the sidebar shrinks to a slim column of the people in the room.
            The handle between them sets how wide each is. */}
        <div
          ref={sidebarSize.gridRef}
          style={sidebarSize.gridStyle}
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

          <SidebarSplitter {...sidebarSize.splitter} />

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
            className={
              isSidebarOpen
                ? "@container/panel flex min-h-0 flex-col overflow-hidden rounded-md border border-border bg-card/92 shadow-sm backdrop-blur-sm animate-in fade-in slide-in-from-right-3 duration-300"
                : "hidden"
            }
          >
            <Tabs
              value={activePanel}
              onValueChange={(value) => setActivePanel(value as SessionPanel)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="m-2 mb-0 flex shrink-0 items-center gap-1">
                <TabsList className="w-auto min-w-0 flex-1 rounded-md bg-muted p-1">
                  <TabsTrigger value="queue" className={PANEL_TAB}>
                    Queue
                    {activeQueueCount > 0 ? (
                      <span className="ml-1 hidden rounded-sm bg-primary/15 px-1.5 text-[11px] tabular-nums @min-[21rem]/panel:inline">
                        {activeQueueCount}
                      </span>
                    ) : null}
                  </TabsTrigger>
                  <TabsTrigger value="words" className={PANEL_TAB} data-tour="session-words">
                    Words
                  </TabsTrigger>
                  <TabsTrigger value="people" className={PANEL_TAB}>
                    People
                  </TabsTrigger>
                  <TabsTrigger value="session" className={PANEL_TAB}>
                    Session
                  </TabsTrigger>
                </TabsList>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => toggleSidebarFromUi(false)}
                  aria-label={`Close the session sidebar (${SIDEBAR_SHORTCUT_HINT})`}
                  aria-controls="session-sidebar"
                  aria-expanded={isSidebarOpen}
                  title={`Close the sidebar (${SIDEBAR_SHORTCUT_HINT})`}
                  className="shrink-0 text-muted-foreground hover:text-foreground"
                >
                  <PanelRightClose className="size-4" />
                </Button>
              </div>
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
