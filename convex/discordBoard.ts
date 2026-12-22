import { v } from "convex/values";

import { internal } from "./_generated/api";
import { httpAction, internalAction, internalMutation, internalQuery, mutation } from "./_generated/server";
import { botAuthorized } from "./discordQueue";
import { upsertViewerProfile } from "./lib/authProfile";
import { botConfig, callBot } from "./lib/auraBot";
import { assertHost } from "./lib/permissions";
import { boardNews, boardRowOf, buildBoard, queueBoardValidator } from "./lib/queueBoard";
import { discordIdOfAuthUser } from "./lib/voiceGuests";

/**
 * Keeps the Discord queue message (see lib/queueBoard.ts) in step with the
 * session. The message itself is posted by voiceRoom.fillFromVoiceRoom.
 */

const SNOWFLAKE = /^\d{17,20}$/;
// After the bot couldn't post (turned off in the server, no permission, an older bot), wait longer before trying again.
const RETRY_AFTER_MS = 45_000;
const RETRY_AFTER_REFUSAL_MS = 5 * 60_000;
// The fill that runs when a session starts posts the message; page visits wait for it.
const START_GRACE_MS = 20_000;
// How long one update may hold the message before another may take over.
const PUSH_LEASE_MS = 30_000;
// When the queue moved while an edit was on its way, the next edit follows at once.
const FOLLOW_UP_MS = 150;
// While another update holds the message: try again soon. The running update
// also checks for newer changes when it finishes, so this is only a backstop.
const BUSY_RETRY_MS = 1_000;
// How soon to look at the chat again: while people write, and while it is quiet or the message just moved.
const LOOK_ACTIVE_MS = 5_000;
const LOOK_QUIET_MS = 10_000;

/** The board, and the message it is posted in, if any. */
export const boardInternal = internalQuery({
  args: { sessionId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      board: queueBoardValidator,
      json: v.string(),
      existing: v.union(v.null(), v.object({ channelId: v.string(), messageId: v.string() })),
      lastBoard: v.union(v.null(), v.string()),
      receiptAt: v.union(v.null(), v.number()),
      /** The host's Discord account, kept speaking when the server turned on turn muting. */
      hostDiscordId: v.union(v.null(), v.string()),
      /** The Discord event whose interested people the first queue message mentions; null once it did. */
      discordEvent: v.union(v.null(), v.object({ guildId: v.string(), eventId: v.string(), name: v.string() })),
    }),
  ),
  handler: async (ctx, args) => {
    const sessionId = ctx.db.normalizeId("sessions", args.sessionId);
    if (!sessionId) return null;
    const session = await ctx.db.get(sessionId);
    if (!session) return null;
    const board = await buildBoard(ctx, session);
    const row = await boardRowOf(ctx, sessionId);
    const host = await ctx.db.get(session.createdBy);
    return {
      board,
      json: JSON.stringify(board),
      existing: row?.channelId && row.messageId ? { channelId: row.channelId, messageId: row.messageId } : null,
      lastBoard: row?.lastBoard ?? null,
      receiptAt: row?.receiptAt ?? null,
      hostDiscordId: host ? await discordIdOfAuthUser(ctx, host.authUserId) : null,
      discordEvent: session.discordEventCalled ? null : session.discordEvent ?? null,
    };
  },
});

/** Records the message the bot posted, or why it couldn't. */
export const saveAnnouncedInternal = internalMutation({
  args: {
    sessionId: v.id("sessions"),
    channelId: v.optional(v.string()),
    messageId: v.optional(v.string()),
    lastBoard: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await boardRowOf(ctx, args.sessionId);
    const posted =
      args.channelId && args.messageId && SNOWFLAKE.test(args.channelId) && SNOWFLAKE.test(args.messageId);
    const fields = posted
      ? { channelId: args.channelId, messageId: args.messageId, lastBoard: args.lastBoard, triedAt: Date.now(), error: undefined }
      : { triedAt: Date.now(), error: args.error ?? "unknown" };
    if (row) {
      // A failed try leaves an earlier message in place.
      await ctx.db.patch(row._id, fields);
    } else {
      await ctx.db.insert("discordQueueBoards", { sessionId: args.sessionId, ...fields });
    }
    // Its first queue message mentioned the event's people. Deleted in Discord, it is posted again without them.
    if (posted) {
      const session = await ctx.db.get(args.sessionId);
      if (session?.discordEvent && !session.discordEventCalled) await ctx.db.patch(session._id, { discordEventCalled: true });
    }
    return null;
  },
});

/** One update of the message at a time: returns a token to hand back when done, or null while another runs. */
export const claimPushInternal = internalMutation({
  args: { sessionId: v.id("sessions") },
  returns: v.union(v.null(), v.string()),
  handler: async (ctx, { sessionId }) => {
    const row = await boardRowOf(ctx, sessionId);
    if (!row?.messageId) return null;
    const now = Date.now();
    if (row.pushToken && (row.pushingUntil ?? 0) > now) return null;
    const token = crypto.randomUUID();
    await ctx.db.patch(row._id, { pushToken: token, pushingUntil: now + PUSH_LEASE_MS });
    return token;
  },
});

export const releasePushInternal = internalMutation({
  args: { sessionId: v.id("sessions"), token: v.string() },
  returns: v.null(),
  handler: async (ctx, { sessionId, token }) => {
    const row = await boardRowOf(ctx, sessionId);
    if (row?.pushToken === token) await ctx.db.patch(row._id, { pushToken: undefined, pushingUntil: undefined });
    return null;
  },
});

/**
 * After an edit: remembers what the message shows, and edits again if the queue moved meanwhile.
 * When the bot moved the message to the bottom, the new message's id replaces the old one.
 */
export const saveBoardInternal = internalMutation({
  args: { sessionId: v.id("sessions"), messageId: v.string(), lastBoard: v.string(), newMessageId: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await boardRowOf(ctx, args.sessionId);
    if (!row || row.messageId !== args.messageId) return null;
    const moved = args.newMessageId && SNOWFLAKE.test(args.newMessageId) ? args.newMessageId : undefined;
    await ctx.db.patch(row._id, { lastBoard: args.lastBoard, ...(moved ? { messageId: moved } : {}) });
    const session = await ctx.db.get(args.sessionId);
    if (session && JSON.stringify(await buildBoard(ctx, session)) !== args.lastBoard) {
      await ctx.scheduler.runAfter(FOLLOW_UP_MS, internal.discordBoard.pushBoard, { sessionId: args.sessionId });
    }
    return null;
  },
});

/** The message was deleted in Discord: forget it, so the next page visit posts a new one. */
export const forgetBoardInternal = internalMutation({
  args: { sessionId: v.id("sessions"), messageId: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await boardRowOf(ctx, args.sessionId);
    if (row && row.messageId === args.messageId) {
      await ctx.db.patch(row._id, { channelId: undefined, messageId: undefined, lastBoard: undefined });
    }
    return null;
  },
});

/** The receipt is in the log channel; the queue message was deleted when the bot says so. */
export const saveReceiptInternal = internalMutation({
  args: { sessionId: v.id("sessions"), messageId: v.string(), deleted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await boardRowOf(ctx, args.sessionId);
    if (!row) return null;
    await ctx.db.patch(row._id, {
      receiptAt: Date.now(),
      ...(args.deleted && row.messageId === args.messageId
        ? { channelId: undefined, messageId: undefined, lastBoard: undefined }
        : {}),
    });
    return null;
  },
});

/**
 * After the session ends and the thank-you message has been up for a while,
 * the bot posts the session's receipt (who read, points, total) in the
 * server's log channel and deletes the message from the voice channel chat.
 * If the bot can't (older bot, no log channel), the thank-you message stays.
 */
export const postReceipt = internalAction({
  args: { sessionId: v.id("sessions") },
  returns: v.null(),
  handler: async (ctx, { sessionId }): Promise<null> => {
    const config = botConfig();
    if (!config) return null;
    const target = await ctx.runQuery(internal.discordBoard.boardInternal, { sessionId });
    if (!target?.existing || !target.board.ended || !target.board.credits || target.receiptAt) return null;
    let answer: { ok?: unknown; deleted?: unknown } | null;
    try {
      answer = (await callBot(`${config.base}/api/bookjourney/voice-room/receipt`, config.secret, {
        ...target.existing,
        board: target.board,
      })) as { ok?: unknown; deleted?: unknown } | null;
    } catch (error) {
      console.warn("[discord-board] receipt failed:", (error as Error).message);
      return null;
    }
    if (answer?.ok === true) {
      await ctx.runMutation(internal.discordBoard.saveReceiptInternal, {
        sessionId,
        messageId: target.existing.messageId,
        deleted: answer.deleted === true,
      });
    }
    return null;
  },
});

/**
 * Brings the Discord message up to date. When someone new arrived or the turn
 * moved, the bot posts it again at the bottom of the chat (greeting newcomers,
 * pinging the new reader) and deletes the old one; otherwise it edits it, and
 * moves it down only when the chat has buried it. With `check`, nothing changed
 * here: the bot only moves the message if it is buried (`watchChat` asks when a
 * look says so). With `toBottom`, the message goes to the bottom even when
 * nothing changed: the host just opened their private Host controls panel,
 * which only they see and which sits under it, so the bot can't count it.
 */
export const pushBoard = internalAction({
  args: { sessionId: v.id("sessions"), check: v.optional(v.boolean()), toBottom: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { sessionId, check, toBottom }): Promise<null> => {
    const config = botConfig();
    if (!config) return null;
    const token = await ctx.runMutation(internal.discordBoard.claimPushInternal, { sessionId });
    if (!token) {
      // Another update is running; a real change tries again shortly, a check waits for the next look.
      if (!check) {
        await ctx.scheduler.runAfter(BUSY_RETRY_MS, internal.discordBoard.pushBoard, {
          sessionId,
          ...(toBottom ? { toBottom: true } : {}),
        });
      }
      return null;
    }
    try {
      const target = await ctx.runQuery(internal.discordBoard.boardInternal, { sessionId });
      if (!target?.existing || target.receiptAt) return null;
      if (!check && !toBottom && target.json === target.lastBoard) return null;
      if ((check || toBottom) && target.board.ended) return null;
      const news = check ? { welcome: [], pingReader: false } : boardNews(target.lastBoard, target.board);
      const repost = news.welcome.length > 0 || news.pingReader || Boolean(toBottom);
      let answer: unknown;
      try {
        answer = await callBot(`${config.base}/api/bookjourney/voice-room/board`, config.secret, {
          ...target.existing,
          board: target.board,
          ...(target.hostDiscordId ? { hostDiscordId: target.hostDiscordId } : {}),
          keepAtBottom: true,
          ...(check ? { onlyIfBuried: true } : {}),
          ...(repost ? { repost: true, welcome: news.welcome, pingReader: news.pingReader } : {}),
        });
      } catch (error) {
        console.warn("[discord-board] edit failed:", (error as Error).message);
        return null;
      }
      const result = answer as { ok?: unknown; error?: unknown; moved?: unknown; messageId?: unknown } | null;
      if (result?.ok === true) {
        const moved = result.moved === true && typeof result.messageId === "string" ? result.messageId : undefined;
        // A check that found the message in view changed nothing.
        if (check && !moved) return null;
        await ctx.runMutation(internal.discordBoard.saveBoardInternal, {
          sessionId,
          messageId: target.existing.messageId,
          lastBoard: target.json,
          newMessageId: moved,
        });
      } else if (result?.error === "gone") {
        await ctx.runMutation(internal.discordBoard.forgetBoardInternal, {
          sessionId,
          messageId: target.existing.messageId,
        });
      }
      return null;
    } finally {
      await ctx.runMutation(internal.discordBoard.releasePushInternal, { sessionId, token });
    }
  },
});

/** The queue message to look at, or null once this voice check, the session or the message is gone. */
export const watchTargetInternal = internalQuery({
  args: { sessionId: v.id("sessions"), syncToken: v.string() },
  returns: v.union(v.null(), v.object({ channelId: v.string(), messageId: v.string() })),
  handler: async (ctx, { sessionId, syncToken }) => {
    const session = await ctx.db.get(sessionId);
    if (session?.status !== "active" || session.voiceRoom?.syncToken !== syncToken) return null;
    const row = await boardRowOf(ctx, sessionId);
    if (!row?.channelId || !row.messageId || row.receiptAt) return null;
    return { channelId: row.channelId, messageId: row.messageId };
  },
});

/**
 * Looks whether the chat has buried the queue message, and has it moved to the
 * bottom when it has. Each voice sync starts one of these, which looks again
 * until the next sync is due: every 5 seconds while people write, every 10
 * while the chat is quiet. A look reads two rows here and one or two answers
 * from Discord; the queue is only built and sent when the message must move.
 */
export const watchChat = internalAction({
  args: { sessionId: v.id("sessions"), syncToken: v.string(), until: v.number() },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const { sessionId, syncToken, until } = args;
    const config = botConfig();
    if (!config) return null;
    const target = await ctx.runQuery(internal.discordBoard.watchTargetInternal, { sessionId, syncToken });
    if (!target) return null;
    let look: { move?: unknown; active?: unknown } | null;
    try {
      look = (await callBot(`${config.base}/api/bookjourney/voice-room/look`, config.secret, target)) as typeof look;
    } catch (error) {
      // An older bot can't answer a look: ask for the full check, once per voice sync.
      console.warn("[discord-board] look failed:", (error as Error).message);
      await ctx.scheduler.runAfter(0, internal.discordBoard.pushBoard, { sessionId, check: true });
      return null;
    }
    const move = look?.move === true;
    if (move) await ctx.scheduler.runAfter(0, internal.discordBoard.pushBoard, { sessionId, check: true });
    const wait = look?.active === true && !move ? LOOK_ACTIVE_MS : LOOK_QUIET_MS;
    if (Date.now() + wait < until) await ctx.scheduler.runAfter(wait, internal.discordBoard.watchChat, args);
    return null;
  },
});

/** Asks for the message to be moved, unless it is no longer the session's queue message. */
export const chatBuriedInternal = internalMutation({
  args: { sessionId: v.string(), messageId: v.string() },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const sessionId = ctx.db.normalizeId("sessions", args.sessionId);
    const session = sessionId ? await ctx.db.get(sessionId) : null;
    if (!sessionId || session?.status !== "active") return false;
    const row = await boardRowOf(ctx, sessionId);
    if (row?.messageId !== args.messageId || row.receiptAt) return false;
    await ctx.scheduler.runAfter(0, internal.discordBoard.pushBoard, { sessionId, check: true });
    return true;
  },
});

/**
 * POST /bot/queue/buried, called only by the Aura bot, the moment enough was
 * written under the queue message. The bot hears each message as it is sent, so
 * this is quicker than `watchChat`, which stays as the backup. The bot checks
 * the chat again before it moves anything.
 *
 * Body: { sessionId, messageId }
 * Answer: { live } (false: that message is no longer a running session's queue)
 */
export const discordQueueBuried = httpAction(async (ctx, request) => {
  if (!botAuthorized(request)) return new Response("unauthorized", { status: 401 });
  const body = (await request.json().catch(() => null)) as { sessionId?: unknown; messageId?: unknown } | null;
  const { sessionId, messageId } = body ?? {};
  if (typeof sessionId !== "string" || !/^[a-z0-9]{10,64}$/.test(sessionId) || typeof messageId !== "string" || !SNOWFLAKE.test(messageId)) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  const live = await ctx.runMutation(internal.discordBoard.chatBuriedInternal, { sessionId, messageId });
  return Response.json({ live }, { headers: { "cache-control": "no-store" } });
});

/**
 * The host's session page calls this when it opens, and again each minute while
 * no queue message is posted: if the host is in a Discord voice channel, the bot
 * posts the queue there. No button to press.
 */
export const ensureBoardServer = mutation({
  args: { sessionId: v.id("sessions") },
  returns: v.union(
    v.literal("posted"),
    v.literal("asked"),
    v.literal("waiting"),
    v.literal("no_discord"),
    v.literal("ended"),
  ),
  handler: async (ctx, { sessionId }) => {
    const viewer = await upsertViewerProfile(ctx);
    const session = await ctx.db.get(sessionId);
    if (!session || session.status !== "active") return "ended" as const;
    await assertHost(ctx, sessionId, viewer._id);
    if (!(await discordIdOfAuthUser(ctx, viewer.authUserId))) return "no_discord" as const;

    const now = Date.now();
    const row = await boardRowOf(ctx, sessionId);
    if (row?.messageId) return "posted" as const;
    if (now - session._creationTime < START_GRACE_MS) return "waiting" as const;
    const refused = row?.error === "disabled" || row?.error === "cannot_post" || row?.error === "no_message_id";
    if (row && now - row.triedAt < (refused ? RETRY_AFTER_REFUSAL_MS : RETRY_AFTER_MS)) return "waiting" as const;
    const last = session.voiceRoom;
    if (last?.status === "looking" && now - last.at < 15_000) return "waiting" as const;

    // Marked before the fill runs, so a second tab doesn't ask twice.
    if (row) await ctx.db.patch(row._id, { triedAt: now });
    else await ctx.db.insert("discordQueueBoards", { sessionId, triedAt: now });
    await ctx.scheduler.runAfter(0, internal.voiceRoom.fillFromVoiceRoom, { sessionId });
    return "asked" as const;
  },
});
