/** How far a finger moves to turn a page, and how long that may take. */
const SWIPE_PX = 45;
const SWIPE_MS = 900;

/**
 * Turns pages with a finger: 1 for a swipe to the left (the next page), -1 to the right.
 * Selecting text, scrolling and two fingers are left alone.
 */
export function listenForSwipes(target: Document | HTMLElement, onSwipe: (direction: -1 | 1) => void) {
  const doc = target.nodeType === 9 ? (target as Document) : target.ownerDocument;
  let from: { x: number; y: number; at: number } | null = null;
  const onStart = (event: Event) => {
    const { touches } = event as TouchEvent;
    const touch = touches.length === 1 ? touches[0]! : null;
    // Screen places: a book page's own frame can move while the finger does.
    from = touch ? { x: touch.screenX, y: touch.screenY, at: Date.now() } : null;
  };
  const onEnd = (event: Event) => {
    const touch = (event as TouchEvent).changedTouches[0];
    const start = from;
    from = null;
    if (!touch || !start || Date.now() - start.at > SWIPE_MS) return;
    const across = touch.screenX - start.x;
    const down = touch.screenY - start.y;
    if (Math.abs(across) < SWIPE_PX || Math.abs(across) < Math.abs(down) * 1.5) return;
    const selection = doc?.getSelection();
    if (selection && !selection.isCollapsed) return;
    onSwipe(across < 0 ? 1 : -1);
  };
  const onCancel = () => {
    from = null;
  };
  target.addEventListener("touchstart", onStart, { passive: true });
  target.addEventListener("touchend", onEnd, { passive: true });
  target.addEventListener("touchcancel", onCancel);
  return () => {
    target.removeEventListener("touchstart", onStart);
    target.removeEventListener("touchend", onEnd);
    target.removeEventListener("touchcancel", onCancel);
  };
}
