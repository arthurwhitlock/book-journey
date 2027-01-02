import Link from "next/link";
import type { Metadata } from "next";

import { CONTACT_EMAIL, SELLER_LEGAL_NAME } from "@/lib/legal";
import { buildDefaultOg, buildDefaultTwitter, toAbsoluteUrl } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "Learn what BookJourney collects, how anonymous access works, and how optional Discord connections are handled.",
  alternates: {
    canonical: "/privacy",
  },
  openGraph: buildDefaultOg({
    url: toAbsoluteUrl("/privacy"),
    title: "Privacy Policy | BookJourney",
    description:
      "Learn what BookJourney collects, how anonymous access works, and how optional Discord connections are handled.",
  }),
  twitter: buildDefaultTwitter({
    title: "Privacy Policy | BookJourney",
    description:
      "Learn what BookJourney collects, how anonymous access works, and how optional Discord connections are handled.",
  }),
};

export default function PrivacyPage() {
  return (
    <div className="relative min-h-screen overflow-hidden text-foreground">
      <main className="relative z-10 mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-14">
        <Link
          href="/"
          className="mb-8 inline-flex text-sm text-slate-600 underline underline-offset-4 hover:text-slate-800 dark:text-white/70 dark:hover:text-white/70"
        >
          &larr; Back to home
        </Link>

        <h1 className="mb-2 font-display text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Privacy Policy
        </h1>
        <p className="mb-8 text-sm text-slate-600 dark:text-white/70">
          Last updated: January 2, 2027
        </p>

        <div className="space-y-8 text-sm leading-relaxed text-slate-700 dark:text-white/70">
          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Overview
            </h2>
            <p>
              BookJourney is a small, open-source space for reading together in a
              way that feels comfortable and low-pressure. We collect only the
              minimum data needed to make the app work, and we try to give you a
              clear choice between staying anonymous and connecting a persistent
              account later. We do not sell, share, or monetize your data.
            </p>
            <p className="mt-2">
              BookJourney is run by {SELLER_LEGAL_NAME}. For privacy questions,
              email{" "}
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="underline underline-offset-4 hover:text-slate-700 dark:hover:text-white/60"
              >
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              What we collect
            </h2>
            <div className="space-y-4">
              <div>
                <h3 className="mb-1 font-medium text-slate-800 dark:text-white/90">
                  Anonymous usage
                </h3>
                <p className="text-slate-600 dark:text-white/60">
                  You can use BookJourney anonymously. Anonymous access does not
                  require Discord login, a Discord account, or a Discord ID.
                </p>
                <ul className="mt-2 list-inside list-disc space-y-1 text-slate-600 dark:text-white/60">
                  <li>A temporary guest name generated for your session</li>
                  <li>A temporary guest avatar generated for your session</li>
                  <li>The session activity you create while using the app</li>
                </ul>
                <p className="mt-2 text-slate-600 dark:text-white/70">
                  This anonymous option exists to support privacy, control, and
                  comfort in community reading spaces.
                </p>
              </div>

              <div>
                <h3 className="mb-1 font-medium text-slate-800 dark:text-white/90">
                  Optional Discord connection
                </h3>
                <p className="text-slate-600 dark:text-white/60">
                  Discord is no longer the main login method. It is an optional
                  connection for people who want a persistent identity, and users
                  connect it by choice.
                </p>
                <ul className="mt-2 list-inside list-disc space-y-1 text-slate-600 dark:text-white/60">
                  <li>Your Discord username and display name</li>
                  <li>Your Discord profile picture URL</li>
                  <li>
                    A Discord account identifier used to recognize your connected
                    account across sessions
                  </li>
                </ul>
                <p className="mt-2 text-slate-600 dark:text-white/70">
                  We do <strong className="text-slate-700 dark:text-white/70">not</strong>{" "}
                  receive your password, server memberships, messages, or any
                  other Discord data beyond the fields above.
                </p>
              </div>

              <div>
                <h3 className="mb-1 font-medium text-slate-800 dark:text-white/90">
                  Optional Aura sign-in
                </h3>
                <p className="text-slate-600 dark:text-white/60">
                  If you choose Continue with Aura, Aura shares only your Aura
                  name, profile picture and an Aura account identifier used to
                  recognize you across sessions. We do{" "}
                  <strong className="text-slate-700 dark:text-white/70">not</strong>{" "}
                  receive your password, email address, plans, tasks or anything
                  else from Aura.
                </p>
                <p className="mt-2 text-slate-600 dark:text-white/60">
                  When you choose a book for a to-do in the Aura app, Aura asks us
                  for the titles, authors, covers and links of the books in My
                  Books, to show them to you. Aura keeps only the title and link
                  of the book you choose. Your book files are never sent.
                </p>
                <p className="mt-2 text-slate-600 dark:text-white/60">
                  If you connected Aura, we also store how many pages you read
                  by yourself of each book in My Books, per day. Aura asks for
                  that number to fill in the to-do the book is on. It is only
                  the number, not which pages. We delete it after 7 days, and
                  earlier if you take the book off your shelf or delete your
                  account.
                </p>
              </div>

              <div>
                <h3 className="mb-1 font-medium text-slate-800 dark:text-white/90">
                  Session data (created by you)
                </h3>
                <ul className="list-inside list-disc space-y-1 text-slate-600 dark:text-white/60">
                  <li>
                    Book title, author name, session title, and synopsis you
                    enter when creating a session
                  </li>
                  <li>
                    Session passcode (stored as a one-way hash; we cannot read the
                    original)
                  </li>
                  <li>Queue positions and reading status</li>
                  <li>
                    The book the host opens in a session, cut into pieces of
                    text or pictures of its pages. People in the session only
                    get the pages around the part being read, never the file,
                    and the pieces are deleted when the session ends
                  </li>
                  <li>Words and phrases you save during a reading session</li>
                </ul>
              </div>

              <div>
                <h3 className="mb-1 font-medium text-slate-800 dark:text-white/90">
                  Push notification subscription (optional)
                </h3>
                <ul className="list-inside list-disc space-y-1 text-slate-600 dark:text-white/60">
                  <li>A browser-generated push endpoint and encryption keys</li>
                  <li>Used only to send you turn notifications</li>
                  <li>
                    You can revoke this at any time from the session room or
                    your browser settings
                  </li>
                </ul>
              </div>
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              What we do NOT collect
            </h2>
            <ul className="list-inside list-disc space-y-1 text-slate-600 dark:text-white/60">
              <li>Passwords</li>
              <li>IP addresses or device fingerprints</li>
              <li>Browsing history or analytics events</li>
              <li>
                Discord server memberships, messages, or activity (apart from
                the reading events described below)
              </li>
              <li>Any data from Discord beyond what is listed above</li>
            </ul>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              What we store
            </h2>
            <div className="rounded-md border border-border bg-muted p-4">
              <ul className="list-inside list-disc space-y-1 text-slate-600 dark:text-white/60">
                <li>
                  <strong className="text-slate-700 dark:text-white/80">
                    Anonymous users:
                  </strong>{" "}
                  a temporary guest name, a temporary guest avatar, and the
                  session data created while using the app
                </li>
                <li>
                  <strong className="text-slate-700 dark:text-white/80">
                    Connected Discord accounts:
                  </strong>{" "}
                  username, display name, avatar URL, and a Discord account
                  identifier for persistent account recognition
                </li>
                <li>
                  <strong className="text-slate-700 dark:text-white/80">
                    Aura accounts:
                  </strong>{" "}
                  Aura name, picture URL, and an Aura account identifier for
                  persistent account recognition
                </li>
                <li>
                  <strong className="text-slate-700 dark:text-white/80">
                    Session data:
                  </strong>{" "}
                  book info, queue positions, words you save
                </li>
                <li>
                  <strong className="text-slate-700 dark:text-white/80">
                    Never stored:
                  </strong>{" "}
                  email, password, IP address, server memberships, messages
                </li>
              </ul>
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Your privacy choices and control
            </h2>
            <div className="space-y-3">
              <p>
                Privacy on BookJourney is built around choice. You can stay
                anonymous, or you can connect Discord later if you want your
                account to persist across sessions.
              </p>
              <p>
                If you stay anonymous, your account remains temporary. If you
                choose to connect Discord under{" "}
                <strong className="text-slate-700 dark:text-white/80">
                  Connections
                </strong>
                , that account is no longer considered anonymous.
              </p>
              <p>
                We keep this distinction clear because different readers want
                different levels of privacy and continuity. Some prefer to join
                quietly and casually. Others want a stable identity they can keep
                over time. BookJourney is designed to support both.
              </p>
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              How data is used
            </h2>
            <p>
              Your data is used only to operate BookJourney: showing your chosen
              or generated identity in sessions, managing reading queues,
              keeping your session state consistent, and sending turn
              notifications if you opt in.
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Data retention and automatic deletion
            </h2>
            <ul className="list-inside list-disc space-y-1 text-slate-600 dark:text-white/60">
              <li>
                Ended sessions and all their data (queue, words, participants)
                are automatically deleted 7 days after the session ends.
              </li>
              <li>
                Hosts can manually delete a session at any time from the
                dashboard; this instantly removes all associated data.
              </li>
              <li>
                Push notification subscriptions are deleted when you disable
                notifications or sign out.
              </li>
              <li>
                Your profile persists as long as you have a persistent account.
                It is deleted when that account is removed.
              </li>
              <li>
                Guest sessions are temporary and all of their data is deleted
                immediately when you sign out.
              </li>
              <li>
                If you choose to connect Discord, that account is no longer
                treated as anonymous and is no longer deleted on sign out as a
                guest session would be.
              </li>
              <li>
                Guest accounts that remain inactive for 14 consecutive days are
                automatically deleted with their associated profile data.
                Accounts signed in with Discord or Aura are kept, with their
                books and shelves, until you delete them.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Delete your data
            </h2>
            <p>
              You can delete your account instantly from{" "}
              <strong className="text-slate-700 dark:text-white/80">
                Settings &rarr; Danger Zone &rarr; Delete my account
              </strong>
              . This removes your profile, all session participations, queue
              items, saved words, and push subscriptions. If you are a host, the
              role is transferred to another participant or the session is
              ended.
            </p>
            <p className="mt-2">
              Alternatively, to request manual deletion open an issue on our{" "}
              <a
                href="https://github.com/quetrea/book-journey/issues"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4 hover:text-slate-700 dark:hover:text-white/60"
              >
                GitHub issue tracker
              </a>{" "}
              or email{" "}
              <a
                href="mailto:quetrea@hotmail.com"
                className="underline underline-offset-4 hover:text-slate-700 dark:hover:text-white/60"
              >
                quetrea@hotmail.com
              </a>
              . We will process deletion within 7 days.
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Third-party services
            </h2>
            <div className="space-y-3">
              <div>
                <p className="font-medium text-slate-800 dark:text-white/90">
                  Convex
                </p>
                <p className="text-slate-600 dark:text-white/70">
                  Our backend and database provider. All data is stored on
                  Convex infrastructure. See{" "}
                  <a
                    href="https://www.convex.dev/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4 hover:text-slate-700 dark:hover:text-white/60"
                  >
                    Convex&apos;s Privacy Policy
                  </a>
                  .
                </p>
              </div>
              <div>
                <p className="font-medium text-slate-800 dark:text-white/90">
                  Discord
                </p>
                <p className="text-slate-600 dark:text-white/70">
                  Used only when you choose to connect Discord for a persistent
                  account. We request only the{" "}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">
                    identify
                  </code>{" "}
                  scope. This gives us your username, display name, and avatar.
                  We do not request your email address or any other Discord
                  data. See{" "}
                  <a
                    href="https://discord.com/privacy"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-4 hover:text-slate-700 dark:hover:text-white/60"
                  >
                    Discord&apos;s Privacy Policy
                  </a>
                  .
                </p>
              </div>
              <div>
                <p className="font-medium text-slate-800 dark:text-white/90">
                  RevenueCat and Paddle (only for Book Journey Plus)
                </p>
                <p className="text-slate-600 dark:text-white/70">
                  Used only if you choose to subscribe to Book Journey Plus.
                  RevenueCat runs the checkout and keeps track of your
                  subscription. Paddle.com is our reseller and the Merchant of
                  Record for all orders, so it takes the payment and receives
                  your billing details. They receive your account ID and what you enter at
                  checkout, such as your email and payment details. BookJourney
                  never sees your card; we only store whether your Plus
                  membership is active and when its current period ends.
                </p>
              </div>
              <div>
                <p className="font-medium text-slate-800 dark:text-white/90">
                  Speech recognition in your browser (only for Read aloud)
                </p>
                <p className="text-slate-600 dark:text-white/70">
                  Used only when a Book Journey Plus member turns on Read aloud
                  and allows the microphone. Your browser&apos;s own speech
                  recognition turns your voice into text: in Chrome and Edge
                  this is done on Google&apos;s or Microsoft&apos;s servers, in
                  Safari on Apple&apos;s servers or on your device. BookJourney
                  never receives or stores your audio or the text heard; we
                  only store how many pages and words you read aloud, for how
                  long, and whether you finished the book.
                </p>
              </div>
              <div>
                <p className="font-medium text-slate-800 dark:text-white/90">
                  Discord events about reading (through the Aura bot)
                </p>
                <p className="text-slate-600 dark:text-white/70">
                  In Discord servers that added the Aura bot and left this on,
                  the bot looks for upcoming scheduled events whose name is
                  about reading. For each one we keep the event&apos;s name and
                  description, the server&apos;s name, its start and end time,
                  how many people marked it Interested, and the Discord account
                  identifier of whoever created it, so only that person sees it
                  on BookJourney. The creator may also get one direct message
                  from the bot per event, with a button to stop these. We never
                  keep who marked an event Interested: when a session made from
                  an event starts, the bot reads that list from Discord and
                  mentions those people once in the voice channel&apos;s chat.
                  Events are removed when they end, are deleted, or a week after
                  they started.
                </p>
              </div>
              <div>
                <p className="font-medium text-slate-800 dark:text-white/90">
                  Project Gutenberg, Gutendex and Open Library (only for Free
                  books)
                </p>
                <p className="text-slate-600 dark:text-white/70">
                  When you search the free books page, the words you search for
                  are sent to Gutendex or Open Library, either by our server or
                  straight from your browser, to find public-domain books. When
                  you add one, its file is downloaded from Project Gutenberg and
                  kept only in your browser. No account details are sent.
                </p>
              </div>
              <div>
                <p className="font-medium text-slate-800 dark:text-white/90">
                  Web Push (browser native)
                </p>
                <p className="text-slate-600 dark:text-white/70">
                  Turn notifications are delivered through your browser&apos;s
                  built-in push infrastructure (for example, Google FCM for
                  Chrome). We do not control this infrastructure and only send
                  the notification payload.
                </p>
              </div>
            </div>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Open source
            </h2>
            <p>
              BookJourney is fully open source. You can review exactly what data
              is collected and how it is handled in the{" "}
              <a
                href="https://github.com/quetrea/book-journey"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4 hover:text-slate-700 dark:hover:text-white/60"
              >
                source code on GitHub
              </a>
              .
            </p>
          </section>

          <section>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Changes to this policy
            </h2>
            <p>
              If this policy changes, the &ldquo;Last updated&rdquo; date above
              will be updated. We will not make changes that reduce your privacy
              without a clear notice.
            </p>
          </section>
        </div>

        <div className="mt-12 border-t border-border pt-6 text-xs text-slate-600 dark:text-white/25">
          <Link
            href="/"
            className="underline-offset-4 hover:text-slate-600 hover:underline dark:hover:text-white/75"
          >
            &larr; Back to BookJourney
          </Link>
        </div>
      </main>
    </div>
  );
}
