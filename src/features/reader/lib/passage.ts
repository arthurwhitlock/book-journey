/**
 * A "part" of the book that one reader reads in their turn.
 * EPUB: `section` is the spine index, `start`/`end` are paragraph indexes in it (0-based).
 * PDF: `section` is always 0, `start`/`end` are page numbers (1-based).
 */
export type FocusPassage = {
  section: number;
  start: number;
  end: number;
};

export type PassageAnchor = { section: number; start: number };

export function samePassage(a: FocusPassage | null | undefined, b: FocusPassage | null | undefined) {
  if (!a || !b) return a === b;
  return a.section === b.section && a.start === b.start && a.end === b.end;
}

/**
 * Elements that hold the text of one paragraph. Every device must find the same
 * list for the same file, so this works on the plain markup (no styles, no layout).
 */
const TEXT_BLOCK_SELECTOR =
  "p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, dt, dd, figcaption, td, div, section";

function hasText(element: Element) {
  return (element.textContent ?? "").trim().length > 0;
}

export function findTextBlocks(root: Element | null | undefined): Element[] {
  if (!root) return [];
  const candidates = Array.from(root.querySelectorAll(TEXT_BLOCK_SELECTOR)).filter(hasText);
  const candidateSet = new Set(candidates);
  // Keep the innermost text holders only, so a <div> around paragraphs isn't counted twice.
  return candidates.filter((element) => {
    for (const child of Array.from(element.querySelectorAll(TEXT_BLOCK_SELECTOR))) {
      if (candidateSet.has(child)) return false;
    }
    return true;
  });
}
