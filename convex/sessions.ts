import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import {
  getAuthUserIdFromIdentity,
  getProfileDisplayImage,
  getProfileDisplayName,
  getProfileByAuthUserId,
  requireIdentity,
  upsertViewerProfile,
} from "./lib/authProfile";
import { grantPasscodeAccess, hasActivePasscodeGrant } from "./lib/passcodeAccess";
import { assertHost, assertHostOrModerator } from "./lib/permissions";
import { SESSION_IDLE_MS } from "./lib/idleTime";
import { deleteSessionActivity, leftOpenSince, markSessionActive } from "./lib/sessionActivity";
import { deleteSharedBookFile } from "./lib/sharedBook";
import { RECEIPT_AFTER_MS, scheduleBoardRefresh } from "./lib/queueBoard";
import { deleteVoiceGuests, isVoiceGuest } from "./lib/voiceGuests";
import { countSessionForStreaks } from "./lib/streaks";
import { internal } from "./_generated/api";
import { ownEventFor } from "./discordEvents";
import { hasPlus } from "./lib/plus";
import { SESSION_LOOKS, sessionLookOf } from "./lib/sessionLook";
import { enterQueue, passTurnOn, queueItemOf, queueOf } from "./lib/turns";
import {
  buildSessionInviteCodeFromSessionId,
  normalizeSessionInviteCode,
} from "./lib/sessionInvite";

type SessionAccessType = "public" | "passcode" | "private";
type JoinRequestStatus = "pending" | "approved" | "rejected";

function normalizeOptional(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function resolveSessionAccessType(session: {
  accessType?: SessionAccessType;
  isPrivate?: boolean;
  hostPasscode?: string;
}): SessionAccessType {
  if (session.accessType) {
    return session.accessType;
  }

  if (session.isPrivate) {
    return "private";
  }

  if (session.hostPasscode) {
    return "passcode";
  }

  return "public";
}

function normalizePasscode(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function hashPasscode(passcode: string) {
  let hash = 5381;

  for (let index = 0; index < passcode.length; index += 1) {
    hash = ((hash << 5) + hash) ^ passcode.charCodeAt(index);
  }

  const unsigned = hash >>> 0;
  return `v1_${unsigned.toString(16)}`;
}

function verifyPasscodeHash(passcode: string, hash: string) {
  return hashPasscode(passcode) === hash;
}

async function getSessionById(
  ctx: MutationCtx | QueryCtx,
  sessionId: Id<"sessions">,
) {
  return ctx.db.get(sessionId);
}

async function getSessionByInviteCode(
  ctx: QueryCtx,
  inviteCode: string,
) {
  const normalizedInviteCode = normalizeSessionInviteCode(inviteCode);

  if (!normalizedInviteCode) {
    return null;
  }

  const sessions = await ctx.db.query("sessions").collect();

  return (
    sessions.find(
      (session) =>
        buildSessionInviteCodeFromSessionId(session._id) === normalizedInviteCode,
    ) ?? null
  );
}

async function getSessionByIdOrThrow(
  ctx: MutationCtx | QueryCtx,
  sessionId: Id<"sessions">,
) {
  const session = await getSessionById(ctx, sessionId);

  if (!session) {
    throw new Error("Session not found.");
  }

  return session;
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

async function getJoinRequestBySessionAndRequester(
  ctx: MutationCtx | QueryCtx,
  sessionId: Id<"sessions">,
  requesterUserId: Id<"profiles">,
) {
  return ctx.db
    .query("sessionJoinRequests")
    .withIndex("by_sessionId_requesterUserId", (q) =>
      q.eq("sessionId", sessionId).eq("requesterUserId", requesterUserId),
    )
    .unique();
}

async function clearJoinRequestsForSession(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
) {
  const requests = await ctx.db
    .query("sessionJoinRequests")
    .withIndex("by_sessionId_status_requestedAt", (q) =>
      q.eq("sessionId", sessionId),
    )
    .collect();

  await Promise.all(requests.map((request) => ctx.db.delete(request._id)));
}

async function clearPasscodeGrantsForSession(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
) {
  const grants = await ctx.db
    .query("sessionPasscodeGrants")
    .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId))
    .collect();

  await Promise.all(grants.map((grant) => ctx.db.delete(grant._id)));
}

/** Takes someone who leaves the session out of its queue too; if it was their turn, it passes on. */
async function removeUserFromQueueForSession(
  ctx: MutationCtx,
  session: Doc<"sessions">,
  userId: Id<"profiles">,
) {
  const queueItem = await queueItemOf(ctx, session._id, userId);
  if (!queueItem) return;
  await ctx.db.delete(queueItem._id);
  if (session.status === "active") await passTurnOn(ctx, session);
}

function sanitizeSession(session: {
  _id: Id<"sessions">;
  _creationTime: number;
  bookTitle: string;
  authorName?: string;
  bookCoverUrl?: string;
  title?: string;
  synopsis?: string;
  createdBy: Id<"profiles">;
  createdAt: number;
  status: "active" | "ended";
  endedAt?: number;
  endedByItself?: true;
  hostPasscode?: string;
  accessType?: SessionAccessType;
  isRepeatEnabled?: boolean;
  isPrivate?: boolean;
}) {
  const safeSession = { ...session };
  safeSession.accessType = resolveSessionAccessType(session);
  delete safeSession.hostPasscode;
  return safeSession;
}

async function getViewerProfileForQuery(ctx: QueryCtx) {
  const identity = await requireIdentity(ctx);
  const authUserId = getAuthUserIdFromIdentity(identity);
  return getProfileByAuthUserId(ctx, authUserId);
}

async function assertJoinAccessForViewer(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
  viewerId: Id<"profiles">,
  session: {
    createdBy: Id<"profiles">;
    hostPasscode?: string;
    accessType?: SessionAccessType;
    isPrivate?: boolean;
  },
) {
  if (viewerId === session.createdBy) {
    return;
  }

  const participant = await getParticipantBySessionAndUser(ctx, sessionId, viewerId);
  if (participant?.role === "moderator") {
    return;
  }

  // People in the host's voice channel may join without a passcode or an approval.
  const viewer = await ctx.db.get(viewerId);
  if (viewer && (await isVoiceGuest(ctx, sessionId, viewer.authUserId))) {
    return;
  }

  const accessType = resolveSessionAccessType(session);

  if (accessType === "public") {
    return;
  }

  if (accessType === "passcode") {
    const hasPasscodeAccess = await hasActivePasscodeGrant(ctx, sessionId, viewerId);
    if (!hasPasscodeAccess) {
      throw new Error("Passcode verification required before joining.");
    }
    return;
  }

  const request = await getJoinRequestBySessionAndRequester(ctx, sessionId, viewerId);
  if (request?.status !== "approved") {
    throw new Error("Host approval is required before joining this private session.");
  }
}

export const createSessionServer = mutation({
  args: {
    bookTitle: v.string(),
    authorName: v.optional(v.string()),
    bookCoverUrl: v.optional(v.string()),
    title: v.optional(v.string()),
    synopsis: v.optional(v.string()),
    accessType: v.optional(
      v.union(v.literal("public"), v.literal("passcode"), v.literal("private")),
    ),
    sessionPasscode: v.optional(v.string()),
    hostPasscode: v.optional(v.string()),
    isPrivate: v.optional(v.boolean()),
    roomId: v.optional(v.id("rooms")),
    /** The viewer's own Discord event this session is for. */
    discordEventId: v.optional(v.id("discordEvents")),
  },
  handler: async (ctx, args) => {
    const bookTitle = args.bookTitle.trim();

    if (!bookTitle) {
      throw new Error("Book title is required.");
    }

    const viewer = await upsertViewerProfile(ctx);
    // Only the event's creator can open a session for it.
    const discordEvent = args.discordEventId ? await ownEventFor(ctx, args.discordEventId) : null;
    if (args.discordEventId && !discordEvent) {
      throw new Error("That Discord event isn't yours.");
    }

    if (args.roomId) {
      const room = await ctx.db.get(args.roomId);
      if (!room || room.ownerId !== viewer._id) {
        throw new Error("Room not found.");
      }
      const roomId = room._id;
      // One live session per room, so everyone in the room reads the same thing.
      const live = await ctx.db
        .query("sessions")
        .withIndex("by_roomId_status", (q) => q.eq("roomId", roomId).eq("status", "active"))
        .first();
      if (live) {
        throw new Error(`"${room.name}" already has a live session. End it first, or pick another room.`);
      }
    }

    const normalizedPasscode = normalizePasscode(
      args.sessionPasscode ?? args.hostPasscode,
    );
    const requestedAccessType: SessionAccessType =
      args.accessType ??
      (args.isPrivate ? "private" : normalizedPasscode ? "passcode" : "public");

    if (requestedAccessType === "passcode" && !normalizedPasscode) {
      throw new Error("Passcode is required for passcode sessions.");
    }

    const sessionId = await ctx.db.insert("sessions", {
      bookTitle,
      authorName: normalizeOptional(args.authorName),
      bookCoverUrl: normalizeOptional(args.bookCoverUrl),
      title: normalizeOptional(args.title),
      synopsis: normalizeOptional(args.synopsis),
      hostPasscode:
        requestedAccessType === "passcode" && normalizedPasscode
          ? hashPasscode(normalizedPasscode)
          : undefined,
      accessType: requestedAccessType,
      isPrivate: requestedAccessType === "private" ? true : undefined,
      isRepeatEnabled: true,
      createdBy: viewer._id,
      createdAt: Date.now(),
      status: "active",
      roomId: args.roomId,
      ...(discordEvent
        ? { discordEvent: { guildId: discordEvent.guildId, eventId: discordEvent.eventId, name: discordEvent.name } }
        : {}),
    });
    if (discordEvent) await ctx.db.patch(discordEvent._id, { sessionId });

    await ctx.db.insert("participants", {
      sessionId,
      userId: viewer._id,
      role: "host",
      joinedAt: Date.now(),
    });
    await markSessionActive(ctx, sessionId);

    // Hosts who signed in with Discord: the Aura bot posts the live queue in their
    // voice channel, where people can join it (convex/voiceRoom.ts). Does nothing otherwise.
    await ctx.scheduler.runAfter(0, internal.voiceRoom.fillFromVoiceRoom, { sessionId });

    return sessionId;
  },
});

export const listMySessionsServer = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewerProfileForQuery(ctx);

    if (!viewer) {
      return [];
    }

    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_createdBy_createdAt", (q) => q.eq("createdBy", viewer._id))
      .order("desc")
      .collect();

    return Promise.all(
      sessions.map(async (session) => {
        const [host, participants, queue] = await Promise.all([
          ctx.db.get(session.createdBy),
          ctx.db
            .query("participants")
            .withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
            .collect(),
          queueOf(ctx, session._id),
        ]);
        const currentReader = queue.find((item) => item.status === "reading");
        const currentReaderProfile = currentReader
          ? await ctx.db.get(currentReader.userId)
          : null;

        return {
          ...sanitizeSession(session),
          hostName: getProfileDisplayName(host),
          hostImage: getProfileDisplayImage(host),
          participantCount: participants.length,
          activeQueueCount: queue.filter((item) => item.status !== "done").length,
          currentReaderName: getProfileDisplayName(currentReaderProfile),
        };
      }),
    );
  },
});

/**
 * Ends a running session: the body of the host's End session, also used by the
 * host controls in Discord. The caller checks that they are the host. A session that
 * was left open ended when the last person was in it: `lastActiveAt`.
 */
export async function endSessionNow(ctx: MutationCtx, session: Doc<"sessions">, lastActiveAt?: number) {
  const args = { sessionId: session._id };
  // The shared book file is only for the live session.
  await deleteSharedBookFile(ctx, session);
  await ctx.db.patch(args.sessionId, {
    status: "ended",
    endedAt: lastActiveAt ?? Date.now(),
    ...(lastActiveAt === undefined ? {} : { endedByItself: true as const }),
    sharedBook: session.sharedBook
      ? { ...session.sharedBook, storageId: undefined }
      : undefined,
  });
  // Voice guests and who was here last only matter while the session runs.
  await deleteVoiceGuests(ctx, args.sessionId);
  await deleteSessionActivity(ctx, args.sessionId);
  // The Discord queue message thanks everyone who read and loses its buttons; a little
  // later the receipt goes to the server's log channel.
  await scheduleBoardRefresh(ctx, args.sessionId);
  await ctx.scheduler.runAfter(RECEIPT_AFTER_MS, internal.discordBoard.postReceipt, {
    sessionId: args.sessionId,
  });

  const queue = await queueOf(ctx, args.sessionId);

  // Whoever is reading when the host ends the session gets that turn counted too.
  const read = session.passage ? Math.max(0, session.passage.end - session.passage.start + 1) : 0;
  await Promise.all(
    queue.map((item) =>
      ctx.db.patch(item._id, {
        status: "done",
        ...(item.status === "reading"
          ? { turnsRead: (item.turnsRead ?? 0) + 1, paragraphsRead: (item.paragraphsRead ?? 0) + read }
          : {}),
      }),
    ),
  );

  // Everyone who read a turn keeps their streak going in this reading group.
  const readers = queue
    .filter((item) => item.status === "reading" || (item.turnsRead ?? 0) > 0)
    .map((item) => item.userId);
  await countSessionForStreaks(ctx, session, readers);
}

export const endSessionServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    const participant = await getParticipantBySessionAndUser(
      ctx,
      args.sessionId,
      viewer._id,
    );

    if (!participant || participant.role !== "host") {
      throw new Error("Only host can end session.");
    }

    if (session.status === "ended") {
      return args.sessionId;
    }

    await endSessionNow(ctx, session);
    return args.sessionId;
  },
});

export const leaveSessionServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    const participant = await getParticipantBySessionAndUser(
      ctx,
      args.sessionId,
      viewer._id,
    );

    if (!participant) {
      return null;
    }

    if (participant.role === "host" && session.status === "active") {
      throw new Error("Host cannot leave an active session.");
    }

    await ctx.db.delete(participant._id);
    await removeUserFromQueueForSession(ctx, session, viewer._id);

    return participant._id;
  },
});

export const getSessionByIdServer = query({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const viewerIdentity = await requireIdentity(ctx);
    const viewerAuthUserId = getAuthUserIdFromIdentity(viewerIdentity);
    const session = await getSessionById(ctx, args.sessionId);

    if (!session) {
      return null;
    }

    const host = await ctx.db.get(session.createdBy);
    const viewer = await getProfileByAuthUserId(ctx, viewerAuthUserId);
    const viewerParticipant = viewer
      ? await getParticipantBySessionAndUser(ctx, args.sessionId, viewer._id)
      : null;
    const viewerJoinRequest = viewer
      ? await getJoinRequestBySessionAndRequester(ctx, args.sessionId, viewer._id)
      : null;
    const viewerRole = (viewerParticipant?.role as "host" | "moderator" | "reader") ?? null;
    const isHost = viewerRole === "host";
    const isModerator = viewerRole === "moderator";
    const sessionAccessType = resolveSessionAccessType(session);
    const isPasscodeProtected =
      sessionAccessType === "passcode" && Boolean(session.hostPasscode);
    const hasPasscodeAccess =
      !isPasscodeProtected ||
      isHost ||
      isModerator ||
      Boolean(
        viewer &&
          (await hasActivePasscodeGrant(ctx, args.sessionId, viewer._id)),
      );

    const look = await sessionLookOf(ctx, session);
    return {
      session: sanitizeSession(session),
      // The host's Plus look for this session, while they have Plus.
      sessionLook: look?.themeId ?? null,
      hostName: getProfileDisplayName(host),
      hostImage: getProfileDisplayImage(host),
      viewerUserId: viewer?._id,
      viewerIsGuest: Boolean(viewer?.isGuest),
      isHost,
      isModerator,
      viewerRole,
      accessType: sessionAccessType,
      isPasscodeProtected,
      hasPasscodeAccess,
      // Someone in the host's Discord voice channel may join a private session.
      viewerJoinRequestStatus:
        (viewerJoinRequest?.status as JoinRequestStatus | undefined) ??
        (sessionAccessType === "private" &&
        !viewerParticipant &&
        (await isVoiceGuest(ctx, args.sessionId, viewerAuthUserId))
          ? "approved"
          : null),
    };
  },
});

/**
 * The host picks the room everyone in this session sees, and the color of its
 * Discord message (null puts it back). It needs Book Journey Plus.
 */
export const setSessionLookServer = mutation({
  args: { sessionId: v.id("sessions"), themeId: v.union(v.null(), v.string()) },
  returns: v.null(),
  handler: async (ctx, { sessionId, themeId }) => {
    const viewer = await upsertViewerProfile(ctx);
    await assertHost(ctx, sessionId, viewer._id);
    const session = await getSessionByIdOrThrow(ctx, sessionId);
    if (session.status !== "active") throw new Error("This session has ended.");
    if (themeId !== null) {
      if (!SESSION_LOOKS[themeId]) throw new Error("Pick one of the rooms.");
      if (!(await hasPlus(ctx, viewer._id))) throw new Error("Session looks are part of Book Journey Plus.");
    }
    await ctx.db.patch(sessionId, { look: themeId === null ? undefined : { themeId } });
    await scheduleBoardRefresh(ctx, sessionId);
    return null;
  },
});

export const joinSessionServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    /** They want to listen first, so they get no place in the queue. They can ask for one any time. */
    listenFirst: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);

    const existing = await ctx.db
      .query("participants")
      .withIndex("by_sessionId_userId", (q) =>
        q.eq("sessionId", args.sessionId).eq("userId", viewer._id),
      )
      .unique();

    if (existing) {
      return existing;
    }

    await assertJoinAccessForViewer(ctx, args.sessionId, viewer._id, session);

    const role = session.createdBy === viewer._id ? "host" : "reader";

    const participantId = await ctx.db.insert("participants", {
      sessionId: args.sessionId,
      userId: viewer._id,
      role,
      joinedAt: Date.now(),
    });

    const participant = await ctx.db.get(participantId);

    if (!participant) {
      throw new Error("Failed to create participant.");
    }

    // Auto-queue: non-host participants are automatically added to queue
    if (role !== "host" && session.status === "active" && !args.listenFirst) {
      const queued = await queueItemOf(ctx, args.sessionId, viewer._id);
      if (!queued) await enterQueue(ctx, args.sessionId, viewer._id, {});
    }

    return participant;
  },
});

export const listParticipantsServer = query({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    await requireIdentity(ctx);
    await getSessionByIdOrThrow(ctx, args.sessionId);

    const participants = await ctx.db
      .query("participants")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", args.sessionId))
      .collect();

    const usersById = new Map(
      (
        await Promise.all(
          participants.map(async (participant) => {
            const user = await ctx.db.get(participant.userId);
            return [participant.userId, user] as const;
          }),
        )
      ).filter(([, user]) => Boolean(user)),
    );

    return participants
      .map((participant) => {
        const user = usersById.get(participant.userId);

        if (!user) {
          return null;
        }

        return {
          userId: participant.userId,
          name: getProfileDisplayName(user) ?? "Unknown reader",
          image: getProfileDisplayImage(user),
          role: participant.role,
          joinedAt: participant.joinedAt,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => {
        const roleOrder: Record<string, number> = { host: 0, moderator: 1, reader: 2 };
        const aOrder = roleOrder[a.role] ?? 99;
        const bOrder = roleOrder[b.role] ?? 99;

        if (aOrder !== bOrder) {
          return aOrder - bOrder;
        }

        return a.joinedAt - b.joinedAt;
      });
  },
});

export const isParticipantServer = query({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const viewer = await getViewerProfileForQuery(ctx);
    await getSessionByIdOrThrow(ctx, args.sessionId);

    if (!viewer) {
      return false;
    }

    const participant = await ctx.db
      .query("participants")
      .withIndex("by_sessionId_userId", (q) =>
        q.eq("sessionId", args.sessionId).eq("userId", viewer._id),
      )
      .unique();

    return Boolean(participant);
  },
});

export const verifySessionPasscodeServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    passcode: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    const isHost = viewer._id === session.createdBy;

    if (!session.hostPasscode || isHost) {
      return {
        verified: true,
        isHost,
        isPasscodeProtected: Boolean(session.hostPasscode),
        hasPasscodeAccess: true,
      };
    }

    const normalizedPasscode = args.passcode.trim();

    if (!normalizedPasscode) {
      return {
        verified: false,
        isHost,
        isPasscodeProtected: true,
        hasPasscodeAccess: false,
      };
    }

    const verified = verifyPasscodeHash(normalizedPasscode, session.hostPasscode);

    if (verified) {
      await grantPasscodeAccess(ctx, args.sessionId, viewer._id);
    }

    return {
      verified,
      isHost,
      isPasscodeProtected: true,
      hasPasscodeAccess: verified,
    };
  },
});

export const requestPrivateSessionJoinServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);
    const accessType = resolveSessionAccessType(session);

    if (session.status === "ended") {
      throw new Error("Session has ended.");
    }

    if (accessType !== "private") {
      throw new Error("This session does not require host approval.");
    }

    const existingParticipant = await getParticipantBySessionAndUser(
      ctx,
      args.sessionId,
      viewer._id,
    );

    if (existingParticipant) {
      return { status: "approved" as JoinRequestStatus };
    }

    const existing = await getJoinRequestBySessionAndRequester(
      ctx,
      args.sessionId,
      viewer._id,
    );

    if (existing?.status === "pending" || existing?.status === "approved") {
      return { status: existing.status as JoinRequestStatus };
    }

    const now = Date.now();

    if (existing) {
      await ctx.db.patch(existing._id, {
        status: "pending",
        requestedAt: now,
        respondedAt: undefined,
        respondedBy: undefined,
      });
    } else {
      await ctx.db.insert("sessionJoinRequests", {
        sessionId: args.sessionId,
        requesterUserId: viewer._id,
        status: "pending",
        requestedAt: now,
      });
    }

    return { status: "pending" as JoinRequestStatus };
  },
});

export const listPendingSessionJoinRequestsServer = query({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const viewer = await getViewerProfileForQuery(ctx);

    if (!viewer) {
      throw new Error("Authentication required.");
    }

    await assertHost(ctx, args.sessionId, viewer._id);

    const requests = await ctx.db
      .query("sessionJoinRequests")
      .withIndex("by_sessionId_status_requestedAt", (q) =>
        q.eq("sessionId", args.sessionId).eq("status", "pending"),
      )
      .collect();

    const enriched = await Promise.all(
      requests.map(async (request) => {
        const requester = await ctx.db.get(request.requesterUserId);
        if (!requester) return null;
        return {
          requesterUserId: request.requesterUserId,
          requesterName: getProfileDisplayName(requester) ?? "Unknown reader",
          requesterImage: getProfileDisplayImage(requester),
          requestedAt: request.requestedAt,
        };
      }),
    );

    return enriched
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      .sort((a, b) => b.requestedAt - a.requestedAt);
  },
});

export const respondToSessionJoinRequestServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    requesterUserId: v.id("profiles"),
    decision: v.union(v.literal("approved"), v.literal("rejected")),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    await assertHost(ctx, args.sessionId, viewer._id);

    const request = await getJoinRequestBySessionAndRequester(
      ctx,
      args.sessionId,
      args.requesterUserId,
    );

    if (!request) {
      throw new Error("Join request not found.");
    }

    await ctx.db.patch(request._id, {
      status: args.decision,
      respondedAt: Date.now(),
      respondedBy: viewer._id,
    });

    return request._id;
  },
});

export const getSessionMetadataPublic = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const session = await getSessionById(ctx, args.sessionId);
    if (!session) return null;
    const accessType = resolveSessionAccessType(session);
    const host = await ctx.db.get(session.createdBy);
    const participants = await ctx.db
      .query("participants")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", args.sessionId))
      .collect();
    return {
      bookTitle: session.bookTitle,
      authorName: session.authorName,
      bookCoverUrl: session.bookCoverUrl,
      title: session.title,
      status: session.status,
      hostName: getProfileDisplayName(host),
      memberCount: participants.length,
      accessType,
      isPasscodeProtected: accessType === "passcode" && Boolean(session.hostPasscode),
    };
  },
});

export const resolveSessionInvitePublic = query({
  args: {
    inviteCode: v.string(),
  },
  handler: async (ctx, args) => {
    const session = await getSessionByInviteCode(ctx, args.inviteCode);

    if (!session) {
      return null;
    }

    const accessType = resolveSessionAccessType(session);
    const host = await ctx.db.get(session.createdBy);
    const participants = await ctx.db
      .query("participants")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
      .collect();

    return {
      sessionId: session._id,
      inviteCode: buildSessionInviteCodeFromSessionId(session._id),
      bookTitle: session.bookTitle,
      authorName: session.authorName,
      title: session.title,
      status: session.status,
      hostName: getProfileDisplayName(host),
      memberCount: participants.length,
      accessType,
      isPasscodeProtected: accessType === "passcode" && Boolean(session.hostPasscode),
    };
  },
});

export const listPublicSessionsServer = query({
  args: {},
  handler: async (ctx) => {
    const sessions = await ctx.db
      .query("sessions")
      .order("desc")
      .take(50);

    const publicActive = sessions
      .filter(
        (s) =>
          s.status === "active" && resolveSessionAccessType(s) !== "private",
      )
      .slice(0, 8);

    return Promise.all(
      publicActive.map(async (session) => {
        const host = await ctx.db.get(session.createdBy);
        const participants = await ctx.db
          .query("participants")
          .withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
          .collect();
        return {
          id: session._id,
          bookTitle: session.bookTitle,
          authorName: session.authorName,
          bookCoverUrl: session.bookCoverUrl,
          title: session.title,
          hostName: getProfileDisplayName(host) ?? "Unknown",
          hostImage: getProfileDisplayImage(host),
          memberCount: participants.length,
          isPasscodeProtected:
            resolveSessionAccessType(session) === "passcode" && Boolean(session.hostPasscode),
          createdAt: session.createdAt,
        };
      }),
    );
  },
});

export const deleteSessionServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);

    if (session.createdBy !== viewer._id) {
      throw new Error("Only the session creator can delete this session.");
    }

    const participants = await ctx.db
      .query("participants")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", args.sessionId))
      .collect();
    for (const row of participants) {
      await ctx.db.delete(row._id);
    }

    const queueItems = await ctx.db
      .query("queueItems")
      .withIndex("by_sessionId_position", (q) => q.eq("sessionId", args.sessionId))
      .collect();
    for (const row of queueItems) {
      await ctx.db.delete(row._id);
    }

    const grants = await ctx.db
      .query("sessionPasscodeGrants")
      .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", args.sessionId))
      .collect();
    for (const row of grants) {
      await ctx.db.delete(row._id);
    }

    const joinRequests = await ctx.db
      .query("sessionJoinRequests")
      .withIndex("by_sessionId_status_requestedAt", (q) =>
        q.eq("sessionId", args.sessionId),
      )
      .collect();
    for (const row of joinRequests) {
      await ctx.db.delete(row._id);
    }

    const words = await ctx.db
      .query("sessionWords")
      .withIndex("by_sessionId_createdAt", (q) => q.eq("sessionId", args.sessionId))
      .collect();
    for (const row of words) {
      await ctx.db.delete(row._id);
    }

    await deleteSharedBookFile(ctx, session);
    await deleteVoiceGuests(ctx, args.sessionId);
    await deleteSessionActivity(ctx, args.sessionId);
    await ctx.db.delete(args.sessionId);
    return args.sessionId;
  },
});

export const toggleRepeatModeServer = mutation({
  args: {
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);

    const participant = await getParticipantBySessionAndUser(
      ctx,
      args.sessionId,
      viewer._id,
    );

    if (!participant || participant.role !== "host") {
      throw new Error("Only host can toggle repeat mode.");
    }

    if (session.status === "ended") {
      throw new Error("Session has ended.");
    }

    // Sessions created before this default existed have no value and count as on.
    const newValue = session.isRepeatEnabled === false;
    await ctx.db.patch(args.sessionId, { isRepeatEnabled: newValue });
    return newValue;
  },
});

export const listJoinedSessionsServer = query({
  args: {},
  handler: async (ctx) => {
    const viewer = await getViewerProfileForQuery(ctx);

    if (!viewer) {
      return [];
    }

    const participations = await ctx.db
      .query("participants")
      .filter((q) => q.eq(q.field("userId"), viewer._id))
      .collect();

    const nonHostParticipations = participations.filter(
      (p) => p.role !== "host",
    );

    const sessions = await Promise.all(
      nonHostParticipations.map(async (p) => {
        const session = await ctx.db.get(p.sessionId);
        if (!session) return null;
        const host = await ctx.db.get(session.createdBy);
        return {
          ...sanitizeSession(session),
          hostName: getProfileDisplayName(host),
          hostImage: getProfileDisplayImage(host),
          joinedAt: p.joinedAt,
        };
      }),
    );

    return sessions
      .filter((s): s is NonNullable<typeof s> => s !== null)
      .sort((a, b) => b.joinedAt - a.joinedAt);
  },
});

export const updateSessionServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    bookTitle: v.optional(v.string()),
    authorName: v.optional(v.string()),
    bookCoverUrl: v.optional(v.string()),
    title: v.optional(v.string()),
    synopsis: v.optional(v.string()),
    accessType: v.optional(
      v.union(v.literal("public"), v.literal("passcode"), v.literal("private")),
    ),
    sessionPasscode: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);

    if (session.status === "ended") {
      throw new Error("Cannot edit an ended session.");
    }

    await assertHostOrModerator(ctx, args.sessionId, viewer._id);

    const updates: {
      bookTitle?: string;
      authorName?: string;
      bookCoverUrl?: string;
      title?: string;
      synopsis?: string;
      accessType?: SessionAccessType;
      hostPasscode?: string;
      isPrivate?: boolean;
    } = {};
    const currentAccessType = resolveSessionAccessType(session);
    const desiredAccessType = args.accessType ?? currentAccessType;

    if (args.bookTitle !== undefined) {
      const trimmed = args.bookTitle.trim();
      if (!trimmed) throw new Error("Book title cannot be empty.");
      updates.bookTitle = trimmed;
    }
    if (args.authorName !== undefined) updates.authorName = normalizeOptional(args.authorName);
    if (args.bookCoverUrl !== undefined) updates.bookCoverUrl = normalizeOptional(args.bookCoverUrl);
    if (args.title !== undefined) updates.title = normalizeOptional(args.title);
    if (args.synopsis !== undefined) updates.synopsis = normalizeOptional(args.synopsis);

    if (args.accessType !== undefined) {
      updates.accessType = desiredAccessType;

      if (desiredAccessType === "public") {
        updates.hostPasscode = undefined;
        updates.isPrivate = undefined;
      }

      if (desiredAccessType === "private") {
        updates.hostPasscode = undefined;
        updates.isPrivate = true;
      }

      if (desiredAccessType === "passcode") {
        const normalizedPasscode = normalizePasscode(args.sessionPasscode);
        const hasCurrentPasscode =
          currentAccessType === "passcode" && Boolean(session.hostPasscode);
        if (!normalizedPasscode && !hasCurrentPasscode) {
          throw new Error("Passcode is required when switching to passcode mode.");
        }
        if (normalizedPasscode) {
          updates.hostPasscode = hashPasscode(normalizedPasscode);
        }
        updates.isPrivate = undefined;
      }
    } else if (args.sessionPasscode !== undefined) {
      if (currentAccessType !== "passcode") {
        throw new Error("Passcode can only be changed in passcode mode.");
      }
      const normalizedPasscode = normalizePasscode(args.sessionPasscode);
      if (!normalizedPasscode) {
        throw new Error("Passcode cannot be empty.");
      }
      updates.hostPasscode = hashPasscode(normalizedPasscode);
    }

    if (Object.keys(updates).length > 0) {
      await ctx.db.patch(args.sessionId, updates);
    }

    const didTypeChange = desiredAccessType !== currentAccessType;
    const didRotatePasscode = updates.hostPasscode !== undefined;

    if (didTypeChange && (currentAccessType === "private" || desiredAccessType !== "private")) {
      await clearJoinRequestsForSession(ctx, args.sessionId);
    }
    if (didTypeChange && currentAccessType === "passcode") {
      await clearPasscodeGrantsForSession(ctx, args.sessionId);
    }
    if (didRotatePasscode) {
      await clearPasscodeGrantsForSession(ctx, args.sessionId);
    }

    return args.sessionId;
  },
});

export const setParticipantRoleServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    targetUserId: v.id("profiles"),
    newRole: v.union(v.literal("moderator"), v.literal("reader")),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);

    if (session.status === "ended") {
      throw new Error("Cannot change roles in an ended session.");
    }

    await assertHost(ctx, args.sessionId, viewer._id);

    const target = await getParticipantBySessionAndUser(
      ctx,
      args.sessionId,
      args.targetUserId,
    );

    if (!target) {
      throw new Error("Target user is not a participant.");
    }

    if (target.role === "host") {
      throw new Error("Cannot change host role.");
    }

    await ctx.db.patch(target._id, { role: args.newRole });
    return target._id;
  },
});

export const kickParticipantServer = mutation({
  args: {
    sessionId: v.id("sessions"),
    targetUserId: v.id("profiles"),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await getSessionByIdOrThrow(ctx, args.sessionId);

    if (session.status === "ended") {
      throw new Error("Cannot kick from an ended session.");
    }

    await assertHostOrModerator(ctx, args.sessionId, viewer._id);

    const target = await getParticipantBySessionAndUser(
      ctx,
      args.sessionId,
      args.targetUserId,
    );

    if (!target) {
      throw new Error("Target user is not a participant.");
    }

    if (target.role === "host") {
      throw new Error("Cannot kick the host.");
    }

    // If kicker is moderator, they cannot kick other moderators
    const kickerParticipant = await getParticipantBySessionAndUser(
      ctx,
      args.sessionId,
      viewer._id,
    );
    if (kickerParticipant?.role === "moderator" && target.role === "moderator") {
      throw new Error("Moderators cannot kick other moderators.");
    }

    // Remove from queue first
    await removeUserFromQueueForSession(ctx, session, args.targetUserId);

    // Remove participant
    await ctx.db.delete(target._id);

    return target._id;
  },
});

const LEFT_OPEN_BATCH_SIZE = 100;

/**
 * Ends the sessions that were left open: nobody who takes part in them had the session
 * page in view, was in the voice channel or changed the queue for SESSION_IDLE_MS.
 * Each one ends in a run of its own, so one that fails doesn't hold up the others.
 */
export const closeLeftOpenSessions = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    // The longest empty ones first.
    const quiet = await ctx.db
      .query("sessionActivity")
      .withIndex("by_lastActiveAt", (q) => q.lte("lastActiveAt", Date.now() - SESSION_IDLE_MS))
      .take(LEFT_OPEN_BATCH_SIZE);
    for (const { _id, sessionId } of quiet) {
      const session = await ctx.db.get(sessionId);
      if (session?.status !== "active") {
        await ctx.db.delete(_id);
      } else if ((await leftOpenSince(ctx, session)) !== null) {
        await ctx.scheduler.runAfter(0, internal.sessions.closeLeftOpenSession, { sessionId });
      }
    }
    return null;
  },
});

/** Ends one of them, unless someone came back in the meantime. */
export const closeLeftOpenSession = internalMutation({
  args: { sessionId: v.id("sessions") },
  returns: v.null(),
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (!session) return null;
    const since = await leftOpenSince(ctx, session);
    if (since !== null) await endSessionNow(ctx, session, since);
    return null;
  },
});

const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 50;

export const cleanupExpiredSessions = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - RETENTION_MS;

    const expired = await ctx.db
      .query("sessions")
      .filter((q) =>
        q.and(
          q.eq(q.field("status"), "ended"),
          q.lte(q.field("endedAt"), cutoff),
        ),
      )
      .take(CLEANUP_BATCH_SIZE);

    for (const session of expired) {
      const participants = await ctx.db
        .query("participants")
        .withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
        .collect();

      for (const row of participants) {
        await ctx.db.delete(row._id);
      }

      const queueItems = await ctx.db
        .query("queueItems")
        .withIndex("by_sessionId_position", (q) => q.eq("sessionId", session._id))
        .collect();

      for (const row of queueItems) {
        await ctx.db.delete(row._id);
      }

      const grants = await ctx.db
        .query("sessionPasscodeGrants")
        .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", session._id))
        .collect();

      for (const row of grants) {
        await ctx.db.delete(row._id);
      }

      const joinRequests = await ctx.db
        .query("sessionJoinRequests")
        .withIndex("by_sessionId_status_requestedAt", (q) =>
          q.eq("sessionId", session._id),
        )
        .collect();

      for (const row of joinRequests) {
        await ctx.db.delete(row._id);
      }

      const words = await ctx.db
        .query("sessionWords")
        .withIndex("by_sessionId_createdAt", (q) => q.eq("sessionId", session._id))
        .collect();

      for (const row of words) {
        await ctx.db.delete(row._id);
      }

      await deleteSharedBookFile(ctx, session);
      await deleteVoiceGuests(ctx, session._id);
      await deleteSessionActivity(ctx, session._id);
      await ctx.db.delete(session._id);
    }

    return { deleted: expired.length };
  },
});
