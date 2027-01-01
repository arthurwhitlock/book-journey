"use client";

import Link from "next/link";

import { NameCard, handClass } from "@/components/table/NameCard";
import { TableScene } from "@/components/table/TableScene";
import styles from "@/components/table/table.module.css";
import { MAX_CARD_NAME } from "@/components/table/useCardName";
import { cn } from "@/lib/utils";
import { HomeTopBar } from "./HomeTopBar";
import { PARTS, READERS, useTurnDemo } from "./useTurnDemo";
import { useVisitor } from "./useVisitor";

/** Where the light falls while each of the three reads. */
const LIGHT = [
  ["44%", "52%"],
  ["53%", "52%"],
  ["61%", "52%"],
] as const;

/** The first thing a visitor sees: an open book, a turn to try in it, and a card with their name. */
export function HomeHero() {
  const demo = useTurnDemo();
  const { isSignedIn, name, write } = useVisitor();

  return (
    <TableScene as="header" className={styles.hero} light={LIGHT[demo.reader]}>
      <HomeTopBar />
      <div className={styles.book}>
        <div className={styles.pages}>
          <div className={styles.leaf}>
            <h1>Read one book, out loud, together</h1>
            <p className={styles.lead}>
              Open a room, send one link and take turns. The light sits on whoever is reading, so everyone keeps the
              place and knows who’s next.
            </p>
            <div className={styles.acts}>
              <a href="#books" className={cn(styles.btn, styles.inkBtn)}>
                Open a room
              </a>
              <Link href="/read" className={styles.quiet}>
                Read by yourself
              </Link>
            </div>
            <p className={styles.small}>Free. No account needed, for you or your friends.</p>
          </div>

          <div className={styles.leaf}>
            <p className={styles.head}>
              <span>Alice’s Adventures in Wonderland</span>
              <span>Chapter I</span>
            </p>
            <p className={styles.say} aria-live="polite">
              {demo.says}
            </p>
            <p className={styles.text}>
              {PARTS.map((words, part) => (
                <span key={part}>
                  <span
                    className={styles.part}
                    data-on={part === demo.reader}
                    data-heard={part === demo.reader && demo.reader !== 0}
                  >
                    {words.map((word, index) => (
                      <span key={index}>
                        <span
                          className={styles.word}
                          data-said={part === demo.reader && demo.reader !== 0 && index < demo.said}
                        >
                          {word}
                        </span>
                        {index < words.length - 1 ? " " : null}
                      </span>
                    ))}
                  </span>{" "}
                </span>
              ))}
            </p>
            <div className={styles.demoFoot}>
              {demo.finished ? (
                <a href="#books" className={cn(styles.btn, styles.inkBtn)}>
                  Open a room with this book
                </a>
              ) : (
                <>
                  <button
                    type="button"
                    className={cn(styles.btn, styles.inkBtn)}
                    aria-disabled={demo.reader !== 0}
                    onClick={demo.done}
                  >
                    Done reading
                  </button>
                  <span>{demo.next}</span>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className={styles.cards} role="group" aria-label="Who reads next">
        {READERS.map((reader, index) => {
          const on = index === demo.reader;
          const status = on ? "Reading now" : index === (demo.reader + 1) % READERS.length ? "Next" : "After that";
          if (index > 0) return <NameCard key={reader.name} {...reader} status={status} on={on} />;
          return (
            <NameCard key="you" name={name || "You"} hand={1} ink={3} status={status} on={on}>
              {isSignedIn ? undefined : (
                <input
                  value={name}
                  onChange={(event) => write(event.target.value)}
                  maxLength={MAX_CARD_NAME}
                  autoComplete="nickname"
                  aria-label="Write your name on your card"
                  placeholder="Your name"
                  className={cn(handClass("", 1, 3), styles.nameInput)}
                />
              )}
            </NameCard>
          );
        })}
        <a href="#books" className={cn(styles.card, styles.blank)}>
          <b>A blank card</b>
          <span>for whoever you invite</span>
        </a>
      </div>
    </TableScene>
  );
}
