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

/** One spelling of a word for comparing it with the saved ones. */
export function wordKey(word: string) {
  return word.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

/** Tells whether two selections are the same letters of the same text. */
export function sameRange(a: Range | null, b: Range | null) {
  return (
    a !== null &&
    b !== null &&
    a.startContainer === b.startContainer &&
    a.startOffset === b.startOffset &&
    a.endContainer === b.endContainer &&
    a.endOffset === b.endOffset
  );
}

const WORD_CHARACTER = new RegExp("[\\p{L}\\p{N}\\p{M}'’-]", "u");

/** Where a word in running text starts and ends around a letter, or null between words. */
export function wordBounds(text: string, offset: number): [number, number] | null {
  let start = Math.min(offset, text.length);
  let end = start;
  while (start > 0 && WORD_CHARACTER.test(text[start - 1]!)) start -= 1;
  while (end < text.length && WORD_CHARACTER.test(text[end]!)) end += 1;
  return end > start ? [start, end] : null;
}

function holdsPoint(range: Range, x: number, y: number) {
  const slack = 4;
  return Array.from(range.getClientRects()).some(
    (rect) => x >= rect.left - slack && x <= rect.right + slack && y >= rect.top - slack && y <= rect.bottom + slack,
  );
}

type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

/** The selection under a point if there is one, otherwise the word there. */
export function wordRangeAt(doc: Document, x: number, y: number): Range | null {
  const selection = doc.getSelection();
  if (selection && selection.rangeCount > 0 && !selection.isCollapsed) {
    const range = selection.getRangeAt(0);
    if (wordFrom(selection.toString()) && holdsPoint(range, x, y)) return range;
  }
  const caretDoc = doc as CaretDocument;
  let node: Node | null = null;
  let offset = 0;
  // Firefox has the first, older Chrome and Safari the second.
  if (typeof caretDoc.caretPositionFromPoint === "function") {
    const position = caretDoc.caretPositionFromPoint(x, y);
    node = position?.offsetNode ?? null;
    offset = position?.offset ?? 0;
  } else if (typeof caretDoc.caretRangeFromPoint === "function") {
    const position = caretDoc.caretRangeFromPoint(x, y);
    node = position?.startContainer ?? null;
    offset = position?.startOffset ?? 0;
  }
  if (!node || node.nodeType !== 3) return null;
  const bounds = wordBounds(node.textContent ?? "", offset);
  if (!bounds) return null;
  const range = doc.createRange();
  range.setStart(node, bounds[0]);
  range.setEnd(node, bounds[1]);
  // The browser gives the nearest text even for a click in the margin.
  return holdsPoint(range, x, y) && wordFrom(range.toString()) ? range : null;
}

/** Shows a range as selected, so the reader sees which word the menu is about. */
export function selectRange(doc: Document, range: Range) {
  const selection = doc.getSelection();
  if (!selection) return;
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Where a range is in this window. A book page's own frame adds its place on the page. */
export function screenRect(range: Range) {
  const rects = range.getClientRects();
  // A word split over two lines gets its menu at the last piece.
  const rect = rects[rects.length - 1] ?? range.getBoundingClientRect();
  const frame = range.startContainer.ownerDocument?.defaultView?.frameElement?.getBoundingClientRect();
  return {
    left: rect.left + (frame?.left ?? 0),
    top: rect.top + (frame?.top ?? 0),
    width: rect.width,
    height: rect.height,
  };
}
