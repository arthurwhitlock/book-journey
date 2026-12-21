import type { Metadata } from "next";

import PlusPageClient from "@/features/plus/ui/PlusPageClient";
import { buildDefaultOg, buildDefaultTwitter, toAbsoluteUrl } from "@/lib/seo";

const plusTitle = "BookJourney Plus";
const plusDescription =
  "Support BookJourney and get more streak shields and a supporter mark. Reading together stays free.";

export const metadata: Metadata = {
  title: plusTitle,
  description: plusDescription,
  alternates: {
    canonical: "/plus",
  },
  openGraph: buildDefaultOg({
    url: toAbsoluteUrl("/plus"),
    title: `${plusTitle} | BookJourney`,
    description: plusDescription,
  }),
  twitter: buildDefaultTwitter({
    title: `${plusTitle} | BookJourney`,
    description: plusDescription,
  }),
};

export default function PlusPage() {
  return <PlusPageClient />;
}
