import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { SoloReader } from "@/features/reader/ui/SoloReader";
import { buildDefaultOg, buildDefaultTwitter, toAbsoluteUrl } from "@/lib/seo";

const description =
  "Open your own PDF or EPUB in the browser. Files stay on your device. Screen share view makes pages easy to read on Discord.";

export const metadata: Metadata = {
  title: "Reader",
  description,
  alternates: { canonical: "/read" },
  openGraph: buildDefaultOg({
    url: toAbsoluteUrl("/read"),
    title: "Reader | BookJourney",
    description,
  }),
  twitter: buildDefaultTwitter({ title: "Reader | BookJourney", description }),
};

export default function ReadPage() {
  return (
    <main
      id="main-content"
      // The host view takes the same room on the screen as a session. A book read alone fills it.
      className="group/read relative z-10 mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-4 px-4 py-6 sm:px-6 sm:py-8 has-[[data-book-open]]:h-dvh has-[[data-book-open]]:min-h-0 has-[[data-book-open]]:gap-2 has-[[data-book-open]]:px-2 has-[[data-book-open]]:py-2 sm:has-[[data-book-open]]:px-3 has-[[data-host-view]]:max-w-[1680px] has-[[data-host-view]]:gap-2 has-[[data-host-view]]:px-2 has-[[data-host-view]]:py-2 sm:has-[[data-host-view]]:px-3 lg:has-[[data-host-view]]:h-dvh lg:has-[[data-host-view]]:min-h-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 group-has-[[data-book-open]]/read:hidden">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">
            Reader
          </h1>
          <p className="mt-1 text-base text-muted-foreground">
            Read a PDF or EPUB on its own, or open one inside a session room.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="rounded-md text-sm font-medium text-foreground underline underline-offset-4"
        >
          Back to dashboard
        </Link>
      </div>
      <Suspense fallback={null}>
        <SoloReader />
      </Suspense>
    </main>
  );
}
