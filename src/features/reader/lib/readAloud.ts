/**
 * Read aloud: follows a reader's voice through the words on the page. Speech
 * recognition is never exact, so a spoken word may match a page word a few
 * words ahead (skipped or misheard words), and close spellings count.
 */

/** How many page words ahead a spoken word may match. */
const LOOKAHEAD = 4;

export function normalizeWord(word: string): string {
  return word
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

export function spokenWords(transcript: string): string[] {
  return transcript.split(/\s+/).map(normalizeWord).filter(Boolean);
}

/** Levenshtein distance, stopping once it is over `max`. */
function closeEnough(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 4) return false;
  const max = shorter >= 7 ? 2 : 1;
  if (Math.abs(a.length - b.length) > max) return false;
  if (a.startsWith(b) || b.startsWith(a)) return true;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      best = Math.min(best, current[j]!);
    }
    if (best > max) return false;
    previous = current;
  }
  return previous[b.length]! <= max;
}

/**
 * Moves the read pointer: how many page words, from the start of the page,
 * have been read once `spoken` has been said after `from`.
 */
export function advance(pageWords: readonly string[], from: number, spoken: readonly string[]): number {
  let pointer = from;
  for (const word of spoken) {
    for (let ahead = 0; ahead < LOOKAHEAD && pointer + ahead < pageWords.length; ahead += 1) {
      if (closeEnough(word, pageWords[pointer + ahead]!)) {
        pointer += ahead + 1;
        break;
      }
    }
  }
  return pointer;
}

/** A page counts as read once this share of its words were heard. */
export const PAGE_DONE_SHARE = 0.85;

export function pageDone(read: number, total: number): boolean {
  return total > 0 && read >= Math.max(1, Math.floor(total * PAGE_DONE_SHARE));
}
