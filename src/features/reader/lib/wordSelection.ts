// Built at runtime: the project targets ES2017, which has no \p{} in regex literals.
const EDGE_PUNCTUATION = new RegExp("^[^\\p{L}\\p{N}]+|[^\\p{L}\\p{N}]+$", "gu");

/** The word (or up to three words) in a selection, or null when it is something longer. */
export function wordFrom(selected: string): string | null {
  const text = selected.replace(/\s+/g, " ").trim();
  if (!text || text.length > 48 || text.split(" ").length > 3) return null;
  return text.replace(EDGE_PUNCTUATION, "") || null;
}

/** The sentence around a word, so a saved word keeps its meaning in context. */
export function sentenceAround(text: string, word: string) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= 240) return clean;
  const at = clean.toLowerCase().indexOf(word.toLowerCase());
  if (at < 0) return `${clean.slice(0, 237)}…`;
  const from = Math.max(0, clean.lastIndexOf(".", at) + 1);
  const stopAt = clean.indexOf(".", at + word.length);
  const to = stopAt < 0 ? clean.length : stopAt + 1;
  const sentence = clean.slice(from, to).trim();
  return sentence.length <= 240 ? sentence : `${sentence.slice(0, 237)}…`;
}
