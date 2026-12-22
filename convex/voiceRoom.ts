import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import {
  getAuthUserIdFromIdentity,
  getProfileByAuthUserId,
  requireIdentity,
  upsertViewerProfile,
} from "./lib/authProfile";
import { assertHost } from "./lib/permissions";
import { discordIdOfAuthUser } from "./lib/voiceGuests";
import { botConfig, callBot } from "./lib/auraBot";
import { boardRowOf, scheduleBoardRefresh } from "./lib/queueBoard";

/**
 * Fills a new session's queue from its host's Discord voice channel.
 *
 * Signing in with Discord only shows BookJourney the host's own account, not
 * who is in their voice channel. The Aura bot (aurafocus.life) follows voice
 * channels in its servers, so BookJourney asks it. People with a BookJourney
 * account (signed in with that Discord account) join the session and the
 * queue; the others are kept as voice guests, who join the queue as soon as
 * they sign in with Discord and open the session. The bot then posts who was
 * added in the voice channel's chat, signed "Provided by BookJourney".
 *
 * While the session runs, the same channel is checked again every 20 seconds.
 * Someone who leaves it is hidden at once, and taken out of the queue (as if they
 * pressed Leave the queue) when they are still gone 45 seconds later; what they
 * read stays recorded. A reader with a Discord account who never shows up in the
 * channel is taken out two minutes after joining. New people are added. When the
 * host steps out, the channel the queue message is in is checked instead, so the
 * message and the queue stay as they are.
 *
 * Env (Convex): AURA_BOT_SECRET (same value as BOOKJOURNEY_BOT_SECRET on the
 * Aura site). Optional: AURA_BOT_URL (default https://aurafocus.life). The
 * session link in the Discord note uses SITE_URL. Without the secret nothing
 * is asked and sessions start as before.
 */

const MAX_MEMBERS = 50;
const SYNC_EVERY_MS = 20_000;
// How often "still here" is written down for someone who stays in the channel.
const SEEN_WRITE_MS = 30_000;
// Out of the channel this long: out of the queue, as with Leave the queue.
const LEAVE_AFTER_MS = 45_000;
// A website reader's page says it is open every 30 seconds; a background tab may slow that
// to once a minute, so only this much silence counts as gone.
const PAGE_QUIET_MS = 150_000;
// A reader with a Discord account who never came into the channel, this long after joining.
const NEVER_CAME_MS = 2 * 60_000;
const SNOWFLAKE = /^\d{17,20}$/;

type VoiceMember = { discordUserId: string; name: string; avatarUrl?: string };
type Lookup =
  | { status: "ok"; room: { members: VoiceMember[]; channelId?: string }; hostAway?: boolean }
  | { status: "not_in_voice" }
  | { status: "unavailable" };

/** Checks the bot's answer; anything off counts as "unavailable". */
export function parseLookup(body: unknown): Lookup {
  if (!body || typeof body !== "object") return { status: "unavailable" };
  const b = body as { status?: unknown; room?: { members?: unknown; channelId?: unknown }; hostAway?: unknown };
  if (b.status === "not_in_voice") return { status: "not_in_voice" };
  if (b.status !== "ok" || !Array.isArray(b.room?.members)) return { status: "unavailable" };
  const members: VoiceMember[] = [];
  for (const raw of b.room.members.slice(0, MAX_MEMBERS)) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Record<string, unknown>;
    if (typeof m.discordUserId !== "string" || !SNOWFLAKE.test(m.discordUserId)) continue;
    const name = typeof m.name === "string" && m.name.trim() ? m.name.trim().slice(0, 100) : "Discord member";
    const avatarUrl =
      typeof m.avatarUrl === "string" && m.avatarUrl.startsWith("https://cdn.discordapp.com/")
        ? m.avatarUrl
        : undefined;
    members.push({ discordUserId: m.discordUserId, name, avatarUrl });
  }
  const channelId =
    typeof b.room.channelId === "string" && SNOWFLAKE.test(b.room.channelId) ? b.room.channelId : undefined;
  return { status: "ok", room: { members, channelId }, hostAway: b.hostAway === true };
}

/** The host's Discord id and the book, or null when the host didn't sign in with Discord. */
export const getHostDiscordInternal = internalQuery({
  args: { sessionId: v.id("sessions") },
  returns: v.union(v.null(), v.object({ discordUserId: v.string(), bookTitle: v.string() })),
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (!session || session.status !== "active") return null;
    const host = await ctx.db.get(session.createdBy);
    if (!host) return null;
    const discordUserId = await discordIdOfAuthUser(ctx, host.authUserId);
    return discordUserId ? { discordUserId, bookTitle: session.bookTitle } : null;
  },
});

export const setVoiceStatusInternal = internalMutation({
  args: {
    sessionId: v.id("sessions"),
    status: v.union(v.literal("looking"), v.literal("not_in_voice"), v.literal("unavailable")),
  },
  returns: v.null(),
  handler: async (ctx, { sessionId, status }) => {
    const session = await ctx.db.get(sessionId);
    if (!session) return null;
    await ctx.db.patch(sessionId, {
      voiceRoom: { status, added: 0, notOnBookJourney: 0, at: Date.now() },
    });
    return null;
  },
});

export async function appendToQueue(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
  userId: Id<"profiles">,
  joinedVia: "voice" | "discord" = "voice",
) {
  const existing = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", userId))
    .unique();
  if (existing) return;
  const queue = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", sessionId))
    .order("asc")
    .collect();
  const hasActiveReaderOrWaiting = queue.some(
    (item) => item.status === "reading" || item.status === "waiting",
  );
  await ctx.db.insert("queueItems", {
    sessionId,
    userId,
    position: queue.length > 0 ? queue[queue.length - 1].position + 1 : 0,
    status: hasActiveReaderOrWaiting ? "waiting" : "reading",
    isSkipped: false,
    skipReason: undefined,
    joinedAt: Date.now(),
    joinedVia,
  });
}

/**
 * Readers seen in the voice channel are marked present; readers who were seen there
 * before and are gone now are marked away. Away readers keep their queue entry, so
 * what they read stays recorded, but they are hidden and skipped. If the reader whose
 * turn it is leaves, the turn passes on and the part stays where it was.
 */
async function markPresence(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
  hostId: Id<"profiles">,
  present: Set<Id<"profiles">>,
  now: number,
  repeat: boolean,
): Promise<boolean> {
  let changed = false;
  const queue = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", sessionId))
    .order("asc")
    .collect();
  let leftReader: (typeof queue)[number] | null = null;
  for (const item of queue) {
    if (item.userId === hostId) continue;
    // Left with the Discord button: staying in the channel doesn't put them back.
    // Whether they are still in it is kept, so the Discord queue can say "not in the queue".
    if (item.leftAt) {
      const seen = present.has(item.userId);
      if (seen ? !item.inVoiceAt || now - item.inVoiceAt > SEEN_WRITE_MS : item.inVoiceAt) {
        await ctx.db.patch(item._id, { inVoiceAt: seen ? now : undefined });
        changed = true;
      }
      continue;
    }
    if (present.has(item.userId)) {
      if (item.awaySince || !item.inVoiceAt || now - item.inVoiceAt > SEEN_WRITE_MS) {
        await ctx.db.patch(item._id, { inVoiceAt: now, awaySince: undefined });
        changed = true;
      }
      continue;
    }
    if (item.status === "done") continue;
    // Away because their session page went quiet, never seen in voice: they keep their
    // place and come back when the page does (queue.seenOnSessionPageServer).
    if (item.awaySince && !item.inVoiceAt) continue;
    // Gone for a while: out of the queue, as if they pressed Leave the queue.
    if (item.awaySince) {
      if (now - item.awaySince >= LEAVE_AFTER_MS) {
        await ctx.db.patch(item._id, { leftAt: now, inVoiceAt: undefined });
        changed = true;
      }
      continue;
    }
    if (!item.inVoiceAt) {
      // Never seen in the channel. Being in the room is the rule, but only readers with a
      // Discord account can be checked, and they get a little time to come in.
      if (now - item.joinedAt < NEVER_CAME_MS) continue;
      const profile = await ctx.db.get(item.userId);
      if (!profile || !(await discordIdOfAuthUser(ctx, profile.authUserId))) {
        // A website reader without Discord: here while their session page is open. When the
        // page has gone quiet, they are passed over (the turn moves on if it was theirs).
        if (item.pageSeenAt && now - item.pageSeenAt > PAGE_QUIET_MS) {
          await ctx.db.patch(item._id, item.status === "reading" ? { status: "waiting", awaySince: now } : { awaySince: now });
          if (item.status === "reading") leftReader = item;
          changed = true;
        }
        continue;
      }
      await ctx.db.patch(item._id, {
        status: "waiting",
        awaySince: item.awaySince ?? now,
        leftAt: now,
      });
      changed = true;
      if (item.status === "reading") leftReader = item;
      continue;
    }
    if (item.status === "reading") {
      await ctx.db.patch(item._id, { status: "waiting", awaySince: now });
      leftReader = item;
    } else {
      await ctx.db.patch(item._id, { awaySince: now });
    }
    changed = true;
  }
  // Nothing moved: the queue below is as it was, so there is no reader to hand on to.
  if (!changed) return false;

  const fresh = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", sessionId))
    .order("asc")
    .collect();
  if (fresh.some((item) => item.status === "reading")) return true;
  const free = (item: (typeof fresh)[number]) =>
    item.status === "waiting" && !item.isSkipped && !item.awaySince;
  const after = leftReader ? leftReader.position : -1;
  let next = fresh.find((item) => free(item) && item.position > after) ?? fresh.find(free);
  // With repeat on, a round that ran out starts again rather than leaving nobody reading.
  if (!next && leftReader && repeat) {
    for (const item of fresh) {
      if (item.status === "done") await ctx.db.patch(item._id, { status: "waiting" });
    }
    next = fresh.find((item) => item.status === "done" && !item.isSkipped && !item.awaySince);
  }
  if (next && leftReader) await ctx.db.patch(next._id, { status: "reading" });
  return true;
}

/**
 * Adds the voice channel's people: BookJourney accounts become readers in the
 * queue, the rest are kept as voice guests. Returns who went where, by Discord id.
 */
export const applyVoiceRoomInternal = internalMutation({
  args: {
    sessionId: v.id("sessions"),
    members: v.array(
      v.object({ discordUserId: v.string(), name: v.string(), avatarUrl: v.optional(v.string()) }),
    ),
    syncToken: v.string(),
    // A repeat check: only counts as current while its token is the session's.
    isSync: v.optional(v.boolean()),
  },
  returns: v.object({ added: v.array(v.string()), notOnBookJourney: v.array(v.string()) }),
  handler: async (ctx, { sessionId, members, syncToken, isSync }) => {
    const session = await ctx.db.get(sessionId);
    if (!session || session.status !== "active") return { added: [], notOnBookJourney: [] };
    if (isSync && session.voiceRoom?.syncToken !== syncToken) return { added: [], notOnBookJourney: [] };
    const now = Date.now();
    const presentProfiles = new Set<Id<"profiles">>();
    const presentDiscordIds = new Set<string>();

    const added: string[] = [];
    const notOnBookJourney: string[] = [];
    // Each check runs every 20 seconds. Writing only what changed keeps every open
    // page that reads this session from being sent the same data again.
    let changed = false;
    for (const member of members.slice(0, MAX_MEMBERS)) {
      presentDiscordIds.add(member.discordUserId);
      const account = await ctx.db
        .query("authAccounts")
        .withIndex("providerAndAccountId", (q) =>
          q.eq("provider", "discord").eq("providerAccountId", member.discordUserId),
        )
        .unique();
      const profile = account ? await getProfileByAuthUserId(ctx, account.userId) : null;

      if (profile) {
        presentProfiles.add(profile._id);
        if (profile._id === session.createdBy) continue;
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
          changed = true;
        }
        const before = await ctx.db
          .query("queueItems")
          .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", profile._id))
          .unique();
        await appendToQueue(ctx, sessionId, profile._id);
        if (!before) {
          added.push(member.discordUserId);
          changed = true;
        }
        continue;
      }

      const guest = await ctx.db
        .query("sessionVoiceGuests")
        .withIndex("by_sessionId_discordUserId", (q) =>
          q.eq("sessionId", sessionId).eq("discordUserId", member.discordUserId),
        )
        .first();
      if (guest) {
        if (guest.name !== member.name || (guest.avatarUrl ?? undefined) !== (member.avatarUrl ?? undefined)) {
          await ctx.db.patch(guest._id, { name: member.name, avatarUrl: member.avatarUrl });
          changed = true;
        }
      } else {
        changed = true;
        await ctx.db.insert("sessionVoiceGuests", {
          sessionId,
          discordUserId: member.discordUserId,
          name: member.name,
          avatarUrl: member.avatarUrl,
          addedAt: Date.now(),
        });
      }
      notOnBookJourney.push(member.discordUserId);
    }

    if (await markPresence(ctx, sessionId, session.createdBy, presentProfiles, now, session.isRepeatEnabled !== false)) changed = true;

    // Voice guests who left the channel are no longer waiting to sign in.
    const guests = await ctx.db
      .query("sessionVoiceGuests")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
      .collect();
    for (const guest of guests) {
      if (!presentDiscordIds.has(guest.discordUserId)) {
        await ctx.db.delete(guest._id);
        changed = true;
      }
    }

    const last = session.voiceRoom;
    const sameStatus =
      isSync &&
      last?.status === "added" &&
      last.syncToken === syncToken &&
      added.length === 0 &&
      last.notOnBookJourney === notOnBookJourney.length;
    if (sameStatus && !changed) return { added, notOnBookJourney };

    await ctx.db.patch(sessionId, {
      voiceRoom: {
        status: "added",
        added: isSync ? (session.voiceRoom?.added ?? 0) + added.length : added.length,
        notOnBookJourney: notOnBookJourney.length,
        at: now,
        syncToken,
      },
    });
    if (changed || !isSync) await scheduleBoardRefresh(ctx, sessionId);
    return { added, notOnBookJourney };
  },
});

/** Asks the Aura bot for the host's voice channel and adds its people. Runs after a session starts. */
export const fillFromVoiceRoom = internalAction({
  args: { sessionId: v.id("sessions") },
  returns: v.null(),
  handler: async (ctx, { sessionId }): Promise<null> => {
    const config = botConfig();
    if (!config) return null;
    const host = await ctx.runQuery(internal.voiceRoom.getHostDiscordInternal, { sessionId });
    if (!host) return null;

    await ctx.runMutation(internal.voiceRoom.setVoiceStatusInternal, { sessionId, status: "looking" });
    let lookup: Lookup;
    try {
      lookup = parseLookup(
        await callBot(`${config.base}/api/bookjourney/voice-room`, config.secret, {
          discordUserId: host.discordUserId,
        }),
      );
    } catch (error) {
      console.warn("[voice-room] lookup failed:", (error as Error).message);
      lookup = { status: "unavailable" };
    }
    if (lookup.status !== "ok") {
      await ctx.runMutation(internal.voiceRoom.setVoiceStatusInternal, { sessionId, status: lookup.status });
      return null;
    }

    const syncToken = crypto.randomUUID();
    const result = await ctx.runMutation(internal.voiceRoom.applyVoiceRoomInternal, {
      sessionId,
      members: lookup.room.members,
      syncToken,
    });
    await ctx.scheduler.runAfter(SYNC_EVERY_MS, internal.voiceRoom.syncVoiceRoom, { sessionId, syncToken });

    // The live queue message: posted once in the host's voice channel chat, edited after.
    // When it is already in that channel, the bot edits it instead of posting again.
    const current = await ctx.runQuery(internal.discordBoard.boardInternal, { sessionId });
    if (!current) return null;
    try {
      const answer = (await callBot(`${config.base}/api/bookjourney/voice-room/announce`, config.secret, {
        discordUserId: host.discordUserId,
        bookTitle: host.bookTitle,
        sessionUrl: `${config.site}/s/${sessionId}`,
        added: result.added,
        notOnBookJourney: result.notOnBookJourney,
        board: current.board,
        existing: current.existing ?? undefined,
        // A session opened for a Discord event: its interested people are mentioned in the first queue message.
        ...(current.discordEvent && !current.existing ? { discordEvent: current.discordEvent } : {}),
      })) as { ok?: unknown; channelId?: unknown; messageId?: unknown; error?: unknown } | null;
      await ctx.runMutation(internal.discordBoard.saveAnnouncedInternal, {
        sessionId,
        channelId: answer?.ok === true && typeof answer.channelId === "string" ? answer.channelId : undefined,
        messageId: answer?.ok === true && typeof answer.messageId === "string" ? answer.messageId : undefined,
        lastBoard: current.json,
        // An older bot posts without saying which message: wait longer, so it doesn't post again each minute.
        error:
          answer?.ok === true
            ? typeof answer.messageId === "string" ? undefined : "no_message_id"
            : typeof answer?.error === "string" ? answer.error.slice(0, 40) : "unknown",
      });
    } catch (error) {
      // The queue is filled either way; only the message in Discord is missing.
      console.warn("[voice-room] announce failed:", (error as Error).message);
      await ctx.runMutation(internal.discordBoard.saveAnnouncedInternal, { sessionId, error: "unavailable" });
    }
    return null;
  },
});

/** Whether the repeating voice check for this token should still run, and for whom. */
export const getVoiceSyncInternal = internalQuery({
  args: { sessionId: v.id("sessions"), syncToken: v.string() },
  returns: v.union(v.null(), v.object({ discordUserId: v.string(), channelId: v.optional(v.string()) })),
  handler: async (ctx, { sessionId, syncToken }) => {
    const session = await ctx.db.get(sessionId);
    if (!session || session.status !== "active") return null;
    if (session.voiceRoom?.syncToken !== syncToken) return null;
    const host = await ctx.db.get(session.createdBy);
    if (!host) return null;
    const discordUserId = await discordIdOfAuthUser(ctx, host.authUserId);
    if (!discordUserId) return null;
    // The voice channel the queue message is in: checked when the host steps out of it.
    const board = await boardRowOf(ctx, sessionId);
    return { discordUserId, channelId: board?.messageId ? board.channelId : undefined };
  },
});

/**
 * Checks the host's voice channel again, every 20 seconds while the session runs.
 * When the host is out of voice, the channel the queue message is in is checked
 * instead. When neither can be read, or the bot can't be reached, nothing changes.
 */
export const syncVoiceRoom = internalAction({
  args: { sessionId: v.id("sessions"), syncToken: v.string() },
  returns: v.null(),
  handler: async (ctx, { sessionId, syncToken }): Promise<null> => {
    const config = botConfig();
    if (!config) return null;
    const target = await ctx.runQuery(internal.voiceRoom.getVoiceSyncInternal, { sessionId, syncToken });
    if (!target) return null;

    try {
      const lookup = parseLookup(
        await callBot(`${config.base}/api/bookjourney/voice-room`, config.secret, {
          discordUserId: target.discordUserId,
          ...(target.channelId ? { channelId: target.channelId } : {}),
        }),
      );
      if (lookup.status === "ok") {
        await ctx.runMutation(internal.voiceRoom.applyVoiceRoomInternal, {
          sessionId,
          members: lookup.room.members,
          syncToken,
          isSync: true,
        });
        // The host moved to another voice channel: the queue message follows them there.
        if (!lookup.hostAway && lookup.room.channelId && target.channelId && lookup.room.channelId !== target.channelId) {
          await ctx.scheduler.runAfter(0, internal.voiceRoom.moveBoardToHost, { sessionId });
        }
      }
    } catch (error) {
      console.warn("[voice-room] sync failed:", (error as Error).message);
    }
    // Until the next sync: moves the queue message to the bottom of the chat when messages pile up under it.
    await ctx.scheduler.runAfter(0, internal.discordBoard.watchChat, {
      sessionId,
      syncToken,
      until: Date.now() + SYNC_EVERY_MS,
    });
    await ctx.scheduler.runAfter(SYNC_EVERY_MS, internal.voiceRoom.syncVoiceRoom, { sessionId, syncToken });
    return null;
  },
});

/**
 * Posts the queue message in the voice channel the host is in now and has the
 * bot delete the one in the old channel, so it follows the host from room to
 * room. Runs when the voice sync sees the host in another channel. While
 * another update of the message runs, it waits for the next sync.
 */
export const moveBoardToHost = internalAction({
  args: { sessionId: v.id("sessions") },
  returns: v.null(),
  handler: async (ctx, { sessionId }): Promise<null> => {
    const config = botConfig();
    if (!config) return null;
    const host = await ctx.runQuery(internal.voiceRoom.getHostDiscordInternal, { sessionId });
    if (!host) return null;
    const token = await ctx.runMutation(internal.discordBoard.claimPushInternal, { sessionId });
    if (!token) return null;
    try {
      const current = await ctx.runQuery(internal.discordBoard.boardInternal, { sessionId });
      if (!current?.existing || current.receiptAt || current.board.ended) return null;
      let answer: { ok?: unknown; channelId?: unknown; messageId?: unknown } | null;
      try {
        answer = (await callBot(`${config.base}/api/bookjourney/voice-room/announce`, config.secret, {
          discordUserId: host.discordUserId,
          bookTitle: host.bookTitle,
          sessionUrl: `${config.site}/s/${sessionId}`,
          added: [],
          notOnBookJourney: [],
          board: current.board,
          existing: current.existing,
        })) as { ok?: unknown; channelId?: unknown; messageId?: unknown } | null;
      } catch (error) {
        console.warn("[voice-room] move failed:", (error as Error).message);
        return null;
      }
      // Only a message that went up in the new channel replaces the old one; otherwise it stays where it was.
      if (
        answer?.ok === true &&
        typeof answer.channelId === "string" &&
        typeof answer.messageId === "string" &&
        answer.channelId !== current.existing.channelId
      ) {
        await ctx.runMutation(internal.discordBoard.saveAnnouncedInternal, {
          sessionId,
          channelId: answer.channelId,
          messageId: answer.messageId,
          lastBoard: current.json,
        });
      }
      return null;
    } finally {
      await ctx.runMutation(internal.discordBoard.releasePushInternal, { sessionId, token });
    }
  },
});

/** The host asks again, for people who came into the voice channel after the start. */
export const refreshVoiceRoomServer = mutation({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, { sessionId }) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await ctx.db.get(sessionId);
    if (!session || session.status !== "active") throw new Error("Session has ended.");
    await assertHost(ctx, sessionId, viewer._id);
    if (!(await discordIdOfAuthUser(ctx, viewer.authUserId))) {
      throw new Error("Sign in with Discord to add people from your voice channel.");
    }
    const last = session.voiceRoom;
    if (last?.status === "looking" && Date.now() - last.at < 15_000) return;
    await ctx.scheduler.runAfter(0, internal.voiceRoom.fillFromVoiceRoom, { sessionId });
  },
});

/** What the host sees: whether the voice channel was read, and who still has to sign in. */
export const getVoiceRoomServer = query({
  args: { sessionId: v.id("sessions") },
  handler: async (ctx, { sessionId }) => {
    const identity = await requireIdentity(ctx);
    const viewer = await getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
    const session = await ctx.db.get(sessionId);
    if (!viewer || !session || session.createdBy !== viewer._id) return null;
    const hostHasDiscord = (await discordIdOfAuthUser(ctx, viewer.authUserId)) !== null;
    const guests = await ctx.db
      .query("sessionVoiceGuests")
      .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
      .collect();
    const board = await boardRowOf(ctx, sessionId);
    return {
      hostHasDiscord,
      // Whether the live queue message is up in the voice channel's chat.
      boardPosted: Boolean(board?.messageId),
      status: session.voiceRoom ?? null,
      guests: guests.map((guest) => ({ name: guest.name, avatarUrl: guest.avatarUrl ?? null })),
    };
  },
});
