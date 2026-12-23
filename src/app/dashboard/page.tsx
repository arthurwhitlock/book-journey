"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { BookOpen, CircleHelp, Library, LayoutList, LogOut } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ThemePicker } from "@/components/background/ThemePicker";
import { useBackgroundTheme } from "@/components/background/BackgroundProvider";
import { LoginButton } from "@/features/auth/ui/LoginButton";
import { ThemeToggle } from "@/features/dashboard/ui/ThemeToggle";
import { signInLabel } from "@/features/auth/lib/signInLabel";
import { MyBooksList } from "@/features/dashboard/ui/MyBooksList";
import { ShelfDashboard } from "@/features/dashboard/ui/ShelfDashboard";
import { SessionsDashboardSection } from "@/features/sessions/ui/SessionsDashboardSection";
import { dashboardTour } from "@/features/tour/dashboardTour";
import { GuidedTour } from "@/features/tour/ui/GuidedTour";
import { useTour } from "@/features/tour/useTour";
import { MyStreaksCard } from "@/features/streaks/ui/MyStreaks";
import { Separator } from "@/components/ui/separator";
import { useSignOutAction } from "@/features/auth/hooks/useSignOutAction";
import { useThemeGlow } from "@/hooks/useThemeGlow";
import { cn } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";
import { userErrorMessage } from "@/lib/errorMessage";

type DashboardLayout = "shelves" | "list";
const LAYOUT_STORAGE_KEY = "bj-dashboard-layout";
/** The tour opens by itself only for accounts this new; everyone else has the button. */
const NEW_READER_MS = 7 * 24 * 60 * 60 * 1000;
/** Lets the shelves and the bars come in before the tour points at them. */
const TOUR_DELAY_MS = 1200;

/**
 * The shelves need a wide screen, motion and the 3D room. Phones, reduced
 * motion and browsers without WebGL keep the plain list.
 */
function useShelvesFit() {
  const [fits, setFits] = useState(false);
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 900px)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setFits(wide.matches && !reduced.matches);
    update();
    wide.addEventListener("change", update);
    reduced.addEventListener("change", update);
    return () => {
      wide.removeEventListener("change", update);
      reduced.removeEventListener("change", update);
    };
  }, []);
  return fits;
}

export default function DashboardPage() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { cardShadow } = useThemeGlow();
  const upsertCurrentUser = useMutation(api.users.upsertCurrentUser);
  const { signOutCurrentUser } = useSignOutAction();
  const profile = useQuery(
    api.users.getCurrentUser,
    isAuthenticated ? {} : "skip"
  );
  const [profileSyncError, setProfileSyncError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const syncStartedRef = useRef(false);
  const { can3D, show3D, failed3D, view, setView, retry3D } = useBackgroundTheme();
  const shelvesFit = useShelvesFit();
  const [layout, setLayout] = useState<DashboardLayout>("shelves");

  useEffect(() => {
    try {
      if (localStorage.getItem(LAYOUT_STORAGE_KEY) === "list") setLayout("list");
    } catch {
      // Storage can be blocked; the default stays.
    }
  }, []);

  function chooseLayout(next: DashboardLayout) {
    setLayout(next);
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, next);
    } catch {
      // Storage can be blocked; the choice lasts for this visit.
    }
    if (next !== "shelves") return;
    // Shelves live in the 3D room: turn it on, or start it again if it stopped.
    if (view !== "3d") setView("3d");
    else if (failed3D) retry3D();
  }

  const canShelves = can3D && shelvesFit;
  const shelfMode = canShelves && layout === "shelves" && show3D;

  useEffect(() => {
    if (!isAuthenticated) {
      syncStartedRef.current = false;
      setProfileSyncError(null);
      return;
    }

    if (syncStartedRef.current) {
      return;
    }

    syncStartedRef.current = true;

    async function syncProfile() {
      try {
        await upsertCurrentUser({});
      } catch (error) {
        const message =
          userErrorMessage(error, "Failed to sync profile.");
        setProfileSyncError(message);
      }
    }

    void syncProfile();
  }, [isAuthenticated, upsertCurrentUser]);

  const tour = useTour("dashboard");
  const isGuest = Boolean(profile?.isGuest);
  const tourSteps = useMemo(() => dashboardTour({ shelves: shelfMode, isGuest }), [shelfMode, isGuest]);
  const joinedAt = profile?.createdAt;
  const { seen: tourSeen, start: startTour } = tour;
  useEffect(() => {
    if (joinedAt === undefined) return;
    const asked = new URLSearchParams(window.location.search).has("tour");
    if (!asked && (tourSeen || Date.now() - joinedAt > NEW_READER_MS)) return;
    const timer = window.setTimeout(() => {
      // Asked for once: a refresh later doesn't start it again.
      if (asked) window.history.replaceState(null, "", window.location.pathname);
      startTour();
    }, TOUR_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [joinedAt, tourSeen, startTour]);

  async function handleSignOut() {
    setIsSigningOut(true);

    try {
      await signOutCurrentUser();
    } finally {
      setIsSigningOut(false);
    }
  }

  if (isLoading) {
    return (
      <main className="relative min-h-screen overflow-hidden px-4 py-10">
        <div className="mx-auto flex min-h-[80vh] w-full max-w-4xl items-center justify-center rounded-lg border border-border bg-card/90 p-6 text-sm text-muted-foreground">
          Loading dashboard...
        </div>
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <main className="relative min-h-screen overflow-hidden px-4 py-10">
        <div className="mx-auto flex min-h-[80vh] w-full max-w-4xl flex-col items-center justify-center gap-3 rounded-lg border border-border bg-card/90 p-6 text-center">
          <p className="text-sm text-muted-foreground">
            You are not signed in.
          </p>
          <LoginButton />
          <Link
            href="/"
            className="text-sm font-medium text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Back to home
          </Link>
        </div>
      </main>
    );
  }

  const userName = (profile?.displayName || profile?.name) ?? "reader";
  const userImage = profile?.displayImage || profile?.image;
  const initials = userName.slice(0, 1).toUpperCase();

  return (
    <main className={cn("relative min-h-screen", shelfMode && "pointer-events-none")}>
      <div
        className={cn(
          "relative z-10 mx-auto w-full max-w-[1440px]",
          shelfMode ? "px-4 pt-4 sm:px-6" : "px-4 py-6 sm:px-8 sm:py-10",
        )}
      >
        {shelfMode ? (
          // Over the room: one strip of card stock, like the notebook and the bars below.
          <header
            data-book-avoid="top"
            className="bj-paper bj-paper-bar bj-drop pointer-events-auto flex items-center justify-between gap-4 px-4 py-2"
          >
            <div className="flex min-w-0 items-baseline gap-3">
              <p className="shrink-0 text-[0.68rem] font-semibold uppercase tracking-[0.2em] text-[var(--paper-soft)]">
                BookJourney
              </p>
              <h1 className="truncate font-display text-xl font-medium tracking-tight">
                Welcome, {userName}
              </h1>
              {profileSyncError ? (
                <p className="truncate text-xs text-[var(--paper-soft)]" title={profileSyncError}>
                  Profile sync warning
                </p>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-nowrap items-center gap-0.5 whitespace-nowrap">
              <Button type="button" variant="ghost" size="sm" onClick={() => chooseLayout("list")}>
                <LayoutList className="size-4" aria-hidden="true" />
                List view
              </Button>
              <Button asChild variant="ghost" size="sm">
                <Link href="/read">
                  <BookOpen className="size-4" aria-hidden="true" />
                  Reader
                </Link>
              </Button>
              <ThemePicker />
              <ThemeToggle />
              <Button type="button" variant="ghost" size="icon" onClick={tour.start} aria-label="Take the tour" title="Take the tour">
                <CircleHelp className="size-4" aria-hidden="true" />
              </Button>
              <span className="bj-bar-rule" aria-hidden="true" />
              <Link
                href="/settings"
                data-tour="profile"
                className="bj-tool inline-flex h-8 min-w-0 items-center gap-2 px-2"
              >
                <Avatar size="sm" className="ring-1 ring-[rgba(43,31,20,0.2)]">
                  <AvatarImage src={userImage ?? undefined} alt={userName} />
                  <AvatarFallback>{initials}</AvatarFallback>
                </Avatar>
                <span className="max-w-36 truncate text-sm">{userName}</span>
                <span className="bj-bar-label hidden xl:inline">
                  {signInLabel(profile)}
                </span>
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isSigningOut}
                onClick={() => {
                  void handleSignOut();
                }}
              >
                <LogOut className="size-4" aria-hidden="true" />
                {isSigningOut ? "Signing out..." : "Sign out"}
              </Button>
            </div>
          </header>
        ) : (
        <header
          className={cn(
            "bj-drop flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between",
          )}
        >
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
              BookJourney
            </p>
            <h1 className="mt-2 font-display text-4xl font-medium tracking-tight text-foreground">
              Welcome, {userName}
            </h1>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            {canShelves ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => chooseLayout(shelfMode ? "list" : "shelves")}
              >
                {shelfMode ? (
                  <LayoutList className="size-4" aria-hidden="true" />
                ) : (
                  <Library className="size-4" aria-hidden="true" />
                )}
                {shelfMode ? "List view" : "Shelf view"}
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link href="/read">
                <BookOpen className="size-4" aria-hidden="true" />
                Reader
              </Link>
            </Button>
            <ThemePicker />
            <ThemeToggle />
            <Link
              href="/settings"
              data-tour="profile"
              className="inline-flex h-9 min-w-0 items-center gap-2 rounded-md border border-border bg-card/90 px-2 transition-colors hover:bg-card"
              style={{ boxShadow: cardShadow }}
            >
              <Avatar size="sm" className="ring-1 ring-border">
                <AvatarImage src={userImage ?? undefined} alt={userName} />
                <AvatarFallback>{initials}</AvatarFallback>
              </Avatar>
              <span className="max-w-36 truncate text-sm font-medium text-foreground">
                {userName}
              </span>
              <Badge variant="secondary" className="hidden rounded-sm px-1.5 py-0 text-xs sm:inline-flex">
                {signInLabel(profile)}
              </Badge>
            </Link>
            <Button
              type="button"
              variant="ghost"
              disabled={isSigningOut}
              onClick={() => {
                void handleSignOut();
              }}
            >
              {isSigningOut ? "Signing out..." : "Sign out"}
            </Button>
          </div>
        </header>
        )}

        {shelfMode ? (
          <ShelfDashboard
            isGuest={profile === undefined ? undefined : Boolean(profile?.isGuest)}
            onUseList={() => chooseLayout("list")}
          />
        ) : (
        <>
        <Separator className="my-6 bg-border" />

        {/* Books first, as in Shelf view. Sessions take the full width; the side column holds tips and support. */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <MyBooksList isGuest={profile === undefined ? undefined : Boolean(profile?.isGuest)} />
          <SessionsDashboardSection
            isGuest={profile === undefined ? undefined : Boolean(profile?.isGuest)}
          />

          <MyStreaksCard />

          <Card
            className="animate-in fade-in slide-in-from-bottom-2 [animation-delay:200ms] animation-duration-[500ms] fill-mode-[both] gap-4 border border-border bg-card/90 py-5 lg:col-span-12"
            style={{ boxShadow: cardShadow }}
          >
            <CardHeader className="px-5">
              <CardTitle className="font-display text-lg font-medium">Quick tips</CardTitle>
              <CardAction>
                <Button type="button" size="sm" variant="outline" onClick={tour.start}>
                  <CircleHelp className="size-4" aria-hidden="true" />
                  Take the tour
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="px-5">
              <ul className="space-y-2 text-sm leading-6 text-muted-foreground">
                <li>Share the session link to invite readers.</li>
                <li>The queue updates live, so everyone sees whose turn it is.</li>
                <li>Sessions are deleted after 7 days by default.</li>
              </ul>
            </CardContent>
            <CardFooter className="px-5 text-xs text-muted-foreground">
              {profileSyncError
                ? `Profile sync warning: ${profileSyncError}`
                : "Live sync is on"}
            </CardFooter>
          </Card>
        </div>
        </>
        )}
      </div>
      <GuidedTour label="Dashboard tour" steps={tourSteps} open={tour.open} onClose={tour.close} />
    </main>
  );
}
