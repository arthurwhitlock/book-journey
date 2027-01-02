/** Where the notification island sits: at the top center, clear of anything to press. */

export type Box = { left: number; top: number; right: number; bottom: number };

/** From the top edge, the same as .bj-island in globals.css. */
const TOP = 12;
const GAP = 8;
/** It never goes lower than this, so it always reads as the top of the page. */
const LOWEST = 240;

const PRESSABLE =
  'button, a[href], input, select, textarea, summary, [role="button"], [role="tab"], [role="switch"], h1, h2';

function overlap(a: Box, b: Box) {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 0 && height > 0 ? width * height : 0;
}

/**
 * The highest place at the top center that covers none of `taken`.
 * If every place covers something, the one that covers the least.
 */
export function placeIsland(
  taken: readonly Box[],
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): number {
  const left = (viewport.width - size.width) / 2;
  const lowest = Math.min(LOWEST, viewport.height * 0.3);
  const places = [TOP, ...taken.map((box) => Math.round(box.bottom + GAP))]
    .filter((top) => top >= TOP && top <= lowest)
    .sort((a, b) => a - b);
  let best = TOP;
  let least = Infinity;
  for (const top of places) {
    const island = { left: left - GAP, right: left + size.width + GAP, top, bottom: top + size.height };
    const covered = taken.reduce((sum, box) => sum + overlap(island, box), 0);
    if (covered === 0) return top;
    if (covered < least) {
      least = covered;
      best = top;
    }
  }
  return best;
}

/** Where the words of a title are; its own box is often as wide as the page. */
function wordsBox(title: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(title);
  const words = range.getBoundingClientRect();
  const own = title.getBoundingClientRect();
  const left = Math.max(words.left, own.left);
  return new DOMRect(left, words.top, Math.min(words.right, own.right) - left, words.height);
}

/** The buttons, links, fields and titles near the top of the page as it is now. */
function takenPlaces(island: Element): Box[] {
  const taken: Box[] = [];
  for (const element of document.querySelectorAll(PRESSABLE)) {
    if (island.contains(element)) continue;
    const box = /^H[12]$/.test(element.tagName) ? wordsBox(element) : element.getBoundingClientRect();
    if (box.width < 4 || box.height < 4 || box.bottom <= 0 || box.top > LOWEST * 2) continue;
    // What lies under a dialog or a full-window view can't be pressed, so it may be covered.
    const x = Math.min(Math.max((box.left + box.right) / 2, 0), window.innerWidth - 1);
    const y = Math.max((box.top + box.bottom) / 2, 0);
    const onTop = document.elementsFromPoint(x, y).find((hit) => !island.contains(hit));
    if (onTop && (element.contains(onTop) || onTop.contains(element))) taken.push(box);
  }
  return taken;
}

export function findPlace(island: Element, size: { width: number; height: number }): number {
  return placeIsland(takenPlaces(island), size, { width: window.innerWidth, height: window.innerHeight });
}
