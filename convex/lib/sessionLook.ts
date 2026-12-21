import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hasPlus } from "./plus";

/**
 * A Plus host's look for one session: the reading room everyone in it sees
 * and the color of its Discord message. Kept in step with the rooms in
 * src/components/background/themes.ts. It shows only while the host has Plus.
 */
export const SESSION_LOOKS: Record<string, { name: string; accent: string }> = {
  library: { name: "Library", accent: "#c8843a" },
  study: { name: "Study", accent: "#c9a14a" },
  attic: { name: "Attic", accent: "#b98d55" },
  cafe: { name: "Café", accent: "#d4793a" },
  midnight: { name: "Midnight", accent: "#8aa6ff" },
  rosewood: { name: "Rosewood", accent: "#e08a8a" },
  sage: { name: "Sage", accent: "#9cc39a" },
  ember: { name: "Ember", accent: "#ff8a3d" },
};

/** The session's look, or null when it has none or its host no longer has Plus. */
export async function sessionLookOf(
  ctx: QueryCtx | MutationCtx,
  session: Doc<"sessions">,
): Promise<{ themeId: string; name: string; accent: string } | null> {
  const themeId = session.look?.themeId;
  const look = themeId ? SESSION_LOOKS[themeId] : undefined;
  if (!themeId || !look) return null;
  if (!(await hasPlus(ctx, session.createdBy))) return null;
  return { themeId, ...look };
}
