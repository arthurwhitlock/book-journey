/**
 * How long a reader spends on their part before "Done reading" works.
 *
 * Reading aloud, adults average about 183 words a minute (Brysbaert 2019, a
 * review of 77 studies; most read within about 26 wpm of that). Audiobook
 * narrators keep near 150–160 wpm. The levels set the least time for a part:
 * min lets a quick reader through, medium is the average, max is a careful,
 * narrator's pace that suits readers in a second language.
 */
export type ReadingPace = "off" | "min" | "medium" | "max";

export const READING_PACES: { value: ReadingPace; label: string; wpm: number | null; hint: string }[] = [
  { value: "min", label: "Min", wpm: 240, hint: "240 words a minute, a quick reader" },
  { value: "medium", label: "Medium", wpm: 180, hint: "180 words a minute, the average out loud" },
  { value: "max", label: "Max", wpm: 150, hint: "150 words a minute, an audiobook pace" },
  { value: "off", label: "Off", wpm: null, hint: "Done reading works at once" },
];

export const DEFAULT_READING_PACE: ReadingPace = "medium";
/** Even a one-line part waits this long, so a stray tap can't end a turn. */
export const MIN_TURN_MS = 5_000;

const WORD = /[\p{L}\p{N}]/u;

export function countWords(paragraphs: readonly string[]): number {
  let count = 0;
  for (const paragraph of paragraphs) {
    for (const token of paragraph.split(/\s+/)) {
      if (WORD.test(token)) count += 1;
    }
  }
  return count;
}

export function requiredReadingMs(words: number, pace: ReadingPace): number {
  const level = READING_PACES.find((item) => item.value === pace);
  if (!level?.wpm || words <= 0) return 0;
  return Math.max(MIN_TURN_MS, Math.round((words * 60_000) / level.wpm));
}

/** "0:42", "1:05" */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
