"use client";

import { Check, Copy, Loader2 } from "lucide-react";
import { useRef, useState } from "react";

import { CoverText, coverClass, coverStyle } from "@/components/table/BookCover";
import { handClass } from "@/components/table/NameCard";
import styles from "@/components/table/table.module.css";
import { useOpenRoom } from "@/features/sessions/hooks/useOpenRoom";
import { type RoomAccess, STARTER_BOOKS } from "@/features/sessions/lib/openRoom";
import { buildRandomPasscode } from "@/features/sessions/lib/passcode";
import { useCopied } from "@/hooks/useCopied";
import { SITE_URL } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { useVisitor } from "./useVisitor";

const OWN_CLOTH = 5;
const SITE_NAME = new URL(SITE_URL).host;

const ACCESS: { value: RoomAccess; label: string; note: string }[] = [
  { value: "public", label: "Anyone", note: "The room is also listed under “Reading right now” on this page." },
  { value: "passcode", label: "With a passcode", note: "Send this code with the link:" },
  { value: "private", label: "I let each one in", note: "They knock, you say yes." },
];

/** Pick a book off the shelf, see the invitation it makes, and open the room in one press. */
export function OpenRoom() {
  const { isSignedIn, name } = useVisitor();
  const { open, opening, error } = useOpenRoom();
  const [picked, setPicked] = useState(0);
  const [ownTitle, setOwnTitle] = useState("");
  const [access, setAccess] = useState<RoomAccess>("public");
  const [passcode, setPasscode] = useState("");
  const [needsTitle, setNeedsTitle] = useState(false);
  const titleField = useRef<HTMLInputElement>(null);
  const { copied, copy } = useCopied();

  const book = STARTER_BOOKS[picked];
  const choice = ACCESS.find((option) => option.value === access)!;

  function pickAccess(next: RoomAccess) {
    setAccess(next);
    if (next === "passcode" && !passcode) setPasscode(buildRandomPasscode());
  }

  function start() {
    if (opening) return;
    if (!book && !ownTitle.trim()) {
      setNeedsTitle(true);
      titleField.current?.focus();
      return;
    }
    void open({ book: book ?? { title: ownTitle }, access, passcode }, name);
  }

  return (
    <>
      <section id="books" aria-labelledby="books-title" className={styles.shelf}>
        <div className={cn(styles.wrap, styles.intro)}>
          <h2 id="books-title">Pick tonight’s book</h2>
          <p className={styles.sub}>
            Free classics, already on the shelf. Or bring an EPUB or PDF of your own. Everyone follows the same page.
          </p>
        </div>
        <div className={styles.case}>
          <div className={styles.stand} role="group" aria-label="Books to open a room with">
            {STARTER_BOOKS.map((starter, index) => (
              <button
                key={starter.gutenbergId}
                type="button"
                aria-pressed={index === picked}
                className={coverClass(starter.cloth)}
                style={coverStyle(starter.cloth)}
                onClick={() => setPicked(index)}
              >
                <CoverText title={starter.title} author={starter.authorName} />
              </button>
            ))}
            <button
              type="button"
              aria-pressed={!book}
              className={coverClass(OWN_CLOTH)}
              style={coverStyle(OWN_CLOTH)}
              onClick={() => setPicked(STARTER_BOOKS.length)}
            >
              <CoverText title="Your own book" author="EPUB or PDF" />
            </button>
          </div>
        </div>
      </section>

      <section aria-label="Your invitation" className={styles.lay}>
        <div className={cn(styles.wrap, styles.deal)}>
          <div className={styles.invite}>
            <p className={styles.from}>
              <span className={handClass(name, 1, 3)}>{name || "You"}</span>
            </p>
            <p>would like to read</p>
            {book ? (
              <h3 aria-live="polite">{book.title}</h3>
            ) : (
              <input
                ref={titleField}
                value={ownTitle}
                onChange={(event) => {
                  setOwnTitle(event.target.value);
                  setNeedsTitle(false);
                }}
                maxLength={120}
                aria-label="Title of your book"
                aria-invalid={needsTitle}
                aria-describedby={needsTitle ? "own-title-problem" : undefined}
                placeholder="Title of your book"
                className={styles.ownTitle}
              />
            )}
            {needsTitle ? (
              <p id="own-title-problem" role="alert" className={styles.problem}>
                Write the title first, so your friends know what you’re reading.
              </p>
            ) : null}
            <p>with you, out loud, one part each. Come as you are: a name is enough.</p>
            <p className={styles.url}>
              <span>{SITE_NAME}/invite/…</span>
              <span>Link ready when the room opens</span>
            </p>
          </div>

          <div>
            <dl>
              <div>
                <dt>{book ? "The book is on the table when you walk in" : "You choose the file in the room"}</dt>
                <dd>
                  {book
                    ? "You start at the first page, or pick the line where you left off."
                    : "Open your EPUB or PDF there and the group follows it with you."}
                </dd>
              </div>
              <div>
                <dt id="who-title">Who can come in</dt>
                <dd>
                  <div className={styles.who} role="group" aria-labelledby="who-title">
                    {ACCESS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={option.value === access}
                        onClick={() => pickAccess(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <p className={styles.fine} aria-live="polite">
                    {choice.note}
                    {access === "passcode" ? (
                      <>
                        <span className={styles.code}>{passcode}</span>
                        <button
                          type="button"
                          aria-label={copied ? "Passcode copied" : "Copy the passcode"}
                          className="ml-1 inline-flex size-9 cursor-pointer items-center justify-center align-middle"
                          onClick={() => void copy(passcode)}
                        >
                          {copied ? (
                            <Check className="size-4" aria-hidden="true" />
                          ) : (
                            <Copy className="size-4" aria-hidden="true" />
                          )}
                        </button>
                      </>
                    ) : null}
                  </p>
                </dd>
              </div>
            </dl>
            <button
              type="button"
              className={cn(styles.btn, styles.paperBtn, styles.onRoom, styles.big)}
              disabled={opening}
              data-busy={opening}
              onClick={start}
            >
              {opening ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : null}
              {opening ? "Setting the table…" : "Open the room"}
            </button>
            {error ? (
              <p role="alert" className={styles.problem}>
                {error}
              </p>
            ) : null}
            <p className={styles.fine}>
              {isSignedIn
                ? `You go in as ${name || "yourself"}.`
                : name
                  ? "You go in as a guest, with the name on your card. Nothing to fill in."
                  : "You go in as a guest. Write your name on the card above, or get a reader’s name."}
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
