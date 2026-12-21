import type { Metadata } from "next";
import Link from "next/link";

import { LegalLinks, legalLinkClass } from "@/components/legal/LegalPage";
import { PlanCards } from "@/features/pricing/PlanCards";
import { PricingHero } from "@/features/pricing/PricingHero";
import {
  CONTACT_EMAIL,
  PLUS_MONTHLY_PRICE,
  PLUS_YEARLY_PRICE,
  REFUND_WINDOW_DAYS,
  SELLER_LEGAL_NAME,
} from "@/lib/legal";
import { buildDefaultOg, buildDefaultTwitter, toAbsoluteUrl } from "@/lib/seo";

const pageTitle = "Pricing";
const pageDescription =
  "BookJourney is free. Book Journey Plus is a subscription that adds more library rooms, more streak shields and a Plus mark.";

export const metadata: Metadata = {
  title: pageTitle,
  description: pageDescription,
  alternates: { canonical: "/pricing" },
  openGraph: buildDefaultOg({
    url: toAbsoluteUrl("/pricing"),
    title: `${pageTitle} | BookJourney`,
    description: pageDescription,
  }),
  twitter: buildDefaultTwitter({
    title: `${pageTitle} | BookJourney`,
    description: pageDescription,
  }),
};

const SHIELD_STEPS = [
  {
    title: "Read, session after session",
    body: "Your streak counts the sessions of a reading group in a row that you read a turn in. Groups meet on their own schedule, so it counts sessions, not days.",
  },
  {
    title: "Earn a shield every 5 sessions",
    body: "Every 5 sessions in a row gives you a streak shield. Free accounts hold up to 2; Plus holds up to 4.",
  },
  {
    title: "Miss one, keep the streak",
    body: "When you miss a session of your group, a shield is used instead of your streak ending.",
  },
];

const FAQ = [
  {
    q: "Is BookJourney free?",
    a: "Yes. Hosting and joining sessions, the reading queue, streaks, the bookshelf and the reader are all free. Plus only adds extras on top.",
  },
  {
    q: "What does Plus cost?",
    a: `${PLUS_MONTHLY_PRICE} a month or ${PLUS_YEARLY_PRICE} a year, in US dollars. Sales tax or VAT may be added at checkout depending on where you live.`,
  },
  {
    q: "Can I cancel?",
    a: "Yes, any time from the Book Journey Plus page. Your subscription stops renewing, and Plus stays on until the end of the period you paid for.",
  },
  {
    q: "Can I get a refund?",
    a: `Yes. You can ask for a full refund within ${REFUND_WINDOW_DAYS} days of any payment. The Refund Policy explains how.`,
  },
  {
    q: "How does read aloud work?",
    a: "Open a book in the reader on your own and press the microphone. As you read the page out loud, the words you have read turn green and the page turns when you reach its end. Your pages, words and time for that book are saved. It works with EPUB books in browsers that can turn speech into text, such as Chrome, Edge and Safari.",
  },
  {
    q: "Does BookJourney hear or keep my voice?",
    a: "No. Your browser turns your voice into text; in Chrome and Edge that happens on Google's or Microsoft's servers, in Safari on Apple's or on your device. BookJourney only receives how many words and pages you read.",
  },
  {
    q: "What are Plus rooms?",
    a: "The library behind BookJourney comes in rooms with their own walls, shelves, books and lamp light. Everyone gets Library, Study, Attic and Café. Plus adds Midnight, Rosewood, Sage and Ember. Pick one from the palette button at the top of the page. As a Plus host you can also pick the room everyone in your session sees, and its Discord message takes that room's color.",
  },
  {
    q: "What happens if Plus ends?",
    a: "Your streak stays. You keep up to 2 shields, the Free limit, and the extra ones go. A Plus room switches back to Library.",
  },
  {
    q: "Can I subscribe with a guest account?",
    a: "No. Guest accounts are deleted after 14 days without activity, so Plus needs an account signed in with Discord or Aura.",
  },
  {
    q: "Who handles the payment?",
    a: "Paddle.com, our online reseller and the Merchant of Record for all our orders. BookJourney never sees your card details.",
  },
];

export default function PricingPage() {
  return (
    <div className="relative min-h-screen overflow-hidden text-foreground">
      <main className="relative z-10 mx-auto w-full max-w-4xl space-y-10 px-4 py-10 sm:px-6 sm:py-14">
        <Link
          href="/"
          className="inline-flex text-sm text-slate-600 underline underline-offset-4 hover:text-slate-800 dark:text-white/70 dark:hover:text-white"
        >
          &larr; Back to home
        </Link>

        <PricingHero />

        <PlanCards />

        <section className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            How streak shields work
          </h2>
          <ol className="mt-5 grid gap-4 sm:grid-cols-3">
            {SHIELD_STEPS.map((step, index) => (
              <li key={step.title} className="rounded-xl border border-border bg-muted/50 p-4">
                <p className="text-xs font-semibold text-violet-700 dark:text-violet-300">0{index + 1}</p>
                <p className="mt-1 font-medium text-slate-900 dark:text-white">{step.title}</p>
                <p className="mt-1 text-sm leading-6 text-slate-600 dark:text-white/70">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Questions
          </h2>
          <div className="mt-4 divide-y divide-border">
            {FAQ.map((item) => (
              <details key={item.q} className="group py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-slate-900 dark:text-white">
                  {item.q}
                  <span className="text-muted-foreground transition-transform group-open:rotate-45" aria-hidden="true">
                    +
                  </span>
                </summary>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-white/70">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-border bg-card p-6 text-sm leading-6 text-slate-600 shadow-sm sm:p-8 dark:text-white/70">
          <p>
            Our order process is conducted by our online reseller Paddle.com, which is the Merchant of Record for
            all our orders. See the{" "}
            <Link href="/terms" className={legalLinkClass}>
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link href="/refunds" className={legalLinkClass}>
              Refund Policy
            </Link>
            . Questions? Email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className={legalLinkClass}>
              {CONTACT_EMAIL}
            </a>
            . BookJourney is run by {SELLER_LEGAL_NAME}.
          </p>
          <div className="mt-6 border-t border-border pt-4 text-xs">
            <LegalLinks />
          </div>
        </section>
      </main>
    </div>
  );
}
