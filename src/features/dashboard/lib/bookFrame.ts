"use client";

/**
 * Where on the screen the book in your hands may go.
 *
 * Panels drawn over the room (the header, the sessions notebook, the bars at the
 * bottom) carry `data-book-avoid="top" | "bottom" | "left" | "right"`. This module
 * measures them and keeps the space they leave free, so the 3D book is placed and
 * sized to fit beside them, at any window size, and moves when a panel opens,
 * closes or changes size.
 */

export type BookAvoidSide = "top" | "bottom" | "left" | "right";
export type BookInsets = { top: number; right: number; bottom: number; left: number };
/** The free box, in canvas pixels: its centre measured from the canvas centre (y down), and its size. */
export type BookBox = { cx: number; cy: number; width: number; height: number };

export const BOOK_AVOID_ATTR = "data-book-avoid";

/** Used until the panels have been measured. */
const FALLBACK: BookInsets = { top: 138, right: 0, bottom: 142, left: 0 };
/** Space kept between the book and any panel. */
const GAP = 20;
/** Below this, a side panel covers too much of the screen to sit beside; the book goes behind it. */
const MIN_SIDE_ROOM = 280;
const MIN_ROOM = 160;

let insets: BookInsets = FALLBACK;
let measured = false;
const listeners = new Set<() => void>();

export function readBookInsets(): BookInsets {
  return insets;
}

export function subscribeBookInsets(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function same(a: BookInsets, b: BookInsets) {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}

/** Measures every marked panel now, in window pixels. */
export function measureBookInsets(): BookInsets {
  if (typeof document === "undefined") return insets;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const next: BookInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  let found = false;
  for (const element of Array.from(document.querySelectorAll(`[${BOOK_AVOID_ATTR}]`))) {
    const side = element.getAttribute(BOOK_AVOID_ATTR) as BookAvoidSide | null;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (rect.right <= 0 || rect.left >= vw || rect.bottom <= 0 || rect.top >= vh) continue;
    found = true;
    if (side === "top") next.top = Math.max(next.top, Math.round(rect.bottom));
    else if (side === "bottom") next.bottom = Math.max(next.bottom, Math.round(vh - rect.top));
    else if (side === "left") next.left = Math.max(next.left, Math.round(rect.right));
    else if (side === "right") next.right = Math.max(next.right, Math.round(vw - rect.left));
  }
  const value = found ? next : FALLBACK;
  if (!measured || !same(value, insets)) {
    insets = value;
    // Panels below the top bar (the notebook) start where it ends.
    document.documentElement.style.setProperty("--bj-room-top", `${value.top}px`);
    measured = true;
    for (const listener of listeners) listener();
  }
  return insets;
}

/**
 * Keeps the measurements current while the room is on screen: on resize, when a
 * panel mounts, unmounts or changes size, and when its slide-in animation ends.
 * Returns a function that stops watching.
 */
export function watchBookInsets(): () => void {
  if (typeof window === "undefined") return () => {};
  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      measureBookInsets();
      observeSizes();
    });
  };
  const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
  const observed = new Set<Element>();
  function observeSizes() {
    if (!sizes) return;
    for (const element of Array.from(document.querySelectorAll(`[${BOOK_AVOID_ATTR}]`))) {
      if (!observed.has(element)) {
        observed.add(element);
        sizes.observe(element);
      }
    }
    for (const element of observed) {
      if (!element.isConnected) {
        sizes.unobserve(element);
        observed.delete(element);
      }
    }
  }
  const mutations = new MutationObserver(schedule);
  mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: [BOOK_AVOID_ATTR] });
  window.addEventListener("resize", schedule);
  document.addEventListener("animationend", schedule, true);
  document.addEventListener("transitionend", schedule, true);
  schedule();
  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    sizes?.disconnect();
    mutations.disconnect();
    window.removeEventListener("resize", schedule);
    document.removeEventListener("animationend", schedule, true);
    document.removeEventListener("transitionend", schedule, true);
  };
}

/**
 * The free box for the book inside a canvas, given the canvas's place in the window.
 * A side panel that would leave too little room is ignored, so on a phone the book
 * stays in the middle, behind the notebook, rather than shrinking to nothing.
 */
export function freeBookBox(canvas: { left: number; top: number; width: number; height: number }, at: BookInsets): BookBox {
  const vw = typeof window === "undefined" ? canvas.left + canvas.width : window.innerWidth;
  const vh = typeof window === "undefined" ? canvas.top + canvas.height : window.innerHeight;
  // Insets measured in the window, moved into the canvas.
  let left = Math.max(0, at.left - canvas.left);
  let right = Math.max(0, at.right - (vw - (canvas.left + canvas.width)));
  const top = Math.max(0, at.top - canvas.top);
  const bottom = Math.max(0, at.bottom - (vh - (canvas.top + canvas.height)));
  if (canvas.width - left - right - 2 * GAP < MIN_SIDE_ROOM) {
    left = 0;
    right = 0;
  }
  const x0 = left + GAP;
  const x1 = canvas.width - right - GAP;
  const y0 = top + GAP;
  const y1 = canvas.height - bottom - GAP;
  const width = Math.max(MIN_ROOM, x1 - x0);
  const height = Math.max(MIN_ROOM, y1 - y0);
  return {
    cx: (x0 + x1) / 2 - canvas.width / 2,
    cy: (y0 + y1) / 2 - canvas.height / 2,
    width,
    height,
  };
}
