"use client";

import { type RefObject, useEffect, useState } from "react";

const IDLE_AFTER_MS = 3000;

/**
 * For controls inside the reader: in screen share view they fade out while nobody uses them,
 * so listeners see the page and not the buttons. Their room stays, so the text never moves.
 */
export const HIDES_WHEN_IDLE =
  "transition-opacity duration-300 motion-reduce:transition-none group-data-[idle=true]/reader:pointer-events-none group-data-[idle=true]/reader:opacity-0";

/** Whether nobody has moved the pointer or a key's focus over the reader for a few seconds. */
export function useIdleControls(active: boolean, rootRef: RefObject<HTMLElement | null>) {
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!active || !root) return;
    let timer = 0;
    const rest = () => {
      // Someone is in an open menu, or going through the buttons with the keyboard.
      const inUse = root.querySelector('[aria-haspopup][data-state="open"], button:focus-visible, input:focus');
      if (inUse) timer = window.setTimeout(rest, IDLE_AFTER_MS);
      else setIdle(true);
    };
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(rest, IDLE_AFTER_MS);
    };
    wake();
    const events = ["pointermove", "pointerdown", "focusin"] as const;
    events.forEach((name) => root.addEventListener(name, wake));
    return () => {
      window.clearTimeout(timer);
      events.forEach((name) => root.removeEventListener(name, wake));
      setIdle(false);
    };
  }, [active, rootRef]);

  return active && idle;
}
