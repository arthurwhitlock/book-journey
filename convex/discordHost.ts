import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { httpAction, internalMutation, type MutationCtx } from "./_generated/server";
import { getProfileByAuthUserId, getProfileDisplayName } from "./lib/authProfile";
import { botAuthorized } from "./discordQueue";
import { advanceTurn, postponeOf, skipTurnOf } from "./queue";
import { boardRowOf } from "./lib/queueBoard";
import { endSessionNow } from "./sessions";

/**
 * The host's controls in Discord.
 *
 * The Aura bot's queue message has a Host controls button. Discord shows a
 * button to everyone, so the check happens here: the bot sends who pressed it
 * (their Discord id) and BookJourney answers only for the session's host, the
 * BookJourney account signed in with that Discord account. Everyone else gets
 * "not_host" and nothing changes. Each press of a control is checked again.
 *
 * POST /bot/queue/host (Authorization: Bearer AURA_BOT_SECRET)
 * Body: { sessionId, discordUserId, action, panelOpened? }
 *   check: just says whether they are the host, and who reads now
 *   next: the reader finished their part; it counts for them and the part moves on
 *   skip: skip the reader now; the part stays where it is
 *   back: the reader now swaps with the next one
 *   end: end the session (the bot asks the host to confirm first)
 *   panelOpened: the host just opened a new private panel; it shows under the
 *   queue message, so the queue message moves to the bottom again
 * Answer: { status, reading?, next? } where status is one of
 *   "ok" | "not_host" | "ended" | "not_found" | "nobody_reading" | "nobody_after"
 */

const SNOWFLAKE = /^\d{17,20}$/;
export const HOST_ACTIONS = ["check", "next", "skip", "back", "end"] as const;
export type HostAction = (typeof HOST_ACTIONS)[number];
export type HostStatus = "ok" | "not_host" | "ended" | "not_found" | "nobody_reading" | "nobody_after";
export type HostResult = { status: HostStatus; reading?: string; next?: string };

export function parseHostRequest(
  body: unknown,
): { sessionId: string; discordUserId: string; action: HostAction; panelOpened?: true } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.sessionId !== "string" || !/^[a-z0-9]{10,64}$/.test(b.sessionId)) return null;
  if (typeof b.discordUserId !== "string" || !SNOWFLAKE.test(b.discordUserId)) return null;
  const action = HOST_ACTIONS.find((known) => known === b.action);
  if (!action) return null;
  return {
    sessionId: b.sessionId,
    discordUserId: b.discordUserId,
    action,
    ...(b.panelOpened === true ? { panelOpened: true as const } : {}),
  };
}

const nameOf = (profile: Doc<"profiles"> | null) =>
  (getProfileDisplayName(profile) ?? "Reader").trim().slice(0, 80) || "Reader";

/** Who reads now and who is next, as names, for the host's private panel. */
async function turnsOf(ctx: MutationCtx, session: Doc<"sessions">) {
  const queue = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", session._id))
    .order("asc")
    .collect();
  const reading = queue.find((item) => item.status === "reading" && !item.awaySince && !item.leftAt);
  const next = queue.find(
    (item) =>
      item.status === "waiting" &&
      !item.isSkipped &&
      !item.awaySince &&
      !item.leftAt &&
      (!reading || item.position > reading.position),
  );
  return { reading, next };
}

const statusValidator = v.union(
  v.literal("ok"),
  v.literal("not_host"),
  v.literal("ended"),
  v.literal("not_found"),
  v.literal("nobody_reading"),
  v.literal("nobody_after"),
);

export const hostActionFromDiscordInternal = internalMutation({
  args: {
    sessionId: v.string(),
    discordUserId: v.string(),
    action: v.union(v.literal("check"), v.literal("next"), v.literal("skip"), v.literal("back"), v.literal("end")),
    panelOpened: v.optional(v.literal(true)),
  },
  returns: v.object({ status: statusValidator, reading: v.optional(v.string()), next: v.optional(v.string()) }),
  handler: async (ctx, args): Promise<HostResult> => {
    const sessionId = ctx.db.normalizeId("sessions", args.sessionId);
    if (!sessionId) return { status: "not_found" };
    const session = await ctx.db.get(sessionId);
    if (!session) return { status: "not_found" };

    // Only the host, found through the Discord account they signed in with. No record is made here.
    const account = await ctx.db
      .query("authAccounts")
      .withIndex("providerAndAccountId", (q) =>
        q.eq("provider", "discord").eq("providerAccountId", args.discordUserId),
      )
      .unique();
    const profile = account ? await getProfileByAuthUserId(ctx, account.userId) : null;
    if (!profile) return { status: "not_host" };
    const participant = await ctx.db
      .query("participants")
      .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", profile._id))
      .unique();
    const isHost = profile._id === session.createdBy || participant?.role === "host";
    if (!isHost) return { status: "not_host" };
    if (session.status !== "active") return { status: "ended" };

    const answer = async (status: HostStatus): Promise<HostResult> => {
      const fresh = (await ctx.db.get(sessionId)) ?? session;
      const { reading, next } = await turnsOf(ctx, fresh);
      return {
        status,
        ...(reading ? { reading: nameOf(await ctx.db.get(reading.userId)) } : {}),
        ...(next ? { next: nameOf(await ctx.db.get(next.userId)) } : {}),
      };
    };

    if (args.action === "check") {
      // The host's new private panel sits under the queue message, where only they see it: move the message below it.
      if (args.panelOpened) {
        const row = await boardRowOf(ctx, sessionId);
        if (row?.messageId) {
          await ctx.scheduler.runAfter(0, internal.discordBoard.pushBoard, { sessionId, toBottom: true });
        }
      }
      return answer("ok");
    }
    if (args.action === "end") {
      await endSessionNow(ctx, session);
      return { status: "ok" };
    }

    const { reading } = await turnsOf(ctx, session);
    if (!reading) return answer("nobody_reading");
    if (args.action === "next") {
      await advanceTurn(ctx, session);
      return answer("ok");
    }
    if (args.action === "skip") {
      await skipTurnOf(ctx, session, reading.userId);
      return answer("ok");
    }
    const moved = await postponeOf(ctx, session, reading.userId);
    return answer(moved === "nobody_after" ? "nobody_after" : "ok");
  },
});

/** POST /bot/queue/host, called only by the Aura bot. */
export const discordQueueHost = httpAction(async (ctx, request) => {
  if (!botAuthorized(request)) return new Response("unauthorized", { status: 401 });
  const input = parseHostRequest(await request.json().catch(() => null));
  if (!input) return Response.json({ error: "invalid" }, { status: 400 });
  const result = await ctx.runMutation(internal.discordHost.hostActionFromDiscordInternal, input);
  return Response.json(result, { headers: { "cache-control": "no-store" } });
});
