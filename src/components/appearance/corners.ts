/** "round": soft, hand-cut paper edges with a little paper grain. "square": the crisp card-stock look. */
export type Corners = "round" | "square";

export const DEFAULT_CORNERS: Corners = "round";
export const CORNERS_KEY = "bj-corners";

/** Runs before the first paint, so someone who picked square never sees round corners flash. */
export const CORNERS_SCRIPT = `try{if(localStorage.getItem("${CORNERS_KEY}")==="square")document.documentElement.dataset.corners="square"}catch(e){}`;
