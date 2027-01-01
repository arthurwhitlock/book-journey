import type { Doc } from "../_generated/dataModel";

export const MAX_PASSAGE_SIZE = 20;
export const DEFAULT_PASSAGE_WORDS = 100;
export const MIN_PASSAGE_WORDS = 50;
export const MAX_PASSAGE_WORDS = 600;

/** EPUB parts are measured in words, PDF parts in pages (a PDF's text isn't read). */
export function isMeasuredInWords(session: Pick<Doc<"sessions">, "sharedBook">) {
  return session.sharedBook?.format !== "pdf";
}

/** Pages per turn for PDF. */
export function getPassageSize(session: Pick<Doc<"sessions">, "passageSize">) {
  return Math.min(MAX_PASSAGE_SIZE, Math.max(1, Math.round(session.passageSize ?? 1)));
}

/** About how many words one turn has, for EPUB. */
export function getPassageWords(session: Pick<Doc<"sessions">, "passageWords">) {
  return clampPassageWords(session.passageWords ?? DEFAULT_PASSAGE_WORDS);
}

export function clampPassageWords(words: number) {
  return Math.min(MAX_PASSAGE_WORDS, Math.max(MIN_PASSAGE_WORDS, Math.round(words)));
}
