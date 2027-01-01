"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";

import { clothFor, CoverText, coverClass, coverStyle } from "@/components/table/BookCover";
import { handwriting } from "@/components/table/fonts";
import { handClass } from "@/components/table/NameCard";
import { TableScene } from "@/components/table/TableScene";
import styles from "@/components/table/table.module.css";
import { MAX_CARD_NAME, useCardName } from "@/components/table/useCardName";
import type { Knock, SeatWish } from "@/features/sessions/hooks/useTakeSeat";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import type { RoomAccess } from "@/features/sessions/lib/openRoom";
import { userErrorMessage } from "@/lib/errorMessage";
import { cn } from "@/lib/utils";

export type InvitationInfo = {
  access: RoomAccess;
  /** Left out at a closed door until the visitor is known to the room. */
  bookTitle?: string;
  authorName?: string;
  bookCoverUrl?: string;
  hostName?: string;
  /** Everyone with a seat, the host included. */
  seated?: number;
};

const BUTTON: Record<RoomAccess, string> = { public: "Sit down", passcode: "Sit down", private: "Knock" };

/** One screen between the link and the room: who is reading, what, a name and a seat. */
export function Invitation({
  sessionId,
  info,
  knock,
  signedInName,
  isSitting,
  error,
  onSit,
  onLookIn,
}: {
  sessionId: string;
  info: InvitationInfo;
  knock: Knock;
  /** The name of someone who already has an account. Null asks for one. */
  signedInName: string | null;
  isSitting: boolean;
  error: string | null;
  onSit: (wish: SeatWish) => void;
  /** Lets someone look at an open room without taking a seat. */
  onLookIn?: () => void;
}) {
  const [written, write] = useCardName();
  const [listenFirst, setListenFirst] = useState(false);
  const [passcode, setPasscode] = useState("");
  const { access, bookTitle, hostName } = info;
  const others = (info.seated ?? 1) - 1;
  const isWaiting = access === "private" && knock === "pending" && !isSitting;
  const name = signedInName ?? written;

  function submit(event: FormEvent) {
    event.preventDefault();
    onSit({ name: written, listenFirst, passcode });
  }

  return (
    <div className={cn(styles.site, handwriting)}>
      <TableScene as="main" className={styles.door}>
        <div className={styles.top}>
          <Link href="/" className={styles.logo}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/bookjourney-icon.svg" alt="" width={30} height={30} />
            BookJourney
          </Link>
        </div>

        <div className={styles.mid} data-book={Boolean(bookTitle)}>
          {bookTitle ? <Book title={bookTitle} author={info.authorName} picture={info.bookCoverUrl} /> : null}

          <form className={styles.invite} onSubmit={submit}>
            {bookTitle ? (
              <>
                <p className={styles.from}>
                  <span className={handClass(hostName ?? "Your host")}>{hostName ?? "Your host"}</span>
                </p>
                <p>is reading</p>
                <h1>{bookTitle}</h1>
                <p>
                  {others > 0
                    ? `out loud, with ${others} ${others === 1 ? "other" : "others"}. There’s a card left for you.`
                    : "out loud, and there’s a card left for you."}
                </p>
              </>
            ) : (
              <>
                <h1>There’s a card left for you</h1>
                <p>
                  {access === "passcode"
                    ? "Friends are reading out loud in this room. The passcode came with your link."
                    : "Friends are reading out loud in this room. The host lets each reader in."}
                </p>
              </>
            )}

            {isWaiting ? (
              <p role="status" className={styles.seat}>
                <span>
                  <b>You’ve knocked.</b> {hostName ?? "The host"} can see it. Keep this page open and the door opens by
                  itself when they say yes.
                </span>
              </p>
            ) : (
              <div className={styles.seat}>
                {signedInName === null ? (
                  <label className={styles.sign}>
                    Your name
                    <input
                      value={written}
                      onChange={(event) => write(event.target.value)}
                      maxLength={MAX_CARD_NAME}
                      autoComplete="nickname"
                      placeholder="Write it here"
                      disabled={isSitting}
                      className={cn(styles.hand1, styles.signInput)}
                    />
                  </label>
                ) : (
                  <p className={styles.sign}>
                    Your name
                    <span className={cn(handClass(name, 1, 3), styles.signInput)}>{name}</span>
                  </p>
                )}

                {access === "passcode" ? (
                  <label className={styles.sign}>
                    Passcode
                    <input
                      value={passcode}
                      onChange={(event) => setPasscode(event.target.value)}
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      placeholder="From your invitation"
                      disabled={isSitting}
                      aria-invalid={Boolean(error)}
                      className={cn(styles.signInput, styles.passcode)}
                    />
                  </label>
                ) : null}

                <fieldset className={styles.pick} disabled={isSitting}>
                  <legend className="sr-only">How you’d like to join</legend>
                  <label>
                    <input type="radio" name="how" checked={!listenFirst} onChange={() => setListenFirst(false)} />
                    I’d like a turn
                    <small>You join the end of the queue</small>
                  </label>
                  <label>
                    <input type="radio" name="how" checked={listenFirst} onChange={() => setListenFirst(true)} />
                    I’ll listen first
                    <small>Ask for a turn any time</small>
                  </label>
                </fieldset>

                {knock === "rejected" ? (
                  <p role="status" className={styles.problem}>
                    The host didn’t let you in this time. You can knock again.
                  </p>
                ) : null}
                {error ? (
                  <p role="alert" className={styles.problem}>
                    {error}
                  </p>
                ) : null}

                <button
                  type="submit"
                  className={cn(styles.btn, styles.inkBtn, styles.big)}
                  disabled={isSitting}
                  data-busy={isSitting}
                >
                  {isSitting ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
                  {isSitting ? "Pulling up a chair…" : knock === "approved" ? "Sit down" : BUTTON[access]}
                </button>

                {onLookIn && !isSitting ? (
                  <button type="button" className={cn(styles.small, styles.link, "cursor-pointer")} onClick={onLookIn}>
                    Look in without sitting down
                  </button>
                ) : null}
                {signedInName === null && !isSitting ? <KeepProfile sessionId={sessionId} /> : null}
              </div>
            )}
          </form>
        </div>
      </TableScene>
    </div>
  );
}

function Book({ title, author, picture }: { title: string; author?: string; picture?: string }) {
  const [hasPicture, setHasPicture] = useState(Boolean(picture));
  if (picture && hasPicture) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={picture}
        alt=""
        referrerPolicy="no-referrer"
        className={cn(styles.cover, styles.picture)}
        onError={() => setHasPicture(false)}
      />
    );
  }
  const cloth = clothFor(title);
  return (
    <div className={coverClass(cloth)} style={coverStyle(cloth)} aria-hidden="true">
      <CoverText title={title} author={author} />
    </div>
  );
}

/** Signing in instead of going in as a guest. Both bring the reader back to this invitation. */
function KeepProfile({ sessionId }: { sessionId: string }) {
  const { signIn } = useAuthActions();
  const [error, setError] = useState<string | null>(null);

  function start(provider: "discord" | "aura") {
    setError(null);
    signIn(provider, { redirectTo: buildSessionPathFromSessionId(sessionId) }).catch((cause: unknown) => {
      setError(userErrorMessage(cause, "The sign-in couldn't be started. Try again."));
    });
  }

  return (
    <p className={styles.small}>
      No account needed. To keep one profile, sign in with{" "}
      <button type="button" className={cn(styles.link, "cursor-pointer")} onClick={() => start("discord")}>
        Discord
      </button>{" "}
      or{" "}
      <button type="button" className={cn(styles.link, "cursor-pointer")} onClick={() => start("aura")}>
        Aura
      </button>
      .{error ? <span role="alert"> {error}</span> : null}
    </p>
  );
}
