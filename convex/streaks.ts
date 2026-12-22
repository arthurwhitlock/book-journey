import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import {
  getAuthUserIdFromIdentity,
  getProfileByAuthUserId,
  getProfileDisplayName,
  requireIdentity,
} from "./lib/authProfile";
import { streakAfterSession, streaksOf } from "./lib/streaks";

/** The dashboard shows this many groups, the ones read in most recently. */
const MAX_SHOWN = 5;

async function viewerOf(ctx: QueryCtx) {
  const identity = await requireIdentity(ctx);
  return getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
}

/** What a streak's group is called, or null when its room or host is gone. */
async function groupName(ctx: QueryCtx, group: string, viewerId: Id<"profiles">): Promise<string | null> {
  const id = group.slice(group.indexOf(":") + 1);
  if (group.startsWith("room:")) {
    const roomId = ctx.db.normalizeId("rooms", id);
    return roomId ? ((await ctx.db.get(roomId))?.name ?? null) : null;
  }
  const hostId = ctx.db.normalizeId("profiles", id);
  if (!hostId) return null;
  if (hostId === viewerId) return "Sessions you host";
  const host = await ctx.db.get(hostId);
  return host ? `Sessions with ${getProfileDisplayName(host) ?? "a host"}` : null;
}

/** The viewer's reading streaks, one for each group they read in. */
export const listMyStreaksServer = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await viewerOf(ctx);
    if (!viewer) return [];
    const shown = [];
    for (const streak of await streaksOf(ctx, viewer._id)) {
      // A deleted room can't meet again, so its streak isn't listed.
      const name = await groupName(ctx, streak.group, viewer._id);
      if (name) shown.push({ ...streak, name });
      if (shown.length >= MAX_SHOWN) break;
    }
    return shown;
  },
});

/** What this ended session did to the viewer's streak, or null when there is nothing to say. */
export const getStreakAfterSessionServer = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const viewer = await viewerOf(ctx);
    const session = await ctx.db.get(args.sessionId);
    if (!viewer || !session) return null;
    return streakAfterSession(ctx, session, viewer._id);
  },
});
