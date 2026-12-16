"use client";

import { useBackgroundTheme } from "@/components/background/BackgroundProvider";
import { useTheme } from "next-themes";

export function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function useThemeGlow() {
  const { theme } = useBackgroundTheme();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme !== "light";

  const orb = theme.orb1;

  // Soft paper shadows: the room gives the color, cards only lift a little.
  return {
    /** Large shadow for outer section wrappers */
    sectionShadow: isDark
      ? "0 24px 60px -30px rgba(0,0,0,0.7), inset 0 1px 0 rgba(255,240,220,0.04)"
      : "0 24px 60px -32px rgba(70,45,20,0.28), inset 0 1px 0 rgba(255,255,255,0.7)",

    /** Shadow for card containers */
    cardShadow: isDark
      ? "0 14px 36px -22px rgba(0,0,0,0.75), inset 0 1px 0 rgba(255,240,220,0.05)"
      : "0 14px 36px -24px rgba(70,45,20,0.3), inset 0 1px 0 rgba(255,255,255,0.75)",

    /** Hover shadow for interactive cards */
    cardHoverShadow: isDark
      ? "0 18px 40px -18px rgba(0,0,0,0.8), inset 0 1px 0 rgba(255,240,220,0.07)"
      : "0 18px 40px -20px rgba(70,45,20,0.36), inset 0 1px 0 rgba(255,255,255,0.8)",

    /** Resting shadow for list items */
    itemShadow: isDark
      ? "0 6px 18px -12px rgba(0,0,0,0.7)"
      : "0 6px 18px -14px rgba(70,45,20,0.28)",

    /** Hover shadow for list items */
    itemHoverShadow: isDark
      ? "0 12px 28px -14px rgba(0,0,0,0.8)"
      : "0 12px 28px -16px rgba(70,45,20,0.34)",

    orb,
    isDark,
  };
}
