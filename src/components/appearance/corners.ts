import type { RootSetting } from "./rootSetting";

/** "round": soft, hand-cut paper edges with a little paper grain. "square": the crisp card-stock look. */
export type Corners = "round" | "square";

export const CORNERS: RootSetting<Corners> = {
  storageKey: "bj-corners",
  name: "corners",
  values: ["round", "square"],
  fallback: "round",
};
