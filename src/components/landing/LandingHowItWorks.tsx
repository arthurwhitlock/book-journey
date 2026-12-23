import { Check, Link2 } from "lucide-react";
import type { ReactNode } from "react";

/** A cloth-bound book, drawn with the page's own type. */
function BookPicture() {
  return (
    <span className="flex h-24 w-18 -rotate-3 flex-col items-center justify-between rounded-r-[4px] rounded-l-[2px] border-l-4 border-[#4c1712] bg-[#7a2a22] px-1.5 py-2.5 text-center shadow-[0_10px_18px_-8px_rgba(30,18,8,0.6)]">
      <span className="h-px w-2/3 bg-[#d8b56a]/80" />
      <span className="font-display text-[0.65rem] leading-tight text-[#f3dfae]">Alice in Wonderland</span>
      <span className="h-px w-2/3 bg-[#d8b56a]/80" />
    </span>
  );
}

function LinkPicture() {
  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-(--bj-chip) border border-[rgba(43,31,20,0.28)] bg-[rgba(255,252,244,0.75)] px-3 py-2 text-sm">
      <Link2 className="size-4 shrink-0" />
      <span className="truncate">bookreading.space/invite/…</span>
    </span>
  );
}

function QueuePicture() {
  return (
    <span className="flex items-center">
      {["#8f2f24", "#3f6b52", "#3d5a80"].map((color, index) => (
        <span
          key={color}
          className="-ml-2.5 flex size-11 items-center justify-center rounded-full border-2 border-[var(--paper)] text-sm font-semibold text-white first:ml-0"
          style={{ background: color, opacity: index === 2 ? 0.75 : 1 }}
        >
          {index === 0 ? <Check className="size-4" /> : index}
        </span>
      ))}
    </span>
  );
}

const STEPS: { title: string; text: string; picture: ReactNode }[] = [
  {
    title: "Pick a book",
    text: "Bring your own EPUB or PDF, or take a free classic. A Goodreads or Open Library link fills in the title and cover.",
    picture: <BookPicture />,
  },
  {
    title: "Send the link",
    text: "Friends join from any browser, with a guest name if they like. Keep the room public, give it a passcode, or let people in one by one.",
    picture: <LinkPicture />,
  },
  {
    title: "Take turns",
    text: "Readers line up in a queue. The part to read is highlighted for everyone, and one press passes the turn on.",
    picture: <QueuePicture />,
  },
];

export function LandingHowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="mt-16 scroll-mt-8 sm:mt-24">
      <h2 id="how-title" className="font-display text-3xl font-medium tracking-tight sm:text-4xl">
        How a session goes
      </h2>
      <ol className="mt-6 grid gap-4 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.title} className="bj-paper bj-paper-bar flex flex-col p-6">
            <div aria-hidden="true" className="flex h-28 items-center">
              {step.picture}
            </div>
            <h3 className="mt-4 font-display text-2xl font-medium tracking-tight">
              <span className="mr-2 text-[var(--paper-soft)] tabular-nums">{index + 1}.</span>
              {step.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-[var(--paper-soft)]">{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
