import type { Metadata } from "next";

import FreeBooksPageClient from "@/features/freeBooks/FreeBooksPageClient";
import { buildDefaultOg, buildDefaultTwitter, toAbsoluteUrl } from "@/lib/seo";

const pageTitle = "Free books";
const pageDescription = "Public-domain classics from Project Gutenberg, put on your BookJourney shelf in one tap.";

export const metadata: Metadata = {
  title: pageTitle,
  description: pageDescription,
  alternates: { canonical: "/books" },
  openGraph: buildDefaultOg({ url: toAbsoluteUrl("/books"), title: `${pageTitle} | BookJourney`, description: pageDescription }),
  twitter: buildDefaultTwitter({ title: `${pageTitle} | BookJourney`, description: pageDescription }),
};

export default function FreeBooksPage() {
  return <FreeBooksPageClient />;
}
