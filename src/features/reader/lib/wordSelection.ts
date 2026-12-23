import { sentenceBounds, type WordPlace } from "./wordRole";

// Built at runtime: the project targets ES2017, which has no \p{} in regex literals.
const EDGE_PUNCTUATION = new RegExp("^[^\\p{L}\\p{N}]+|[^\\p{L}\\p{N}]+$", "gu");

/** The word (or up to three words) in a selection, or null when it is something longer. */
export function wordFrom(selected: string): string | null {
  const text = selected.replace(/\s+/g, " ").trim();
  if (!text || text.length > 48 || text.split(" ").length > 3) return null;
  return text.replace(EDGE_PUNCTUATION, "") || null;
}

/** The sentence around a word, so a saved word keeps its meaning in context. */
export function sentenceAround(word: string, { before, after }: WordPlace) {
  const text = before + word + after;
  const tidy = (part: string) => part.replace(/\s+/g, " ").trim();
  if (tidy(text).length <= 240) return tidy(text);
  const [from, to] = sentenceBounds(text, before.length);
  const sentence = tidy(text.slice(from, to));
  return sentence.length <= 240 ? sentence : `${sentence.slice(0, 237)}…`;
}

/** The paragraph's text on both sides of the word in a range. */
export function placeIn(paragraph: Element, range: Range, word: string): WordPlace {
  const text = paragraph.textContent ?? "";
  const lead = paragraph.ownerDocument.createRange();
  lead.selectNodeContents(paragraph);
  lead.setEnd(range.startContainer, range.startOffset);
  // The range can start with a quotation mark that isn't part of the word.
  const at = Math.max(text.indexOf(word, lead.toString().length), 0);
  return { before: text.slice(0, at), after: text.slice(at + word.length) };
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

/** A press that moves farther than this selects text or turns the page. */
const STILL_PX = 6;

type WordListener = {
  /** Every press on the page. True when the press was only for closing something. */
  onPress?: () => boolean | void;
  /** Whether words can be asked about here, which they can't on blurred text. */
  accepts: (target: Element) => boolean;
  onWord: (range: Range) => void;
};

/**
 * Asks about a word when it is clicked, tapped or right-clicked. Selecting text only selects
 * it; a right-click on a selection of a few words asks about them together.
 */
export function listenForWords(doc: Document, { onPress, accepts, onWord }: WordListener) {
  let press = { x: 0, y: 0, type: "mouse", spent: false };
  const report = (event: MouseEvent) => {
    const target = event.target as Element | null;
    // Not `instanceof`: a book page is another window with an Element of its own.
    if (target?.nodeType !== 1 || !accepts(target)) return false;
    const range = wordRangeAt(doc, event.clientX, event.clientY);
    if (!range) return false;
    selectRange(doc, range);
    onWord(range);
    return true;
  };
  const onPointerDown = (event: PointerEvent) => {
    press = { x: event.clientX, y: event.clientY, type: event.pointerType, spent: onPress?.() === true };
  };
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || press.spent) return;
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > STILL_PX) return;
    if ((event.target as Element | null)?.closest?.("a[href], button")) return;
    report(event);
  };
  const onContextMenu = (event: MouseEvent) => {
    // A long press on a touch screen selects text; Shift gives the browser's own menu.
    if (press.type === "touch" || event.shiftKey) return;
    if (report(event)) event.preventDefault();
  };
  doc.addEventListener("pointerdown", onPointerDown, true);
  doc.addEventListener("click", onClick);
  doc.addEventListener("contextmenu", onContextMenu);
  return () => {
    doc.removeEventListener("pointerdown", onPointerDown, true);
    doc.removeEventListener("click", onClick);
    doc.removeEventListener("contextmenu", onContextMenu);
  };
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
