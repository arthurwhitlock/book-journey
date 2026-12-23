"use client";

import { SegmentedChoice } from "@/components/ui/segmented-choice";
import { cn } from "@/lib/utils";
import { COLOR_VISION, type ColorVision } from "./colorVision";
import { useRootSetting } from "./useRootSetting";

const LABELS: Record<ColorVision, string> = {
  standard: "Standard",
  "red-green": "Red-green",
  "blue-yellow": "Blue-yellow",
  "no-color": "No color",
};

const WHAT_CHANGES: Record<ColorVision, string> = {
  standard: "Pick the colors you mix up, and the page marks things in a way you can see.",
  "red-green": "Green turns blue and red turns orange on the site. In a book, a line marks the part being read.",
  "blue-yellow": "The part being read is pink with a line beside it, because yellow fades into the page.",
  "no-color": "The part being read is gray with a line beside it, and found words are white on black or black on white.",
};

/** Color blindness options for the site and the reader. */
export function ColorVisionChoice({ labelledBy, className }: { labelledBy: string; className?: string }) {
  const [vision, setVision] = useRootSetting(COLOR_VISION);
  return (
    <div className={cn("space-y-1.5", className)}>
      <SegmentedChoice
        size="sm"
        labelledBy={labelledBy}
        value={vision}
        onChange={setVision}
        options={COLOR_VISION.values.map((value) => [value, LABELS[value]] as const)}
      />
      <p aria-live="polite" className="text-xs text-muted-foreground">
        {WHAT_CHANGES[vision]}
      </p>
    </div>
  );
}
