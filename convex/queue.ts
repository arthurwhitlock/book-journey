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
import { stepPassageAfterTurn } from "./lib/passage";
import { scheduleBoardRefresh } from "./lib/queueBoard";
import { hasPlus } from "./lib/plus";
import { liveStreak } from "./lib/streaks";

const SKIP_REASON_MAX_LENGTH = 240;

function canBeSelectedAsReader(item: {
  status: "waiting" | "reading" | "done";
  isSkipped?: boolean;
  awaySince?: number;
}) {
  return item.status === "waiting" && !item.isSkipped && !item.awaySince;
}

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

async function getQueueItemsByPosition(
  ctx: MutationCtx | QueryCtx,
  sessionId: Id<"sessions">,
) {
  return ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", sessionId))
    .order("asc")
    .collect();
}

async function setNextReader(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
  minPositionExclusive = -1,
) {
  const queue = await getQueueItemsByPosition(ctx, sessionId);
  const nextReader =
    queue.find(
      (item) => canBeSelectedAsReader(item) && item.position > minPositionExclusive,
    ) ?? queue.find((item) => canBeSelectedAsReader(item));

  if (!nextReader) {
    return null;
  }

  await ctx.db.patch(nextReader._id, {
    status: "reading",
  });

  return nextReader._id;
}

export async function clearExtraReaders(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
) {
  // Every change to the queue ends here, so the Discord queue message follows it.
  await scheduleBoardRefresh(ctx, sessionId);
  const queue = await getQueueItemsByPosition(ctx, sessionId);
  const readingItems = queue.filter((item) => item.status === "reading");

  if (readingItems.length === 0) {
    const nextWaiting = queue.find((item) => canBeSelectedAsReader(item));

    if (nextWaiting) {
      await ctx.db.patch(nextWaiting._id, {
        status: "reading",
      });
    }

    return;
  }

  if (readingItems.length === 1) {
    return;
  }

  for (let index = 1; index < readingItems.length; index += 1) {
    await ctx.db.patch(readingItems[index]._id, {
      status: "waiting",
    });
  }
}

async function resetQueueForRepeat(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
) {
  const queue = await getQueueItemsByPosition(ctx, sessionId);

  for (const item of queue) {
    if (item.status === "done") {
      await ctx.db.patch(item._id, { status: "waiting" });
    }
  }
}

/**
 * Ends someone's turn. With repeat on, they go to the end of the queue and wait
 * for their next turn, so nobody (the host included) drops out of the list after
 * reading. Without repeat, their turn is done for the session.
 */
async function endTurnOf(
  ctx: MutationCtx,
  session: Doc<"sessions">,
  item: Doc<"queueItems">,
  extra: Partial<Pick<Doc<"queueItems">, "turnsRead" | "paragraphsRead" | "isSkipped" | "skipReason">> = {},
) {
  if (session.isRepeatEnabled === false) {
    await ctx.db.patch(item._id, { ...extra, status: "done" });
    return;
  }
  const queue = await getQueueItemsByPosition(ctx, session._id);
  const lastPosition = queue.length > 0 ? queue[queue.length - 1].position : item.position;
  await ctx.db.patch(item._id, {
    ...extra,
    status: "waiting",
    position: Math.max(lastPosition, item.position) + 1,
  });
}

async function normalizeQueuePositions(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
) {
  const queue = await getQueueItemsByPosition(ctx, sessionId);

  for (let index = 0; index < queue.length; index += 1) {
    const expectedPosition = index;

    if (queue[index].position !== expectedPosition) {
      await ctx.db.patch(queue[index]._id, {
        position: expectedPosition,
      });
    }
  }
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

    await normalizeQueuePositions(ctx, args.sessionId);

    const existing = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) =>
        q.eq("sessionId", args.sessionId).eq("userId", viewer._id),
      )
      .unique();

    if (existing) {
      // Someone marked away after leaving the voice channel says they are here again.
      if (existing.awaySince) {
        // A fresh join time gives them the same couple of minutes to come into the voice channel.
        await ctx.db.patch(existing._id, {
          awaySince: undefined,
          inVoiceAt: undefined,
          leftAt: undefined,
          joinedAt: Date.now(),
        });
        await clearExtraReaders(ctx, args.sessionId);
        return (await ctx.db.get(existing._id)) ?? existing;
      }
      return existing;
    }

    const queue = await getQueueItemsByPosition(ctx, args.sessionId);
    const hasActiveReaderOrWaiting = queue.some(
      (item) => item.status === "reading" || item.status === "waiting",
    );

    const insertedId = await ctx.db.insert("queueItems", {
      sessionId: args.sessionId,
      userId: viewer._id,
      position: queue.length > 0 ? queue[queue.length - 1].position + 1 : 0,
      status: hasActiveReaderOrWaiting ? "waiting" : "reading",
      isSkipped: false,
      skipReason: undefined,
      joinedAt: Date.now(),
      joinedVia: "website",
    });

    const inserted = await ctx.db.get(insertedId);

    if (!inserted) {
      throw new ConvexError("Failed to create queue entry.");
    }

    await clearExtraReaders(ctx, args.sessionId);

    return inserted;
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

    const existing = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) =>
        q.eq("sessionId", args.sessionId).eq("userId", viewer._id),
      )
      .unique();

    if (!existing) {
      return null;
    }

    const wasReader = existing.status === "reading";
    await ctx.db.delete(existing._id);
    await normalizeQueuePositions(ctx, args.sessionId);

    if (wasReader) {
      let nextReaderId = await setNextReader(ctx, args.sessionId);

      if (!nextReaderId && session.isRepeatEnabled !== false) {
        await resetQueueForRepeat(ctx, args.sessionId);
        nextReaderId = await setNextReader(ctx, args.sessionId);
      }

      if (nextReaderId) {
        const nextItem = await ctx.db.get(nextReaderId);
        if (nextItem) {
          await ctx.scheduler.runAfter(0, internal.pushNotificationsAction.sendTurnNotification, {
            userId: nextItem.userId,
            bookTitle: session.bookTitle,
            sessionId: args.sessionId,
          });
        }
      }
    }

    await clearExtraReaders(ctx, args.sessionId);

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

    const existing = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) =>
        q.eq("sessionId", args.sessionId).eq("userId", viewer._id),
      )
      .unique();

    if (!existing) {
      throw new ConvexError("Queue entry not found.");
    }

    if (existing.status !== "reading") {
      throw new ConvexError("Only current reader can skip turn.");
    }

    await endTurnOf(ctx, session, existing);

    let nextReaderId = await setNextReader(ctx, args.sessionId, existing.position);
    await normalizeQueuePositions(ctx, args.sessionId);
    await clearExtraReaders(ctx, args.sessionId);

    if (!nextReaderId && session.isRepeatEnabled !== false) {
      await resetQueueForRepeat(ctx, args.sessionId);
      nextReaderId = await setNextReader(ctx, args.sessionId);
      await clearExtraReaders(ctx, args.sessionId);
    }

    if (nextReaderId) {
      const nextItem = await ctx.db.get(nextReaderId);
      if (nextItem) {
        await ctx.scheduler.runAfter(0, internal.pushNotificationsAction.sendTurnNotification, {
          userId: nextItem.userId,
          bookTitle: session.bookTitle,
          sessionId: args.sessionId,
        });
      }
    }

    return existing._id;
  },
});

/**
 * Finish the current turn (if any) and hand the turn to the next reader.
 * When a turn finishes and the room follows a part of the book, the part moves on.
 */
export async function advanceTurn(ctx: MutationCtx, session: Doc<"sessions">) {
  const sessionId = session._id;
  const queue = await getQueueItemsByPosition(ctx, sessionId);
  const currentReader = queue.find((item) => item.status === "reading");

  if (currentReader) {
    // The finished turn counts for the reader: one point per paragraph (EPUB) or page (PDF).
    const read = session.passage ? Math.max(0, session.passage.end - session.passage.start + 1) : 0;
    await endTurnOf(ctx, session, currentReader, {
      turnsRead: (currentReader.turnsRead ?? 0) + 1,
      paragraphsRead: (currentReader.paragraphsRead ?? 0) + read,
    });
    await stepPassageAfterTurn(ctx, session);
  }

  let nextReaderId = await setNextReader(
    ctx,
    sessionId,
    currentReader ? currentReader.position : -1,
  );
  await normalizeQueuePositions(ctx, sessionId);
  await clearExtraReaders(ctx, sessionId);

  if (!nextReaderId && session.isRepeatEnabled !== false) {
    await resetQueueForRepeat(ctx, sessionId);
    nextReaderId = await setNextReader(ctx, sessionId);
    await clearExtraReaders(ctx, sessionId);
  }

  if (nextReaderId) {
    const nextItem = await ctx.db.get(nextReaderId);
    if (nextItem) {
      await ctx.scheduler.runAfter(0, internal.pushNotificationsAction.sendTurnNotification, {
        userId: nextItem.userId,
        bookTitle: session.bookTitle,
        sessionId,
      });
    }
  }

  return nextReaderId;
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

    const item = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) =>
        q.eq("sessionId", args.sessionId).eq("userId", viewer._id),
      )
      .unique();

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

    await normalizeQueuePositions(ctx, args.sessionId);

    const existing = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) =>
        q.eq("sessionId", args.sessionId).eq("userId", args.targetUserId),
      )
      .unique();

    if (existing) {
      return existing;
    }

    const queue = await getQueueItemsByPosition(ctx, args.sessionId);
    const hasActiveReaderOrWaiting = queue.some(
      (item) => item.status === "reading" || item.status === "waiting",
    );

    const insertedId = await ctx.db.insert("queueItems", {
      sessionId: args.sessionId,
      userId: args.targetUserId,
      position: queue.length > 0 ? queue[queue.length - 1].position + 1 : 0,
      status: hasActiveReaderOrWaiting ? "waiting" : "reading",
      isSkipped: false,
      skipReason: undefined,
      joinedAt: Date.now(),
      joinedVia: "website",
    });

    const inserted = await ctx.db.get(insertedId);

    if (!inserted) {
      throw new ConvexError("Failed to create queue entry.");
    }

    await clearExtraReaders(ctx, args.sessionId);

    return inserted;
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

    const existing = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) =>
        q.eq("sessionId", args.sessionId).eq("userId", args.targetUserId),
      )
      .unique();

    if (!existing) {
      return null;
    }

    const wasReader = existing.status === "reading";
    await ctx.db.delete(existing._id);
    await normalizeQueuePositions(ctx, args.sessionId);

    if (wasReader) {
      let nextReaderId = await setNextReader(ctx, args.sessionId);

      if (!nextReaderId && session.isRepeatEnabled !== false) {
        await resetQueueForRepeat(ctx, args.sessionId);
        nextReaderId = await setNextReader(ctx, args.sessionId);
      }

      if (nextReaderId) {
        const nextItem = await ctx.db.get(nextReaderId);
        if (nextItem) {
          await ctx.scheduler.runAfter(0, internal.pushNotificationsAction.sendTurnNotification, {
            userId: nextItem.userId,
            bookTitle: session.bookTitle,
            sessionId: args.sessionId,
          });
        }
      }
    }

    await clearExtraReaders(ctx, args.sessionId);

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
  reason?: string,
) {
  if (queueItem.status === "reading") {
    await endTurnOf(ctx, session, queueItem, { isSkipped: true, skipReason: reason });

    let nextReaderId = await setNextReader(ctx, session._id, queueItem.position);
    await normalizeQueuePositions(ctx, session._id);
    await clearExtraReaders(ctx, session._id);

    if (!nextReaderId && session.isRepeatEnabled !== false) {
      await resetQueueForRepeat(ctx, session._id);
      nextReaderId = await setNextReader(ctx, session._id);
      await clearExtraReaders(ctx, session._id);
    }

    if (nextReaderId) {
      const nextItem = await ctx.db.get(nextReaderId);
      if (nextItem) {
        await ctx.scheduler.runAfter(0, internal.pushNotificationsAction.sendTurnNotification, {
          userId: nextItem.userId,
          bookTitle: session.bookTitle,
          sessionId: session._id,
        });
      }
    }
    return;
  }

  await ctx.db.patch(queueItem._id, { isSkipped: true, skipReason: reason });
  await clearExtraReaders(ctx, session._id);
}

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

    const queueItem = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) =>
        q.eq("sessionId", args.sessionId).eq("userId", viewer._id),
      )
      .unique();

    if (!queueItem) {
      throw new ConvexError("Join queue first.");
    }

    const normalizedReason = args.reason?.trim();
    const nextReason = args.isSkipped
      ? (normalizedReason ? normalizedReason.slice(0, SKIP_REASON_MAX_LENGTH) : undefined)
      : undefined;

    if (args.isSkipped) {
      await skipForNextCycles(ctx, session, queueItem, nextReason);
      return { isSkipped: true, reason: nextReason };
    }

    await ctx.db.patch(queueItem._id, {
      isSkipped: false,
      skipReason: undefined,
    });

    await clearExtraReaders(ctx, args.sessionId);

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
    const item = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", profile._id))
      .unique();
    if (!item || item.leftAt || item.status === "done") return null;
    const now = Date.now();
    // Away only because the page went quiet (never seen in voice): back in turn now.
    if (item.awaySince && !item.inVoiceAt) {
      await ctx.db.patch(item._id, { awaySince: undefined, pageSeenAt: now });
      await clearExtraReaders(ctx, sessionId);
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

    const queue = await getQueueItemsByPosition(ctx, args.sessionId);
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

    return queue.map((item) => {
      const user = usersById.get(item.userId);

      return {
        queueItemId: item._id,
        userId: item.userId,
        name: getProfileDisplayName(user) ?? "Unknown reader",
        image: getProfileDisplayImage(user),
        position: item.position,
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

    const queue = await getQueueItemsByPosition(ctx, args.sessionId);

    // People who left the voice channel are hidden from the list; they keep their
    // record and go after everyone the host ordered.
    const listed = new Set(args.orderedUserIds.map((id) => id.toString()));
    const orderedUserIds = [
      ...args.orderedUserIds,
      ...queue.filter((item) => item.awaySince && !listed.has(item.userId.toString())).map((item) => item.userId),
    ];

    if (orderedUserIds.length !== queue.length) {
      throw new ConvexError("Reorder list must contain all queue members.");
    }

    const queueByUser = new Map(
      queue.map((item) => [item.userId.toString(), item]),
    );

    for (let i = 0; i < orderedUserIds.length; i++) {
      const item = queueByUser.get(orderedUserIds[i].toString());

      if (!item) {
        throw new ConvexError("User not found in queue.");
      }

      if (item.position !== i) {
        await ctx.db.patch(item._id, { position: i });
      }
    }

    await scheduleBoardRefresh(ctx, args.sessionId);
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
  const sessionId = session._id;
  const item = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", targetUserId))
    .unique();
  if (!item || item.status === "done") return null;

  const wasReading = item.status === "reading";
  await endTurnOf(ctx, session, item);
  if (wasReading) {
    let nextReaderId = await setNextReader(ctx, sessionId, item.position);
    await normalizeQueuePositions(ctx, sessionId);
    await clearExtraReaders(ctx, sessionId);
    if (!nextReaderId && session.isRepeatEnabled !== false) {
      await resetQueueForRepeat(ctx, sessionId);
      nextReaderId = await setNextReader(ctx, sessionId);
      await clearExtraReaders(ctx, sessionId);
    }
    await notifyTurn(ctx, session, nextReaderId);
  } else {
    await clearExtraReaders(ctx, sessionId);
  }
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
  await normalizeQueuePositions(ctx, sessionId);
  const queue = await getQueueItemsByPosition(ctx, sessionId);
  const item = queue.find((entry) => entry.userId === targetUserId);
  if (!item || item.status === "done") return null;
  const next = queue.find((entry) => entry.position > item.position && canBeSelectedAsReader(entry));
  if (!next) return "nobody_after" as const;

  await ctx.db.patch(item._id, { position: next.position });
  await ctx.db.patch(next._id, { position: item.position });
  if (item.status === "reading") {
    await ctx.db.patch(item._id, { status: "waiting" });
    await ctx.db.patch(next._id, { status: "reading" });
    await notifyTurn(ctx, session, next._id);
  }
  await clearExtraReaders(ctx, sessionId);
  return item._id;
}
