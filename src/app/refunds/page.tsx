import type { Metadata } from "next";
import Link from "next/link";

import { LegalPage, LegalSection, legalLinkClass } from "@/components/legal/LegalPage";
import {
  CONTACT_EMAIL,
  LEGAL_LAST_UPDATED,
  REFUND_WINDOW_DAYS,
  SELLER_LEGAL_NAME,
} from "@/lib/legal";
import { buildDefaultOg, buildDefaultTwitter, toAbsoluteUrl } from "@/lib/seo";

const pageTitle = "Refund Policy";
const pageDescription = "How to get a refund for Book Journey Plus.";

export const metadata: Metadata = {
  title: pageTitle,
  description: pageDescription,
  alternates: { canonical: "/refunds" },
  openGraph: buildDefaultOg({
    url: toAbsoluteUrl("/refunds"),
    title: `${pageTitle} | BookJourney`,
    description: pageDescription,
  }),
  twitter: buildDefaultTwitter({
    title: `${pageTitle} | BookJourney`,
    description: pageDescription,
  }),
};

export default function RefundsPage() {
  return (
    <LegalPage title="Refund Policy" updated={LEGAL_LAST_UPDATED}>
      <LegalSection title={`Refunds within ${REFUND_WINDOW_DAYS} days`}>
        <p>
          If Book Journey Plus isn&apos;t right for you, you can ask for a full refund within{" "}
          {REFUND_WINDOW_DAYS} days of any payment, including a renewal. You don&apos;t need to give
          a reason.
        </p>
      </LegalSection>

      <LegalSection title="How to ask for a refund">
        <p>
          Our order process is conducted by our online reseller Paddle.com, which is the Merchant of
          Record for all our orders and handles refunds. To ask for a refund, find your order at{" "}
          <a href="https://paddle.net" target="_blank" rel="noopener noreferrer" className={legalLinkClass}>
            paddle.net
          </a>{" "}
          using the email you paid with, or email us at{" "}
          <a href={`mailto:${CONTACT_EMAIL}`} className={legalLinkClass}>
            {CONTACT_EMAIL}
          </a>{" "}
          and we&apos;ll pass it on.
        </p>
        <p>
          The refund goes back to the payment method you used. How long it takes to show depends on
          your bank. Once a payment is refunded, Plus ends for that period.
        </p>
      </LegalSection>

      <LegalSection title="Cancelling">
        <p>
          You can cancel any time from the{" "}
          <Link href="/plus" className={legalLinkClass}>
            Book Journey Plus
          </Link>{" "}
          page. Cancelling stops future renewals, and Plus stays on until the end of the period you
          paid for. If you also want your last payment back, ask within {REFUND_WINDOW_DAYS} days as
          described above.
        </p>
      </LegalSection>

      <LegalSection title="More">
        <p>
          See the{" "}
          <Link href="/terms" className={legalLinkClass}>
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href="/pricing" className={legalLinkClass}>
            Pricing
          </Link>{" "}
          for the rest. BookJourney is run by {SELLER_LEGAL_NAME}.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
