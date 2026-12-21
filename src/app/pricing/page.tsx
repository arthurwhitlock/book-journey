import type { Metadata } from "next";
import Link from "next/link";

import { LegalPage, LegalSection, legalLinkClass } from "@/components/legal/LegalPage";
import {
  CONTACT_EMAIL,
  LEGAL_LAST_UPDATED,
  PLUS_MONTHLY_PRICE,
  PLUS_YEARLY_PRICE,
  REFUND_WINDOW_DAYS,
  SELLER_LEGAL_NAME,
} from "@/lib/legal";
import { buildDefaultOg, buildDefaultTwitter, toAbsoluteUrl } from "@/lib/seo";

const pageTitle = "Pricing";
const pageDescription = "BookJourney is free. Book Journey Plus is an optional subscription that adds more streak shields and a supporter mark.";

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

const FREE = [
  "Host and join reading sessions",
  "The reading queue, on the site and in Discord",
  "Reading streaks with up to 2 streak shields",
  "Your bookshelf",
];

const PLUS = [
  "Everything in Free",
  "Up to 4 streak shields instead of 2",
  "A ✦ supporter mark next to your name in the queue, on the site and in Discord",
  "Helps keep BookJourney running",
];

function Plan({ name, price, note, items }: { name: string; price: string; note: string; items: string[] }) {
  return (
    <div className="rounded-md border border-border p-4">
      <p className="text-base font-semibold text-slate-900 dark:text-white">{name}</p>
      <p className="mt-1 text-slate-900 dark:text-white">{price}</p>
      <p className="text-xs text-slate-600 dark:text-white/60">{note}</p>
      <ul className="mt-3 list-inside list-disc space-y-1">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export default function PricingPage() {
  return (
    <LegalPage title="Pricing" updated={LEGAL_LAST_UPDATED}>
      <p>
        Reading together on BookJourney is free and always will be. Book Journey Plus is an
        optional subscription for readers who want a few extras and want to support the site.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Plan name="Free" price="$0" note="No account fees, ever." items={FREE} />
        <Plan
          name="Book Journey Plus"
          price={`${PLUS_MONTHLY_PRICE} a month or ${PLUS_YEARLY_PRICE} a year`}
          note="Renews automatically until you cancel."
          items={PLUS}
        />
      </div>
      <LegalSection title="How payment works">
        <p>
          Prices are in US dollars. Sales tax or VAT may be added at checkout depending on where
          you live. Our order process is conducted by our online reseller Paddle.com, which is the
          Merchant of Record for all our orders.
        </p>
        <p>
          You can cancel any time, and Plus stays on until the end of the period you paid for. See
          the{" "}
          <Link href="/refunds" className={legalLinkClass}>
            Refund Policy
          </Link>{" "}
          for refunds within {REFUND_WINDOW_DAYS} days, and the{" "}
          <Link href="/terms" className={legalLinkClass}>
            Terms of Service
          </Link>{" "}
          for the full terms.
        </p>
        <p>
          To subscribe, sign in and open{" "}
          <Link href="/plus" className={legalLinkClass}>
            Book Journey Plus
          </Link>
          . Questions? Email{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className={legalLinkClass}>
            {CONTACT_EMAIL}
          </a>
          . BookJourney is run by {SELLER_LEGAL_NAME}.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
