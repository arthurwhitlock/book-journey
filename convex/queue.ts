import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import {
  getAuthUserIdFromIdentity,
  getProfileDisplayImage,
  getProfileDisplayName,
  getProfileByAuthUserId,
  requireIdentity,
  upsertViewerProfile,
} from "./lib/authProfile";
import { hasActivePasscodeGrant } from "./lib/passcodeAccess";
import { hasPlus } from "./lib/plus";
import { stepPassageAfterTurn } from "./lib/roomBook";
import { markSessionActive } from "./lib/sessionActivity";
import { liveStreak } from "./lib/streaks";
import { canReadNext } from "./lib/turnOrder";
import { endTurnOf, enterQueue, passTurnOn, queueItemOf, queueOf, settleQueue } from "./lib/turns";


async function getSessionByIdOrThrow(
  ctx: MutationCtx | QueryCtx,
  sessionId: Id<"sessions">,
) {
  const session = await ctx.db.get(sessionId);

  if (!session) {
    throw new ConvexError("Session not found.");
  }

  return session;
}

function assertSessionActive(session: { status: "active" | "ended" }) {
  if (session.status === "ended") {
    throw new ConvexError("Session has ended.");
  }
}

async function getParticipantBySessionAndUser(
  ctx: MutationCtx | QueryCtx,
  sessionId: Id<"sessions">,
  userId: Id<"profiles">,
) {
  return ctx.db
    .query("participants")
    .withIndex("by_sessionId_userId", (q) =>
      q.eq("sessionId", sessionId).eq("userId", userId),
    )
    .unique();
}

async function getParticipantBySessionAndUserOrThrow(
  ctx: MutationCtx | QueryCtx,
  sessionId: Id<"sessions">,
  userId: Id<"profiles">,
) {
  const participant = await getParticipantBySessionAndUser(ctx, sessionId, userId);

  if (!participant) {
    throw new ConvexError("Join session first.");
  }

  return participant;
}

async function assertPasscodeGrantForQueueMutation(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
  sessionCreatedBy: Id<"profiles">,
  viewerId: Id<"profiles">,
) {
  if (viewerId === sessionCreatedBy) {
    return;
  }

  // Moderators bypass passcode like hosts
  const participant = await getParticipantBySessionAndUser(ctx, sessionId, viewerId);
  if (participant?.role === "moderator") {
    return;
  }

  const hasGrant = await hasActivePasscodeGrant(ctx, sessionId, viewerId);

  if (!hasGrant) {
    throw new ConvexError("Passcode verification required.");
  }
}

async function getViewerProfileForQuery(ctx: QueryCtx) {
  const identity = await requireIdentity(ctx);
  const authUserId = getAuthUserIdFromIdentity(identity);
  return getProfileByAuthUserId(ctx, authUserId);
}

export const joinQueueServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    assertSessionActive(session);

    const viewer = await upsertViewerProfile(ctx);
    await getParticipantBySessionAndUserOrThrow(ctx, args.sessionId, viewer._id);

    if (session.hostPasscode) {
      await assertPasscodeGrantForQueueMutation(
        ctx,
        args.sessionId,
        session.createdBy,
        viewer._id,
      );
    }

    return (await enterQueue(ctx, args.sessionId, viewer._id, { via: "website" })).item;
  },
});

export const leaveQueueServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    assertSessionActive(session);

    const viewer = await upsertViewerProfile(ctx);

    if (session.hostPasscode) {
      await assertPasscodeGrantForQueueMutation(
        ctx,
        args.sessionId,
        session.createdBy,
        viewer._id,
      );
    }

    const existing = await queueItemOf(ctx, args.sessionId, viewer._id);

    if (!existing) {
      return null;
    }

    await ctx.db.delete(existing._id);
    await passTurnOn(ctx, session);

    return existing._id;
  },
});

export const skipMyTurnServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    assertSessionActive(session);

    const viewer = await upsertViewerProfile(ctx);

    if (session.hostPasscode) {
      await assertPasscodeGrantForQueueMutation(
        ctx,
        args.sessionId,
        session.createdBy,
        viewer._id,
      );
    }

    const existing = await queueItemOf(ctx, args.sessionId, viewer._id);

    if (!existing) {
      throw new ConvexError("Queue entry not found.");
    }

    if (existing.status !== "reading") {
      throw new ConvexError("Only current reader can skip turn.");
    }

    await endTurnOf(ctx, session, existing);
    await passTurnOn(ctx, session);

    return existing._id;
  },
});

/**
 * Finish the current turn (if any) and hand the turn to the next reader.
 * When a turn finishes and the room follows a part of the book, the part moves on.
 */
export async function advanceTurn(ctx: MutationCtx, session: Doc<"sessions">) {
  const currentReader = (await queueOf(ctx, session._id)).find((item) => item.status === "reading");

  if (currentReader) {
    // The finished turn counts for the reader: one point per paragraph (EPUB) or page (PDF).
    const read = session.passage ? Math.max(0, session.passage.end - session.passage.start + 1) : 0;
    await endTurnOf(ctx, session, currentReader, {
      turnsRead: (currentReader.turnsRead ?? 0) + 1,
      paragraphsRead: (currentReader.paragraphsRead ?? 0) + read,
    });
    await stepPassageAfterTurn(ctx, session);
  }

  return (await passTurnOn(ctx, session))?._id ?? null;
}

export const advanceQueueServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    assertSessionActive(session);

    const viewer = await upsertViewerProfile(ctx);

    const participant = await getParticipantBySessionAndUserOrThrow(
      ctx,
      args.sessionId,
      viewer._id,
    );

    if (participant.role !== "host" && participant.role !== "moderator") {
      throw new ConvexError("Only host or moderator can advance queue.");
    }

    return advanceTurn(ctx, session);
  },
});

/** The reader whose turn it is says they finished their part. */
export const finishMyTurnServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    assertSessionActive(session);

    const viewer = await upsertViewerProfile(ctx);
    await getParticipantBySessionAndUserOrThrow(ctx, args.sessionId, viewer._id);

    const item = await queueItemOf(ctx, args.sessionId, viewer._id);

    if (item?.status !== "reading") {
      throw new ConvexError("It isn't your turn right now.");
    }

    return advanceTurn(ctx, session);
  },
});

export const addUserToQueueServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    targetUserId: v.id("profiles"),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    assertSessionActive(session);

    const actor = await upsertViewerProfile(ctx);
    const actorParticipant = await getParticipantBySessionAndUserOrThrow(
      ctx,
      args.sessionId,
      actor._id,
    );

    if (actorParticipant.role !== "host" && actorParticipant.role !== "moderator") {
      throw new ConvexError("Only host or moderator can add participants to queue.");
    }

    const targetParticipant = await getParticipantBySessionAndUser(
      ctx,
      args.sessionId,
      args.targetUserId,
    );

    if (!targetParticipant) {
      throw new ConvexError("Target user is not a participant.");
    }

    return (await enterQueue(ctx, args.sessionId, args.targetUserId, { via: "website" })).item;
  },
});

export const removeFromQueueServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    targetUserId: v.id("profiles"),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    assertSessionActive(session);

    const actor = await upsertViewerProfile(ctx);
    const actorParticipant = await getParticipantBySessionAndUserOrThrow(
      ctx,
      args.sessionId,
      actor._id,
    );

    if (actorParticipant.role !== "host" && actorParticipant.role !== "moderator") {
      throw new ConvexError("Only host or moderator can remove participants from queue.");
    }

    const existing = await queueItemOf(ctx, args.sessionId, args.targetUserId);

    if (!existing) {
      return null;
    }

    await ctx.db.delete(existing._id);
    await passTurnOn(ctx, session);

    return existing._id;
  },
});

/**
 * Marks a reader as skipping their upcoming turns. While the mark is on they
 * stay in the queue but are passed over; pressing Join the queue clears it.
 * When it is their turn now, the turn passes on to the next reader.
 */
export async function skipForNextCycles(
  ctx: MutationCtx,
  session: Doc<"sessions">,
  queueItem: Doc<"queueItems">,
) {
  if (queueItem.status === "reading") {
    await endTurnOf(ctx, session, queueItem, { isSkipped: true, skipReason: undefined });
    await passTurnOn(ctx, session);
    return;
  }

  await ctx.db.patch(queueItem._id, { isSkipped: true, skipReason: undefined });
  await settleQueue(ctx, session._id);
}

/**
 * Puts someone whose turns pass by back in turn, at the place they kept. The site no longer
 * lets people set that mark; pages opened before that still ask for it, so they are told.
 */
export const setMySkipTagServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    isSkipped: v.boolean(),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    assertSessionActive(session);

    const viewer = await upsertViewerProfile(ctx);
    await getParticipantBySessionAndUserOrThrow(ctx, args.sessionId, viewer._id);

    if (session.hostPasscode) {
      await assertPasscodeGrantForQueueMutation(
        ctx,
        args.sessionId,
        session.createdBy,
        viewer._id,
      );
    }

    const queueItem = await queueItemOf(ctx, args.sessionId, viewer._id);

    if (!queueItem) {
      throw new ConvexError("Join queue first.");
    }

    if (args.isSkipped) {
      throw new ConvexError("Skip me for now is gone. Leave the queue instead, and join again when you want to read.");
    }

    await ctx.db.patch(queueItem._id, {
      isSkipped: false,
      skipReason: undefined,
    });

    await settleQueue(ctx, args.sessionId);

    return {
      isSkipped: false,
      reason: undefined,
    };
  },
});

const PAGE_SEEN_WRITE_MS = 20_000;

/**
 * The session page says it is open, about every 30 seconds. In a Discord voice
 * session, readers who aren't in the voice channel count as here while this
 * keeps coming (see voiceRoom.markPresence). A reader who was passed over
 * because their page went quiet is back in turn as soon as it comes again.
 * From anyone who takes part, it also keeps the session from ending by itself.
 */
export const seenOnSessionPageServer = mutation({
  args: { sessionId: v.id("sessions") },
  returns: v.null(),
  handler: async (ctx, { sessionId }) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const session = await ctx.db.get(sessionId);
    if (!session || session.status !== "active") return null;
    const profile = await getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
    if (!profile) return null;
    await markSessionActive(ctx, sessionId, [profile._id]);
    const item = await queueItemOf(ctx, sessionId, profile._id);
    if (!item || item.leftAt || item.status === "done") return null;
    const now = Date.now();
    // Away only because the page went quiet (never seen in voice): back in turn now.
    if (item.awaySince && !item.inVoiceAt) {
      await ctx.db.patch(item._id, { awaySince: undefined, pageSeenAt: now });
      await settleQueue(ctx, sessionId);
      return null;
    }
    if (!item.pageSeenAt || now - item.pageSeenAt > PAGE_SEEN_WRITE_MS) {
      await ctx.db.patch(item._id, { pageSeenAt: now });
    }
    return null;
  },
});

export const getQueueServer = query({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    await getViewerProfileForQuery(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);

    // In turn order, as the Discord message has it.
    const queue = await queueOf(ctx, args.sessionId);
    const streaks = new Map(
      await Promise.all(
        queue.map(async (item) => [item.userId, await liveStreak(ctx, session, item.userId, (item.turnsRead ?? 0) > 0)] as const),
      ),
    );
    const users = await Promise.all(
      queue.map(async (item) => {
        const user = await ctx.db.get(item.userId);
        return [item.userId, user] as const;
      }),
    );
    const plusMembers = new Set(
      (await Promise.all(queue.map(async (item) => ((await hasPlus(ctx, item.userId)) ? item.userId : null)))).filter(
        (id) => id !== null,
      ),
    );
    const usersById = new Map(users.filter(([, user]) => Boolean(user)));

    return queue.map((item, position) => {
      const user = usersById.get(item.userId);

      return {
        queueItemId: item._id,
        userId: item.userId,
        name: getProfileDisplayName(user) ?? "Unknown reader",
        image: getProfileDisplayImage(user),
        position,
        status: item.status,
        isSkipped: Boolean(item.isSkipped),
        skipReason: item.skipReason,
        joinedAt: item.joinedAt,
        isAway: Boolean(item.awaySince),
        joinedVia: item.joinedVia ?? (user?.discordGuest ? "discord" : null),
        streak: streaks.get(item.userId)?.count ?? 0,
        streakShields: streaks.get(item.userId)?.shields ?? 0,
        plus: plusMembers.has(item.userId),
      };
    });
  },
});

export const reorderQueueServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    orderedUserIds: v.array(v.id("profiles")),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    assertSessionActive(session);

    const viewer = await upsertViewerProfile(ctx);
    const participant = await getParticipantBySessionAndUserOrThrow(
      ctx,
      args.sessionId,
      viewer._id,
    );

    if (participant.role !== "host" && participant.role !== "moderator") {
      throw new ConvexError("Only host or moderator can reorder queue.");
    }

    const queue = await queueOf(ctx, args.sessionId);
    const place = new Map(args.orderedUserIds.map((userId, index) => [userId, index]));
    // Whoever the host's list doesn't have goes after it, in the order they were: people who
    // are away, and anyone who joined while the host was moving a row.
    for (const [index, item] of queue.entries()) {
      await ctx.db.patch(item._id, { position: place.get(item.userId) ?? place.size + index });
    }
    await settleQueue(ctx, args.sessionId);
    return true;
  },
});

async function assertCanManageQueue(ctx: MutationCtx, sessionId: Id<"sessions">) {
  const session = await getSessionByIdOrThrow(ctx, sessionId);
  assertSessionActive(session);
  const actor = await upsertViewerProfile(ctx);
  const participant = await getParticipantBySessionAndUserOrThrow(ctx, sessionId, actor._id);
  if (participant.role !== "host" && participant.role !== "moderator") {
    throw new ConvexError("Only host or moderator can do this.");
  }
  return session;
}

async function notifyTurn(ctx: MutationCtx, session: Doc<"sessions">, itemId: Id<"queueItems"> | null) {
  if (!itemId) return;
  const item = await ctx.db.get(itemId);
  if (!item) return;
  await ctx.scheduler.runAfter(0, internal.pushNotificationsAction.sendTurnNotification, {
    userId: item.userId,
    bookTitle: session.bookTitle,
    sessionId: session._id,
  });
}

/**
 * The host skips someone's turn this round. When they are reading, the turn
 * passes to the next reader and the part stays where it is; when they wait,
 * they are passed over this round and come back when the queue repeats.
 */
export const hostSkipTurnServer = mutation({
  args: { sessionId: v.id("sessions"), targetUserId: v.id("profiles") },
  handler: async (ctx, args) => {
    const session = await assertCanManageQueue(ctx, args.sessionId);
    return skipTurnOf(ctx, session, args.targetUserId);
  },
});

/** The body of the host's Skip, also used by the host controls in Discord. */
export async function skipTurnOf(ctx: MutationCtx, session: Doc<"sessions">, targetUserId: Id<"profiles">) {
  const item = await queueItemOf(ctx, session._id, targetUserId);
  if (!item || item.status === "done") return null;

  await endTurnOf(ctx, session, item);
  if (item.status === "reading") await passTurnOn(ctx, session);
  else await settleQueue(ctx, session._id);
  return item._id;
}

/**
 * The host moves someone one place back: they swap with the next person who
 * can read. When they were reading, that person reads now and they read next.
 */
export const hostPostponeServer = mutation({
  args: { sessionId: v.id("sessions"), targetUserId: v.id("profiles") },
  handler: async (ctx, args) => {
    const session = await assertCanManageQueue(ctx, args.sessionId);
    const result = await postponeOf(ctx, session, args.targetUserId);
    if (result === "nobody_after") {
      throw new ConvexError("Nobody is waiting after them, so there is no place to move them back to.");
    }
    return result;
  },
});

/**
 * The body of the host's Move back, also used by the host controls in Discord.
 * "nobody_after" when nobody can read after them.
 */
export async function postponeOf(ctx: MutationCtx, session: Doc<"sessions">, targetUserId: Id<"profiles">) {
  const sessionId = session._id;
  await settleQueue(ctx, sessionId);
  const queue = await queueOf(ctx, sessionId);
  const item = queue.find((entry) => entry.userId === targetUserId);
  if (!item || item.status === "done") return null;
  const next = queue.find((entry) => entry.position > item.position && canReadNext(entry));
  if (!next) return "nobody_after" as const;

  await ctx.db.patch(item._id, { position: next.position });
  await ctx.db.patch(next._id, { position: item.position });
  if (item.status === "reading") {
    await ctx.db.patch(item._id, { status: "waiting" });
    await ctx.db.patch(next._id, { status: "reading" });
    await notifyTurn(ctx, session, next._id);
  }
  await settleQueue(ctx, sessionId);
  return item._id;
}
