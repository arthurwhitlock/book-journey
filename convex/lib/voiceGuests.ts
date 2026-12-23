import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The Discord account id behind a BookJourney auth user, if they signed in with Discord. */
export async function discordIdOfAuthUser(
  ctx: QueryCtx | MutationCtx,
  authUserId: Id<"users">,
): Promise<string | null> {
  const account = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", authUserId).eq("provider", "discord"))
    .first();
  return account?.providerAccountId ?? null;
}

/** Whether this Discord account is in the host's voice channel, which lets it join the session. */
export async function isVoiceGuest(
  ctx: QueryCtx | MutationCtx,
  sessionId: Id<"sessions">,
  authUserId: Id<"users">,
): Promise<boolean> {
  const discordUserId = await discordIdOfAuthUser(ctx, authUserId);
  if (!discordUserId) return false;
  const row = await ctx.db
    .query("sessionVoiceGuests")
    .withIndex("by_sessionId_discordUserId", (q) =>
      q.eq("sessionId", sessionId).eq("discordUserId", discordUserId),
    )
    .first();
  return row !== null;
}

export async function deleteVoiceGuests(ctx: MutationCtx, sessionId: Id<"sessions">) {
  const rows = await ctx.db
    .query("sessionVoiceGuests")
    .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
    .collect();
  for (const row of rows) {
    await ctx.db.delete(row._id);
  }
}
