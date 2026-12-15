"use client";

import { useEffect, useRef } from "react";

import { useBackgroundTheme } from "@/components/background/BackgroundProvider";

export function MouseSpotlight() {
  const ref = useRef<HTMLDivElement>(null);
  const { effects } = useBackgroundTheme();
  const isLively = effects === "lively";

  useEffect(() => {
    const el = ref.current;
    if (!el || !isLively) return;

    let raf: number;

    const onMove = ({ clientX: x, clientY: y }: MouseEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.transform = `translate(${x - 350}px, ${y - 350}px)`;
      });
    };

    window.addEventListener("mousemove", onMove, { passive: true });
    return () => {
      window.removeEventListener("mousemove", onMove);
      cancelAnimationFrame(raf);
    };
  }, [isLively]);

  if (!isLively) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[1] overflow-hidden">
      <div
        ref={ref}
        className="absolute top-0 left-0 size-[700px] rounded-full will-change-transform"
        style={{
          background:
            "radial-gradient(circle, rgba(88,101,242,0.13) 0%, rgba(88,101,242,0.05) 50%, transparent 70%)",
        }}
      />
    </div>
  );
}
