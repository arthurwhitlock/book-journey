import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { httpAction, internalMutation, type MutationCtx } from "./_generated/server";
import { getProfileByAuthUserId } from "./lib/authProfile";
import { scheduleBoardRefresh } from "./lib/queueBoard";
import { appendToQueue } from "./voiceRoom";
import { clearExtraReaders, skipForNextCycles, skipTurnOf } from "./queue";

/**
 * "Join the queue" from Discord, for people with no BookJourney account.
 *
 * The Aura bot's note in the voice channel's chat has a Join the queue button.
 * When someone presses it, the bot checks they are in that voice channel and
 * calls POST /bot/queue/join here with the shared bot secret
 * (Authorization: Bearer AURA_BOT_SECRET).
 *
 * Someone with no account gets a BookJourney record under their Discord
 * account straight away: an auth user, a Discord auth account with no secret,
 * and a profile marked `discordGuest`. Their queue turns (and later XP, badges
 * and saved words) attach to that profile. When they sign in with the same
 * Discord account, Convex Auth finds the account by its Discord id and signs
 * them in as that user, so everything is already theirs; the first sign-in
 * clears `discordGuest`.
 *
 * Body: { sessionId, discordUserId, name, avatarUrl? }
 * Answer: { status: "joined" | "already" | "host" | "ended" | "not_found", place?, reading? }
 *
 * "Leave the queue" (POST /bot/queue/leave, body { sessionId, discordUserId })
 * works like leaving the voice channel: the queue entry stays, so what they
 * read stays on record, but they are hidden and skipped. If it was their turn,
 * the turn passes on. Unlike leaving the channel, staying in the channel
 * doesn't put them back; pressing Join the queue again does, at their old place.
 * Answer: { status: "left" | "not_in_queue" | "host" | "ended" | "not_found" }
 *
 * "Skip me" (POST /bot/queue/skip, body { sessionId, discordUserId }) lets the
 * reader whose turn it is pass it on: their turn is skipped, the part stays
 * where it was, and the next reader goes. Anyone else is told it isn't their
 * turn. No record is made for a Discord account that never joined.
 * Answer: { status: "skipped" | "not_reading" | "not_in_queue" | "host" | "ended" | "not_found" }
 *
 * "Skip next cycles" (POST /bot/queue/skip-cycles, same body) marks a reader
 * as skipped for their upcoming turns, passing this turn on when it is theirs.
 * They stay in the queue until they press Join the queue again.
 * Answer: { status: "skipped_cycles" | "already_skipping" | "not_in_queue" | "host" | "ended" | "not_found" }
 */

const SNOWFLAKE = /^\d{17,20}$/;

export type DiscordLeaveResult = { status: "left" | "not_in_queue" | "host" | "ended" | "not_found" };
export type DiscordSkipResult = {
  status: "skipped" | "not_reading" | "not_in_queue" | "host" | "ended" | "not_found";
};
export type DiscordSkipCyclesResult = {
  status: "skipped_cycles" | "already_skipping" | "not_in_queue" | "host" | "ended" | "not_found";
};

export type DiscordJoinResult =
  | { status: "joined" | "already"; place: number; reading: boolean }
  | { status: "host" | "ended" | "not_found" };

/** Constant-time string compare, so the secret can't be guessed a character at a time. */
export function sameSecret(given: string, expected: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

/** Checks the bot's request strictly; anything off is refused. */
export function parseJoinRequest(
  body: unknown,
): { sessionId: string; discordUserId: string; name: string; avatarUrl?: string } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.sessionId !== "string" || !/^[a-z0-9]{10,64}$/.test(b.sessionId)) return null;
  if (typeof b.discordUserId !== "string" || !SNOWFLAKE.test(b.discordUserId)) return null;
  const name =
    typeof b.name === "string" && b.name.trim() ? [...b.name.trim()].slice(0, 100).join("") : "Discord member";
  const avatarUrl =
    typeof b.avatarUrl === "string" &&
    b.avatarUrl.length <= 300 &&
    b.avatarUrl.startsWith("https://cdn.discordapp.com/")
      ? b.avatarUrl
      : undefined;
  return { sessionId: b.sessionId, discordUserId: b.discordUserId, name, avatarUrl };
}

/** The BookJourney profile behind a Discord account, made now if there is none. */
async function profileForDiscord(
  ctx: MutationCtx,
  discordUserId: string,
  name: string,
  avatarUrl: string | undefined,
): Promise<Doc<"profiles">> {
  const now = Date.now();
  const account = await ctx.db
    .query("authAccounts")
    .withIndex("providerAndAccountId", (q) =>
      q.eq("provider", "discord").eq("providerAccountId", discordUserId),
    )
    .unique();

  let authUserId: Id<"users">;
  let neverSignedIn = false;
  if (account) {
    authUserId = account.userId;
    const existing = await getProfileByAuthUserId(ctx, authUserId);
    if (existing) {
      // Keep a Discord guest's name and picture as Discord shows them now.
      // People who signed in keep what they set in BookJourney.
      await ctx.db.patch(existing._id, {
        ...(existing.discordGuest ? { name, image: avatarUrl } : {}),
        updatedAt: now,
      });
      return (await ctx.db.get(existing._id)) ?? existing;
    }
    neverSignedIn = (await ctx.db.query("authSessions").withIndex("userId", (q) => q.eq("userId", authUserId)).first()) === null;
  } else {
    authUserId = await ctx.db.insert("users", { name, ...(avatarUrl ? { image: avatarUrl } : {}) });
    await ctx.db.insert("authAccounts", {
      userId: authUserId,
      provider: "discord",
      providerAccountId: discordUserId,
    });
    neverSignedIn = true;
  }

  const profileId = await ctx.db.insert("profiles", {
    authUserId,
    // Replaced with the real token identifier on their first sign-in.
    tokenIdentifier: `discord-guest|${discordUserId}`,
    provider: "discord",
    name,
    image: avatarUrl,
    ...(neverSignedIn ? { discordGuest: true } : {}),
    createdAt: now,
    updatedAt: now,
  });
  const profile = await ctx.db.get(profileId);
  if (!profile) throw new Error("Failed to create Discord reader profile.");
  return profile;
}

/** Their place among the people still to read, 1 for the one reading now. */
async function placeInQueue(ctx: MutationCtx, sessionId: Id<"sessions">, profileId: Id<"profiles">) {
  const queue = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", sessionId))
    .order("asc")
    .collect();
  const open = queue.filter((item) => (item.status === "reading" || item.status === "waiting") && !item.awaySince);
  const reading = open.filter((item) => item.status === "reading");
  const ordered = [...reading, ...open.filter((item) => item.status !== "reading")];
  const index = ordered.findIndex((item) => item.userId === profileId);
  const mine = queue.find((item) => item.userId === profileId);
  return { place: index >= 0 ? index + 1 : ordered.length, reading: mine?.status === "reading" };
}

export const joinFromDiscordInternal = internalMutation({
  args: {
    sessionId: v.string(),
    discordUserId: v.string(),
    name: v.string(),
    avatarUrl: v.optional(v.string()),
  },
  returns: v.union(
    v.object({
      status: v.union(v.literal("joined"), v.literal("already")),
      place: v.number(),
      reading: v.boolean(),
    }),
    v.object({ status: v.union(v.literal("host"), v.literal("ended"), v.literal("not_found")) }),
  ),
  handler: async (ctx, args): Promise<DiscordJoinResult> => {
    const sessionId = ctx.db.normalizeId("sessions", args.sessionId);
    if (!sessionId) return { status: "not_found" };
    const session = await ctx.db.get(sessionId);
    if (!session) return { status: "not_found" };
    if (session.status !== "active") return { status: "ended" };

    const profile = await profileForDiscord(ctx, args.discordUserId, args.name, args.avatarUrl);
    if (profile._id === session.createdBy) return { status: "host" };

    const participant = await ctx.db
      .query("participants")
      .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", profile._id))
      .unique();
    if (!participant) {
      await ctx.db.insert("participants", {
        sessionId,
        userId: profile._id,
        role: "reader",
        joinedAt: Date.now(),
      });
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", profile._id))
      .unique();
    if (existing && existing.status !== "done") {
      // Pressed again, or back after leaving or skipping upcoming turns: they keep their place.
      await ctx.db.patch(existing._id, {
        inVoiceAt: now,
        awaySince: undefined,
        leftAt: undefined,
        isSkipped: false,
        skipReason: undefined,
      });
      // Coming back can leave the queue with nobody reading.
      await clearExtraReaders(ctx, sessionId);
    } else if (existing) {
      // Already had their turn: go to the end of the queue for another.
      const queue = await ctx.db
        .query("queueItems")
        .withIndex("by_sessionId_position", (q) => q.eq("sessionId", sessionId))
        .order("asc")
        .collect();
      const someoneOpen = queue.some((item) => item.status === "reading" || item.status === "waiting");
      await ctx.db.patch(existing._id, {
        position: queue[queue.length - 1].position + 1,
        status: someoneOpen ? "waiting" : "reading",
        isSkipped: false,
        skipReason: undefined,
        inVoiceAt: now,
        awaySince: undefined,
        leftAt: undefined,
      });
    } else {
      await appendToQueue(ctx, sessionId, profile._id, "discord");
      const inserted = await ctx.db
        .query("queueItems")
        .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", profile._id))
        .unique();
      if (inserted) await ctx.db.patch(inserted._id, { inVoiceAt: now });
    }

    // They are no longer someone in the channel who still has to sign in.
    const guest = await ctx.db
      .query("sessionVoiceGuests")
      .withIndex("by_sessionId_discordUserId", (q) =>
        q.eq("sessionId", sessionId).eq("discordUserId", args.discordUserId),
      )
      .first();
    if (guest) await ctx.db.delete(guest._id);

    await scheduleBoardRefresh(ctx, sessionId);
    const { place, reading } = await placeInQueue(ctx, sessionId, profile._id);
    // Someone who had left, skipped upcoming turns, or is back from away is in again, not "already" in.
    const wasIn = existing && existing.status !== "done" && !existing.leftAt && !existing.awaySince && !existing.isSkipped;
    return { status: wasIn ? "already" : "joined", place, reading };
  },
});

export function parseLeaveRequest(body: unknown): { sessionId: string; discordUserId: string } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.sessionId !== "string" || !/^[a-z0-9]{10,64}$/.test(b.sessionId)) return null;
  if (typeof b.discordUserId !== "string" || !SNOWFLAKE.test(b.discordUserId)) return null;
  return { sessionId: b.sessionId, discordUserId: b.discordUserId };
}

export const leaveFromDiscordInternal = internalMutation({
  args: { sessionId: v.string(), discordUserId: v.string() },
  returns: v.object({
    status: v.union(
      v.literal("left"),
      v.literal("not_in_queue"),
      v.literal("host"),
      v.literal("ended"),
      v.literal("not_found"),
    ),
  }),
  handler: async (ctx, args): Promise<DiscordLeaveResult> => {
    const sessionId = ctx.db.normalizeId("sessions", args.sessionId);
    if (!sessionId) return { status: "not_found" };
    const session = await ctx.db.get(sessionId);
    if (!session) return { status: "not_found" };
    if (session.status !== "active") return { status: "ended" };

    // Leaving never makes a record: no Discord account here means nothing to leave.
    const account = await ctx.db
      .query("authAccounts")
      .withIndex("providerAndAccountId", (q) =>
        q.eq("provider", "discord").eq("providerAccountId", args.discordUserId),
      )
      .unique();
    const profile = account ? await getProfileByAuthUserId(ctx, account.userId) : null;
    if (!profile) return { status: "not_in_queue" };
    if (profile._id === session.createdBy) return { status: "host" };

    const item = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", profile._id))
      .unique();
    if (!item || item.status === "done" || item.leftAt) return { status: "not_in_queue" };

    const now = Date.now();
    const wasReading = item.status === "reading";
    await ctx.db.patch(item._id, {
      status: "waiting",
      awaySince: item.awaySince ?? now,
      leftAt: now,
    });

    if (wasReading) {
      // Pass the turn on to the next person still here, as when a reader leaves the channel.
      const queue = await ctx.db
        .query("queueItems")
        .withIndex("by_sessionId_position", (q) => q.eq("sessionId", sessionId))
        .order("asc")
        .collect();
      if (!queue.some((q) => q.status === "reading")) {
        const free = (q: (typeof queue)[number]) => q.status === "waiting" && !q.isSkipped && !q.awaySince;
        const next = queue.find((q) => free(q) && q.position > item.position) ?? queue.find(free);
        if (next) {
          await ctx.db.patch(next._id, { status: "reading" });
          await ctx.scheduler.runAfter(0, internal.pushNotificationsAction.sendTurnNotification, {
            userId: next.userId,
            bookTitle: session.bookTitle,
            sessionId,
          });
        }
      }
    }
    await scheduleBoardRefresh(ctx, sessionId);
    return { status: "left" };
  },
});

export function botAuthorized(request: Request): boolean {
  const secret = process.env.AURA_BOT_SECRET?.trim();
  const given = request.headers.get("authorization") ?? "";
  return Boolean(secret) && sameSecret(given, `Bearer ${secret}`);
}

/** POST /bot/queue/leave, called only by the Aura bot. */
export const discordQueueLeave = httpAction(async (ctx, request) => {
  if (!botAuthorized(request)) return new Response("unauthorized", { status: 401 });
  const input = parseLeaveRequest(await request.json().catch(() => null));
  if (!input) return Response.json({ error: "invalid" }, { status: 400 });
  const result = await ctx.runMutation(internal.discordQueue.leaveFromDiscordInternal, input);
  // The queue as it is now, for the bot to show in the message whose button was pressed.
  const current = await ctx.runQuery(internal.discordBoard.boardInternal, { sessionId: input.sessionId });
  return Response.json({ ...result, board: current?.board ?? null }, { headers: { "cache-control": "no-store" } });
});

export function parseSkipRequest(body: unknown): { sessionId: string; discordUserId: string } | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.sessionId !== "string" || !/^[a-z0-9]{10,64}$/.test(b.sessionId)) return null;
  if (typeof b.discordUserId !== "string" || !SNOWFLAKE.test(b.discordUserId)) return null;
  return { sessionId: b.sessionId, discordUserId: b.discordUserId };
}

export const skipFromDiscordInternal = internalMutation({
  args: { sessionId: v.string(), discordUserId: v.string() },
  returns: v.object({
    status: v.union(
      v.literal("skipped"),
      v.literal("not_reading"),
      v.literal("not_in_queue"),
      v.literal("host"),
      v.literal("ended"),
      v.literal("not_found"),
    ),
  }),
  handler: async (ctx, args): Promise<DiscordSkipResult> => {
    const sessionId = ctx.db.normalizeId("sessions", args.sessionId);
    if (!sessionId) return { status: "not_found" };
    const session = await ctx.db.get(sessionId);
    if (!session) return { status: "not_found" };
    if (session.status !== "active") return { status: "ended" };

    // Skipping never makes a record: no Discord account here means nothing of theirs to skip.
    const account = await ctx.db
      .query("authAccounts")
      .withIndex("providerAndAccountId", (q) =>
        q.eq("provider", "discord").eq("providerAccountId", args.discordUserId),
      )
      .unique();
    const profile = account ? await getProfileByAuthUserId(ctx, account.userId) : null;
    if (!profile) return { status: "not_in_queue" };
    if (profile._id === session.createdBy) return { status: "host" };

    const item = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", profile._id))
      .unique();
    if (!item || item.status === "done" || item.leftAt || item.awaySince) return { status: "not_in_queue" };
    if (item.status !== "reading") return { status: "not_reading" };

    // The same skip the host's Skip reader and the site's Skip my turn use:
    // the part stays where it was and the turn moves on to the next reader.
    await skipTurnOf(ctx, session, profile._id);
    return { status: "skipped" };
  },
});

/** POST /bot/queue/skip, called only by the Aura bot. */
export const discordQueueSkip = httpAction(async (ctx, request) => {
  if (!botAuthorized(request)) return new Response("unauthorized", { status: 401 });
  const input = parseSkipRequest(await request.json().catch(() => null));
  if (!input) return Response.json({ error: "invalid" }, { status: 400 });
  const result = await ctx.runMutation(internal.discordQueue.skipFromDiscordInternal, input);
  const current = await ctx.runQuery(internal.discordBoard.boardInternal, { sessionId: input.sessionId });
  return Response.json({ ...result, board: current?.board ?? null }, { headers: { "cache-control": "no-store" } });
});

export const skipCyclesFromDiscordInternal = internalMutation({
  args: { sessionId: v.string(), discordUserId: v.string() },
  returns: v.object({
    status: v.union(
      v.literal("skipped_cycles"),
      v.literal("already_skipping"),
      v.literal("not_in_queue"),
      v.literal("host"),
      v.literal("ended"),
      v.literal("not_found"),
    ),
  }),
  handler: async (ctx, args): Promise<DiscordSkipCyclesResult> => {
    const sessionId = ctx.db.normalizeId("sessions", args.sessionId);
    if (!sessionId) return { status: "not_found" };
    const session = await ctx.db.get(sessionId);
    if (!session) return { status: "not_found" };
    if (session.status !== "active") return { status: "ended" };

    // Skipping never makes a record: no Discord account here means nothing of theirs to skip.
    const account = await ctx.db
      .query("authAccounts")
      .withIndex("providerAndAccountId", (q) =>
        q.eq("provider", "discord").eq("providerAccountId", args.discordUserId),
      )
      .unique();
    const profile = account ? await getProfileByAuthUserId(ctx, account.userId) : null;
    if (!profile) return { status: "not_in_queue" };
    if (profile._id === session.createdBy) return { status: "host" };

    const item = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", profile._id))
      .unique();
    if (!item || item.status === "done" || item.leftAt || item.awaySince) return { status: "not_in_queue" };
    if (item.isSkipped) return { status: "already_skipping" };

    // Keeps them in the queue but passes over their upcoming turns; if
    // they're reading now, this turn goes to the next reader.
    await skipForNextCycles(ctx, session, item);
    return { status: "skipped_cycles" };
  },
});

/** POST /bot/queue/skip-cycles, called only by the Aura bot. */
export const discordQueueSkipCycles = httpAction(async (ctx, request) => {
  if (!botAuthorized(request)) return new Response("unauthorized", { status: 401 });
  const input = parseSkipRequest(await request.json().catch(() => null));
  if (!input) return Response.json({ error: "invalid" }, { status: 400 });
  const result = await ctx.runMutation(internal.discordQueue.skipCyclesFromDiscordInternal, input);
  const current = await ctx.runQuery(internal.discordBoard.boardInternal, { sessionId: input.sessionId });
  return Response.json({ ...result, board: current?.board ?? null }, { headers: { "cache-control": "no-store" } });
});

/** POST /bot/queue/join, called only by the Aura bot. */
export const discordQueueJoin = httpAction(async (ctx, request) => {
  if (!botAuthorized(request)) return new Response("unauthorized", { status: 401 });
  const input = parseJoinRequest(await request.json().catch(() => null));
  if (!input) return Response.json({ error: "invalid" }, { status: 400 });
  const result = await ctx.runMutation(internal.discordQueue.joinFromDiscordInternal, input);
  const current = await ctx.runQuery(internal.discordBoard.boardInternal, { sessionId: input.sessionId });
  return Response.json({ ...result, board: current?.board ?? null }, { headers: { "cache-control": "no-store" } });
});
