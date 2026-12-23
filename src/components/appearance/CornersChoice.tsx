"use client";

import { SegmentedChoice } from "@/components/ui/segmented-choice";
import { CORNERS, type Corners } from "./corners";
import { useRootSetting } from "./useRootSetting";

/** A small sheet with the corner it stands for. */
function Swatch({ corners }: { corners: Corners }) {
  return (
    <span
      aria-hidden="true"
      className="size-3.5 shrink-0 border-t-2 border-l-2 border-current"
      style={{ borderTopLeftRadius: corners === "round" ? 8 : 0 }}
    />
  );
}

/** Round or square corners for the whole interface. */
export function CornersChoice({ labelledBy, className }: { labelledBy: string; className?: string }) {
  const [corners, setCorners] = useRootSetting(CORNERS);
  return (
    <SegmentedChoice
      className={className}
      labelledBy={labelledBy}
      value={corners}
      onChange={setCorners}
      options={[
        ["round", <span key="round" className="inline-flex items-center gap-2"><Swatch corners="round" />Round</span>],
        ["square", <span key="square" className="inline-flex items-center gap-2"><Swatch corners="square" />Square</span>],
      ]}
    />
  );
}
