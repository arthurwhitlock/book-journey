import type { RootSetting } from "./rootSetting";

/** Which colors somebody can't tell apart. Everything but "standard" also adds marks that need no color. */
export type ColorVision = "standard" | "red-green" | "blue-yellow" | "no-color";

export const COLOR_VISION: RootSetting<ColorVision> = {
  storageKey: "bj-color-vision",
  name: "colorVision",
  values: ["standard", "red-green", "blue-yellow", "no-color"],
  fallback: "standard",
};
