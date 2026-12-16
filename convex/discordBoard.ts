import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation } from "./_generated/server";
import { upsertViewerProfile } from "./lib/authProfile";
import { botConfig, callBot } from "./lib/auraBot";
import { assertHost } from "./lib/permissions";
import { boardRowOf, buildBoard, queueBoardValidator } from "./lib/queueBoard";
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
    }),
  ),
  handler: async (ctx, args) => {
    const sessionId = ctx.db.normalizeId("sessions", args.sessionId);
    if (!sessionId) return null;
    const session = await ctx.db.get(sessionId);
    if (!session) return null;
    const board = await buildBoard(ctx, session);
    const row = await boardRowOf(ctx, sessionId);
    return {
      board,
      json: JSON.stringify(board),
      existing: row?.channelId && row.messageId ? { channelId: row.channelId, messageId: row.messageId } : null,
      lastBoard: row?.lastBoard ?? null,
      receiptAt: row?.receiptAt ?? null,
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
    return null;
  },
});

/** After an edit: remembers what the message shows, and edits again if the queue moved meanwhile. */
export const saveBoardInternal = internalMutation({
  args: { sessionId: v.id("sessions"), messageId: v.string(), lastBoard: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await boardRowOf(ctx, args.sessionId);
    if (!row || row.messageId !== args.messageId) return null;
    await ctx.db.patch(row._id, { lastBoard: args.lastBoard });
    const session = await ctx.db.get(args.sessionId);
    if (session && JSON.stringify(await buildBoard(ctx, session)) !== args.lastBoard) {
      await ctx.scheduler.runAfter(1_000, internal.discordBoard.pushBoard, { sessionId: args.sessionId });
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

/** Edits the Discord message to show the queue as it is now. */
export const pushBoard = internalAction({
  args: { sessionId: v.id("sessions") },
  returns: v.null(),
  handler: async (ctx, { sessionId }): Promise<null> => {
    const config = botConfig();
    if (!config) return null;
    const target = await ctx.runQuery(internal.discordBoard.boardInternal, { sessionId });
    if (!target?.existing || target.json === target.lastBoard) return null;
    let answer: unknown;
    try {
      answer = await callBot(`${config.base}/api/bookjourney/voice-room/board`, config.secret, {
        ...target.existing,
        board: target.board,
      });
    } catch (error) {
      console.warn("[discord-board] edit failed:", (error as Error).message);
      return null;
    }
    const result = answer as { ok?: unknown; error?: unknown } | null;
    if (result?.ok === true) {
      await ctx.runMutation(internal.discordBoard.saveBoardInternal, {
        sessionId,
        messageId: target.existing.messageId,
        lastBoard: target.json,
      });
    } else if (result?.error === "gone") {
      await ctx.runMutation(internal.discordBoard.forgetBoardInternal, {
        sessionId,
        messageId: target.existing.messageId,
      });
    }
    return null;
  },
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
