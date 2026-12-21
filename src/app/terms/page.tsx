import type { Metadata } from "next";
import Link from "next/link";

import { LegalPage, LegalSection, legalLinkClass } from "@/components/legal/LegalPage";
import {
  CONTACT_EMAIL,
  LEGAL_LAST_UPDATED,
  PLUS_MONTHLY_PRICE,
  PLUS_YEARLY_PRICE,
  SELLER_LEGAL_NAME,
} from "@/lib/legal";
import { buildDefaultOg, buildDefaultTwitter, toAbsoluteUrl } from "@/lib/seo";

const pageTitle = "Terms of Service";
const pageDescription = "The terms for using BookJourney and for the optional Book Journey Plus subscription.";

export const metadata: Metadata = {
  title: pageTitle,
  description: pageDescription,
  alternates: { canonical: "/terms" },
  openGraph: buildDefaultOg({
    url: toAbsoluteUrl("/terms"),
    title: `${pageTitle} | BookJourney`,
    description: pageDescription,
  }),
  twitter: buildDefaultTwitter({
    title: `${pageTitle} | BookJourney`,
    description: pageDescription,
  }),
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated={LEGAL_LAST_UPDATED}>
      <LegalSection title="Who we are">
        <p>
          BookJourney (bookreading.space) is run by {SELLER_LEGAL_NAME} (&ldquo;we&rdquo;,
          &ldquo;us&rdquo;). These terms cover your use of BookJourney and of the optional Book
          Journey Plus subscription. By using BookJourney, you agree to these terms. If you keep
          using it after we change them, you agree to the changed terms.
        </p>
      </LegalSection>

      <LegalSection title="Using BookJourney">
        <p>You can use BookJourney as a guest or with a Discord or Aura account. Please don&apos;t:</p>
        <ul className="list-inside list-disc space-y-1">
          <li>use it for anything unlawful, or to harass or harm other readers;</li>
          <li>send spam, run scams, or pretend to be someone else;</li>
          <li>upload or share material you don&apos;t have the right to share;</li>
          <li>try to break, overload or get around the security of the service.</li>
        </ul>
        <p>
          You are responsible for what you post and share in sessions. Books and texts you upload
          stay yours; you confirm you are allowed to use them.
        </p>
      </LegalSection>

      <LegalSection title="Book Journey Plus">
        <p>
          Book Journey Plus is an optional subscription, billed at {PLUS_MONTHLY_PRICE} a month or{" "}
          {PLUS_YEARLY_PRICE} a year as shown on the{" "}
          <Link href="/pricing" className={legalLinkClass}>
            Pricing
          </Link>{" "}
          page. It renews automatically at the end of each period until you cancel. You can cancel
          any time from the Book Journey Plus page, and Plus stays on until the end of the period
          you paid for. Reading together stays free whether or not you subscribe.
        </p>
        <p>
          Our order process is conducted by our online reseller Paddle.com. Paddle.com is the
          Merchant of Record for all our orders. Paddle provides all customer service inquiries and
          handles returns. Payments are also subject to{" "}
          <a
            href="https://www.paddle.com/legal/checkout-buyer-terms-2022"
            target="_blank"
            rel="noopener noreferrer"
            className={legalLinkClass}
          >
            Paddle&apos;s buyer terms
          </a>
          .
        </p>
        <p>
          Refunds are covered by our{" "}
          <Link href="/refunds" className={legalLinkClass}>
            Refund Policy
          </Link>
          . If we change the price of Plus, we will tell you before your next renewal, and the new
          price applies only from that renewal.
        </p>
      </LegalSection>

      <LegalSection title="Our content">
        <p>
          The BookJourney name, logo and site design belong to us. The source code is published
          under its own open-source license on GitHub.
        </p>
      </LegalSection>

      <LegalSection title="Availability">
        <p>
          We work to keep BookJourney running well, but we can&apos;t promise it will always be
          available, uninterrupted or free of errors. Features may change over time.
        </p>
      </LegalSection>

      <LegalSection title="Suspending or ending access">
        <p>
          We may suspend or close an account that breaks these terms. You can delete your account
          any time in Settings. Deleting your account doesn&apos;t cancel Plus, so cancel it first.
        </p>
      </LegalSection>

      <LegalSection title="Liability">
        <p>
          BookJourney is provided as it is. As far as the law allows, we are not liable for indirect
          or consequential losses from using it. Nothing in these terms limits rights you have as a
          consumer that can&apos;t be limited by law.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions about these terms? Email{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className={legalLinkClass}>
            {CONTACT_EMAIL}
          </a>
          . For billing questions you can also contact Paddle at{" "}
          <a href="https://paddle.net" target="_blank" rel="noopener noreferrer" className={legalLinkClass}>
            paddle.net
          </a>
          .
        </p>
      </LegalSection>
    </LegalPage>
  );
}
