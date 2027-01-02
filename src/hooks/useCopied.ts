"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Copies text and says so for a couple of seconds. `failed` means the browser didn't allow it. */
export function useCopied() {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = useCallback(async (text: string) => {
    let next: "copied" | "failed" = "copied";
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      next = "failed";
    }
    setState(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2400);
  }, []);

  return { copied: state === "copied", failed: state === "failed", copy };
}
