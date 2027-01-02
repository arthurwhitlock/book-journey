import type { PageSpan } from "./bookPages";

/**
 * When a page counts as read: almost all of it was on screen, for at least half the time it
 * usually takes. Turning past pages, jumping over them and pictures without text don't count.
 *
 * Adults read a novel silently at about 260 words a minute (Brysbaert 2019), which is 67
 * seconds for a page of 290 words.
 */
const USUAL_WPM = 260;
const LETTERS_PER_WORD = 5.5;
const ENOUGH_TIME = 0.5;
/** Not all of it: the last letters of a screen and a picture's name are easily missed. */
const ENOUGH_TEXT = 0.85;
/** The end of a chapter can be one line; a cover or a title page is one line too. */
const FEW_LETTERS = 30 * LETTERS_PER_WORD;
const LEAST_MS = 3_000;
/** For a page whose text says nothing about it: a scan, a picture, a cover. */
const NO_TEXT_MS = 20_000;

export function usualReadingMs(letters: number) {
  return (letters / LETTERS_PER_WORD / USUAL_WPM) * 60_000;
}

/** How long a page has to be on screen. `goesOn`: the page before it was read. */
export function neededMs(letters: number, goesOn = false) {
  if (letters === 0 || (letters < FEW_LETTERS && !goesOn)) return NO_TEXT_MS;
  return Math.max(LEAST_MS, usualReadingMs(letters) * ENOUGH_TIME);
}

type Seen = { parts: [from: number, to: number][]; ms: number };

/** `parts` with one more added, without overlaps. */
function withPart(parts: Seen["parts"], from: number, to: number): Seen["parts"] {
  const apart = parts.filter((part) => part[1] < from || part[0] > to);
  const joined = parts.filter((part) => part[1] >= from && part[0] <= to);
  return [...apart, [Math.min(from, ...joined.map((part) => part[0])), Math.max(to, ...joined.map((part) => part[1]))]];
}

const lengthOf = (parts: Seen["parts"]) => parts.reduce((sum, [from, to]) => sum + to - from, 0);

/** Watches what is on screen and for how long, and says which pages that makes read. */
export class PageWatch {
  private readonly seen = new Map<number, Seen>();
  private readonly read: Set<number>;

  constructor(read: Set<number>) {
    this.read = read;
  }

  /** `ms` went by with `spans` on screen. Returns the pages that are read since. */
  pass(spans: readonly PageSpan[], ms: number): number[] {
    const onScreen = spans.reduce((sum, { from, to }) => sum + to - from, 0);
    const done: number[] = [];
    for (const { page, letters, from, to } of spans) {
      if (this.read.has(page)) continue;
      const before = this.seen.get(page);
      const parts = withPart(before?.parts ?? [], from, to);
      const share = onScreen > 0 ? (to - from) / onScreen : 1 / spans.length;
      // A screen left open doesn't make up for the rest of the page.
      const most = letters < FEW_LETTERS ? NO_TEXT_MS : usualReadingMs(lengthOf(parts));
      const now = { parts, ms: Math.min(most, (before?.ms ?? 0) + ms * share) };
      this.seen.set(page, now);
      if (lengthOf(parts) < letters * ENOUGH_TEXT || now.ms < neededMs(letters, this.read.has(page - 1))) continue;
      this.read.add(page);
      done.push(page);
    }
    return done;
  }
}

/** The pages of one book read on one day, kept on this device. */
export type DayOfReading = {
  day: string;
  pages: number[];
  /** What the reader added or took away by hand. */
  change: number;
  /** How many of them Aura was told about. */
  sent?: number;
};

/** The reader's own date, such as "2027-01-02". */
export function dayOf(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function pagesRead({ pages, change }: DayOfReading) {
  return Math.max(0, pages.length + change);
}

/** What Aura doesn't know yet; below zero when a page was taken away. */
export function unsentPages(day: DayOfReading) {
  return pagesRead(day) - (day.sent ?? 0);
}

/** What is kept of `day`, with `by` more pages told to Aura, or null when a new day began. */
export function withSent(raw: string | null, day: string, by: number): DayOfReading | null {
  const kept = dayFrom(raw, day);
  const isEmpty = kept.pages.length === 0 && kept.change === 0 && !kept.sent;
  return isEmpty ? null : { ...kept, sent: (kept.sent ?? 0) + by };
}

/** What was kept, when it is from `day`; otherwise the day starts empty. */
export function dayFrom(raw: string | null, day: string): DayOfReading {
  try {
    const kept = JSON.parse(raw ?? "") as Partial<DayOfReading> | null;
    if (kept?.day === day && Array.isArray(kept.pages)) {
      return {
        day,
        pages: kept.pages.filter((page) => Number.isInteger(page)),
        change: Number.isInteger(kept.change) ? kept.change! : 0,
        sent: Number.isInteger(kept.sent) ? kept.sent! : 0,
      };
    }
  } catch {
    // Nothing kept yet, or something else.
  }
  return { day, pages: [], change: 0, sent: 0 };
}
