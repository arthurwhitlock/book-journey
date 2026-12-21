"use client";

import type { Package } from "@revenuecat/purchases-js";
import { useAction, useConvexAuth, useQuery } from "convex/react";
import { ArrowLeft, Check, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LoginButton } from "@/features/auth/ui/LoginButton";
import {
  REVENUECAT_WEB_API_KEY,
  isUserCancelled,
  packageLabel,
  packagePrice,
  purchasesFor,
  sortPackages,
} from "@/features/plus/lib/revenueCat";
import { useThemeGlow } from "@/hooks/useThemeGlow";
import { userErrorMessage } from "@/lib/errorMessage";
import { api } from "../../../../convex/_generated/api";

const PERKS = [
  "Read aloud: read a book out loud on your own, and the words you read are marked as you go, with your pages, words and time saved.",
  "4 extra reading rooms to customize your library: Midnight, Rosewood, Sage and Ember.",
  "Session looks: pick the room everyone in your session sees, and its Discord message takes that room's color.",
  "Hold up to 4 streak shields instead of 2, so a busy week doesn't end your reading streak.",
  "A ✦ Plus mark next to your name in the reading queue, on the site and in Discord.",
  "Reading together always stays free, with or without Plus.",
];

type StoreState =
  | { status: "idle" | "loading" }
  | { status: "ready"; packages: Package[]; managementUrl: string | null }
  | { status: "error"; message: string };

export default function PlusPageClient() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const plus = useQuery(api.plus.getMyPlus, isAuthenticated ? {} : "skip");
  const refreshMine = useAction(api.plus.refreshMine);
  const { sectionShadow, cardShadow } = useThemeGlow();
  const [store, setStore] = useState<StoreState>({ status: "idle" });
  const [buying, setBuying] = useState<string | null>(null);

  const profileId = plus?.profileId ?? null;
  const canBuy = Boolean(REVENUECAT_WEB_API_KEY) && Boolean(plus?.canSubscribe) && profileId !== null;

  const loadStore = useCallback(async (appUserId: string) => {
    setStore({ status: "loading" });
    try {
      const purchases = await purchasesFor(appUserId);
      const [offerings, customerInfo] = await Promise.all([
        purchases.getOfferings(),
        purchases.getCustomerInfo(),
      ]);
      setStore({
        status: "ready",
        packages: sortPackages(offerings.current?.availablePackages ?? []),
        managementUrl: customerInfo.managementURL,
      });
    } catch (error) {
      setStore({ status: "error", message: userErrorMessage(error, "Couldn't load Plus right now.") });
    }
  }, []);

  useEffect(() => {
    if (!canBuy || !profileId) return;
    void loadStore(profileId);
    // Picks up a purchase even when the webhook hasn't arrived yet.
    refreshMine({}).catch(() => undefined);
  }, [canBuy, profileId, loadStore, refreshMine]);

  async function buy(pkg: Package) {
    if (!profileId) return;
    setBuying(pkg.identifier);
    try {
      const purchases = await purchasesFor(profileId);
      await purchases.purchase({
        rcPackage: pkg,
        selectedLocale: typeof navigator !== "undefined" ? navigator.language : undefined,
      });
      const { active } = await refreshMine({});
      toast.success(active ? "Welcome to Plus!" : "Payment received. Plus turns on in a moment.");
      void loadStore(profileId);
    } catch (error) {
      if (!(await isUserCancelled(error))) {
        toast.error(userErrorMessage(error, "The purchase didn't go through."));
      }
    } finally {
      setBuying(null);
    }
  }

  const shell = (children: React.ReactNode) => (
    <main className="relative min-h-screen overflow-hidden">
      <div className="relative z-10 mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        <section
          className="space-y-6 rounded-md border border-border bg-card p-5 animate-in fade-in zoom-in-95 duration-500 sm:p-7"
          style={{ boxShadow: sectionShadow }}
        >
          <div className="flex items-center gap-3">
            <Link
              href="/settings"
              aria-label="Back to settings"
              className="rounded-sm p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
            </Link>
            <h1 className="inline-flex items-center gap-2 font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
              <Sparkles className="size-5 text-violet-600 dark:text-violet-400" aria-hidden="true" />
              BookJourney Plus
            </h1>
          </div>
          <Card className="border-border bg-card" style={{ boxShadow: cardShadow }}>
            <CardHeader>
              <CardTitle className="text-base">What you get</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm text-muted-foreground">
                {PERKS.map((perk) => (
                  <li key={perk} className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>{perk}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          {children}
        </section>
      </div>
    </main>
  );

  if (isLoading || (isAuthenticated && plus === undefined)) {
    return shell(<p className="text-sm text-muted-foreground">Loading...</p>);
  }

  if (!isAuthenticated || !plus) {
    return shell(
      <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
        <p>Sign in to get Plus.</p>
        <LoginButton />
      </div>,
    );
  }

  if (plus.active) {
    const until = plus.expiresAt ? new Date(plus.expiresAt).toLocaleDateString() : null;
    const manageUrl = store.status === "ready" ? store.managementUrl : null;
    return shell(
      <div className="space-y-3 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">You&apos;re a Plus member. Thank you!</p>
        {until ? <p>Your current period runs until {until}.</p> : null}
        {manageUrl ? (
          <Button asChild variant="outline" size="sm">
            <a href={manageUrl} target="_blank" rel="noopener noreferrer">
              Manage or cancel
            </a>
          </Button>
        ) : null}
        <p className="text-xs">
          Deleting your BookJourney account doesn&apos;t cancel Plus, so cancel it here first.
        </p>
      </div>,
    );
  }

  if (!REVENUECAT_WEB_API_KEY) {
    return shell(<p className="text-sm text-muted-foreground">Plus isn&apos;t open yet. Check back soon.</p>);
  }

  if (!plus.canSubscribe) {
    return shell(
      <p className="text-sm text-muted-foreground">
        Guest accounts are deleted after 14 quiet days, so Plus needs a lasting account.{" "}
        <Link href="/settings" className="font-medium text-foreground underline underline-offset-4">
          Connect Discord in Settings
        </Link>{" "}
        first, then come back here.
      </p>,
    );
  }

  return shell(
    <div className="space-y-3">
      {store.status === "error" ? (
        <p className="text-sm text-red-700 dark:text-red-400">{store.message}</p>
      ) : null}
      {store.status === "ready" && store.packages.length === 0 ? (
        <p className="text-sm text-muted-foreground">Plus isn&apos;t open yet. Check back soon.</p>
      ) : null}
      {store.status !== "ready" && store.status !== "error" ? (
        <p className="text-sm text-muted-foreground">Loading prices...</p>
      ) : null}
      {store.status === "ready"
        ? store.packages.map((pkg) => (
            <div
              key={pkg.identifier}
              className="flex items-center justify-between gap-3 rounded-md border border-border p-3"
            >
              <div>
                <p className="text-sm font-medium text-foreground">{packageLabel(pkg)}</p>
                <p className="text-xs text-muted-foreground">{packagePrice(pkg)}</p>
              </div>
              <Button size="sm" disabled={buying !== null} onClick={() => void buy(pkg)}>
                {buying === pkg.identifier ? "Opening..." : "Subscribe"}
              </Button>
            </div>
          ))
        : null}
      <p className="text-xs text-muted-foreground">
        Payments are handled by Paddle, our reseller and Merchant of Record. You can cancel any time, and Plus stays on
        until the end of the period you paid for. See the{" "}
        <Link href="/terms" className="underline underline-offset-4">
          Terms of Service
        </Link>{" "}
        and{" "}
        <Link href="/refunds" className="underline underline-offset-4">
          Refund Policy
        </Link>
        .
      </p>
    </div>,
  );
}
