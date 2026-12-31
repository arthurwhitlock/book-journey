import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isActiveWriteDue, leftOpenFrom } from "./idleTime";

/*
 * When a session last had people in it. It has a table of its own because the session
 * row is read by every open page: writing there would send all of them the session again.
 */

export async function activityOf(ctx: QueryCtx | MutationCtx, sessionId: Id<"sessions">) {
  return ctx.db
    .query("sessionActivity")
    .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
    .first();
}

/**
 * Writes down that people are in the session now. With `people`, only when one of them
 * takes part in it: someone who only opened its link doesn't keep it open.
 */
export async function markSessionActive(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
  people?: Iterable<Id<"profiles">>,
): Promise<void> {
  const now = Date.now();
  const row = await activityOf(ctx, sessionId);
  if (!isActiveWriteDue(row?.lastActiveAt, now)) return;
  if (people && !(await anyTakesPart(ctx, sessionId, people))) return;
  if (row) await ctx.db.patch(row._id, { lastActiveAt: now });
  else await ctx.db.insert("sessionActivity", { sessionId, lastActiveAt: now });
}

async function anyTakesPart(ctx: MutationCtx, sessionId: Id<"sessions">, people: Iterable<Id<"profiles">>) {
  for (const userId of people) {
    const participant = await ctx.db
      .query("participants")
      .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", userId))
      .first();
    if (participant) return true;
  }
  return false;
}

/** Since when the session has been left open; null while it should stay. */
export async function leftOpenSince(ctx: MutationCtx, session: Doc<"sessions">): Promise<number | null> {
  const row = await activityOf(ctx, session._id);
  if (!row || session.status !== "active") return null;
  const now = Date.now();
  if (leftOpenFrom(row.lastActiveAt, now) === null) return null;
  const eventId = session.discordEvent?.eventId;
  const event = eventId
    ? await ctx.db
        .query("discordEvents")
        .withIndex("by_eventId", (q) => q.eq("eventId", eventId))
        .first()
    : null;
  return leftOpenFrom(row.lastActiveAt, now, event?.startsAt);
}

export async function deleteSessionActivity(ctx: MutationCtx, sessionId: Id<"sessions">): Promise<void> {
  const row = await activityOf(ctx, sessionId);
  if (row) await ctx.db.delete(row._id);
}
