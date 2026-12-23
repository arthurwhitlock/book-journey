export type Box = { left: number; top: number; width: number; height: number };
export type Size = { width: number; height: number };

const GAP = 14;
const EDGE = 12;

function clamp(value: number, max: number) {
  return Math.max(EDGE, Math.min(value, Math.max(EDGE, max)));
}

/** One box around several, so a step can point at two buttons at once. Null for none. */
export function unionBox(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  const bottom = Math.max(...boxes.map((b) => b.top + b.height));
  return { left, top, width: right - left, height: bottom - top };
}

/**
 * Where the tour's card goes: beside what it talks about, on the first side with
 * room (below, above, right, left), and always whole on the screen. With nothing
 * to point at it sits in the middle; next to something too large to stand beside,
 * it rests at the bottom of the screen.
 */
export function placeCard(target: Box | null, card: Size, view: Size): { left: number; top: number } {
  const maxLeft = view.width - card.width - EDGE;
  const maxTop = view.height - card.height - EDGE;
  if (!target) {
    return { left: clamp((view.width - card.width) / 2, maxLeft), top: clamp((view.height - card.height) / 2, maxTop) };
  }
  const right = target.left + target.width;
  const bottom = target.top + target.height;
  const middleX = clamp(target.left + target.width / 2 - card.width / 2, maxLeft);
  const middleY = clamp(target.top + target.height / 2 - card.height / 2, maxTop);

  if (bottom + GAP <= maxTop) return { left: middleX, top: bottom + GAP };
  if (target.top - GAP - card.height >= EDGE) return { left: middleX, top: target.top - GAP - card.height };
  if (right + GAP <= maxLeft) return { left: right + GAP, top: middleY };
  if (target.left - GAP - card.width >= EDGE) return { left: target.left - GAP - card.width, top: middleY };
  return { left: middleX, top: clamp(maxTop, maxTop) };
}
