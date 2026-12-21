"use client";

import Lenis from "lenis";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Light smooth scrolling (Lenis) on the public pages only. The reading room,
 * the reader and the dashboard have their own scroll areas and 3D shelf, so
 * they keep the browser's own scrolling. Off when the system asks for reduced
 * motion.
 */
const SMOOTH_PATHS = new Set(["/", "/pricing", "/terms", "/refunds", "/privacy", "/books"]);

export function SmoothScroll() {
  const pathname = usePathname();
  const enabled = SMOOTH_PATHS.has(pathname ?? "");

  useEffect(() => {
    if (!enabled) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const lenis = new Lenis({ lerp: 0.1, smoothWheel: true, anchors: true, autoRaf: true });
    return () => lenis.destroy();
  }, [enabled]);

  return null;
}
