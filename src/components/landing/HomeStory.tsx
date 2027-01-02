import Link from "next/link";

import { NameCard } from "@/components/table/NameCard";
import { TableScene } from "@/components/table/TableScene";
import styles from "@/components/table/table.module.css";
import { SITE_URL } from "@/lib/seo";
import { cn } from "@/lib/utils";

const SITE_NAME = new URL(SITE_URL).host;

const EVENING = [
  {
    time: "20:00",
    title: "You open the room",
    text: "The book is on the table and the invite link is in front of you. Paste it where your friends are.",
    picture: (
      <div className={cn(styles.bit, styles.chip)}>
        <span>{SITE_NAME}/invite/…</span>
        <i>Copied</i>
      </div>
    ),
  },
  {
    time: "20:04",
    title: "They sit down",
    text: "The link opens in any browser. They write a name and take a turn, or sit and listen first.",
    picture: (
      <div className={cn(styles.bit, styles.mini)}>
        <NameCard name="Mira" hand={2} ink={2} status="Wants a turn" />
        <NameCard name="Theo" hand={3} ink={4} status="Wants a turn" />
        <NameCard name="Sam" hand={4} ink={5} status="Listening" />
      </div>
    ),
  },
  {
    time: "20:06",
    title: "The light goes round",
    text: "You read a part and press Done reading. The next part lights up for the next person, on every screen.",
    picture: (
      <div className={cn(styles.bit, styles.mini)}>
        <NameCard name="Mira" hand={2} ink={2} status="Done" />
        <NameCard name="Theo" hand={3} ink={4} status="Reading" on />
        <NameCard name="Nora" hand={1} ink={1} status="Next" />
      </div>
    ),
  },
  {
    time: "20:31",
    title: "Somebody asks what “antipathies” means",
    text: "Press the word to see what it means and hear it. Save it and the whole group has it.",
    picture: (
      <div className={cn(styles.bit, styles.meaning)}>
        <b>antipathy</b> <em>noun</em>
        <br />A strong feeling of dislike.
      </div>
    ),
  },
  {
    time: "21:20",
    title: "You close the book",
    text: "The session ends for everyone. Meet again and your streak with this group grows.",
    picture: (
      <div className={cn(styles.bit, styles.chip)}>
        <span>Friday readers</span>
        <i>2 sessions in a row</i>
      </div>
    ),
  },
];

const QUESTIONS = [
  {
    ask: "Do my friends need an account?",
    answer:
      "No. They open the link and write a name. Signing in with Discord or Aura only keeps one profile between evenings.",
  },
  {
    ask: "Where do the books come from?",
    answer:
      "The classics are free ones from Project Gutenberg. You can also open an EPUB or PDF of your own, and the group follows the page with you.",
  },
  {
    ask: "What if someone is shy?",
    answer: "They can listen all evening, and take a place in the queue whenever they feel like it.",
  },
  {
    ask: "Can strangers walk in?",
    answer: "Only if you leave the room open. Set a passcode, or let people in one by one.",
  },
  {
    ask: "What about phones?",
    answer: "The room opens in the phone’s browser. There is nothing to install.",
  },
];

export function HomeStory() {
  return (
    <>
      <section aria-labelledby="evening-title" className={styles.eve}>
        <div className={styles.wrap}>
          <h2 id="evening-title">An evening, start to finish</h2>
          <ol>
            {EVENING.map((moment) => (
              <li key={moment.time}>
                <span className={styles.time}>{moment.time}</span>
                <div>
                  <h3>{moment.title}</h3>
                  <p>{moment.text}</p>
                </div>
                <div aria-hidden="true" className="contents">
                  {moment.picture}
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="voice-title" className={styles.qs}>
        <div className={styles.wrap}>
          <div className={styles.voice}>
            <h2 id="voice-title">Talk where you already talk</h2>
            <p>
              BookJourney keeps the page and the turns, not the call. Stay on Discord, on a video call, or around the
              kitchen table. Hosts who sign in with Discord can run the queue from their voice channel too.
            </p>
          </div>
          <div className={styles.qa}>
            {QUESTIONS.map(({ ask, answer }) => (
              <div key={ask}>
                <h3>{ask}</h3>
                <p>{answer}</p>
              </div>
            ))}
            <div>
              <h3>What does it cost?</h3>
              <p>
                Reading together is free. Plus adds extras, like reading aloud on your own and more looks for the room.{" "}
                <Link href="/pricing" className={styles.link}>
                  See pricing
                </Link>
              </p>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="alone-title" className={styles.alone}>
        <div className={styles.wrap}>
          <div>
            <h2 id="alone-title">Nobody free tonight?</h2>
            <p>Read on your own. The reader opens EPUB and PDF in the browser and keeps your place.</p>
          </div>
          <div className={styles.acts}>
            <Link href="/read" className={cn(styles.btn, styles.paperBtn)}>
              Open the reader
            </Link>
            <Link href="/books" className={styles.quiet}>
              Browse free books
            </Link>
          </div>
        </div>
      </section>

      <TableScene className={styles.end}>
        <div>
          <h2>The next card is blank</h2>
          <p>Write a name on it and send the link.</p>
          <a href="#books" className={cn(styles.btn, styles.paperBtn, styles.big)}>
            Open a room
          </a>
        </div>
      </TableScene>
    </>
  );
}
