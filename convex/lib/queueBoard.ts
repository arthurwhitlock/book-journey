import { v, type Infer } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getProfileDisplayName } from "./authProfile";
import { siteUrl } from "./auraBot";
import { discordIdOfAuthUser } from "./voiceGuests";

/**
 * The live queue that the Aura bot keeps in a Discord voice channel's chat.
 *
 * One message per session, posted when the host's session starts or the host
 * opens the session page while in a voice channel. Each change to the queue,
 * from the site or from Discord, edits that message, so it always lists who is
 * reading, who waits, and who is in the room but not in the queue.
 */

const MAX_NAMES = 50;
const REFRESH_DELAY_MS = 1_000;

export const queueBoardValidator = v.object({
  bookTitle: v.string(),
  sessionUrl: v.string(),
  ended: v.boolean(),
  entries: v.array(
    v.object({
      name: v.string(),
      // Shown as a Discord mention when the reader has a Discord account.
      discordId: v.optional(v.string()),
      // Where they joined: "(from website)" is shown for the site.
      via: v.optional(v.union(v.literal("website"), v.literal("discord"), v.literal("voice"))),
      reading: v.boolean(),
      skipping: v.boolean(),
    }),
  ),
  // People in the voice channel who aren't in the queue.
  notInQueue: v.array(v.object({ name: v.string(), discordId: v.optional(v.string()) })),
});

export type QueueBoard = Infer<typeof queueBoardValidator>;

const nameOf = (profile: Doc<"profiles"> | null) =>
  (getProfileDisplayName(profile) ?? "Reader").trim().slice(0, 80) || "Reader";

async function discordIdOf(ctx: QueryCtx | MutationCtx, profile: Doc<"profiles"> | null) {
  if (!profile) return undefined;
  return (await discordIdOfAuthUser(ctx, profile.authUserId)) ?? undefined;
}

/** What the Discord message shows now. */
export async function buildBoard(ctx: QueryCtx | MutationCtx, session: Doc<"sessions">): Promise<QueueBoard> {
  const ended = session.status !== "active";
  const base = {
    bookTitle: session.bookTitle,
    sessionUrl: `${siteUrl()}/s/${session._id}`,
    ended,
  };
  if (ended) return { ...base, entries: [], notInQueue: [] };

  const queue = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", session._id))
    .order("asc")
    .collect();
  const open = queue.filter(
    (item) => (item.status === "reading" || item.status === "waiting") && !item.awaySince && !item.leftAt,
  );
  const ordered = [
    ...open.filter((item) => item.status === "reading"),
    ...open.filter((item) => item.status !== "reading"),
  ].slice(0, MAX_NAMES);

  const entries: QueueBoard["entries"] = [];
  for (const item of ordered) {
    const profile = await ctx.db.get(item.userId);
    entries.push({
      name: nameOf(profile),
      discordId: await discordIdOf(ctx, profile),
      via: item.joinedVia ?? (profile?.discordGuest ? "discord" : undefined),
      reading: item.status === "reading",
      skipping: Boolean(item.isSkipped),
    });
  }

  // In the room but not queued: voice guests without an account, and people who
  // pressed Leave the queue but are still in the channel.
  const notInQueue: QueueBoard["notInQueue"] = [];
  const guests = await ctx.db
    .query("sessionVoiceGuests")
    .withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
    .collect();
  for (const guest of guests) {
    notInQueue.push({ name: guest.name.trim().slice(0, 80) || "Discord member", discordId: guest.discordUserId });
  }
  for (const item of queue) {
    if (item.leftAt && item.inVoiceAt && item.userId !== session.createdBy) {
      const profile = await ctx.db.get(item.userId);
      notInQueue.push({ name: nameOf(profile), discordId: await discordIdOf(ctx, profile) });
    }
  }
  return { ...base, entries, notInQueue: notInQueue.slice(0, MAX_NAMES) };
}

export async function boardRowOf(ctx: QueryCtx | MutationCtx, sessionId: Id<"sessions">) {
  return ctx.db
    .query("discordQueueBoards")
    .withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
    .unique();
}

// One refresh per mutation is enough, however many steps changed the queue.
const scheduledIn = new WeakMap<object, Set<string>>();

/** Asks for the Discord message to be brought up to date, when the session has one. */
export async function scheduleBoardRefresh(ctx: MutationCtx, sessionId: Id<"sessions">) {
  let done = scheduledIn.get(ctx.db);
  if (!done) {
    done = new Set();
    scheduledIn.set(ctx.db, done);
  }
  if (done.has(sessionId)) return;
  done.add(sessionId);
  const row = await boardRowOf(ctx, sessionId);
  if (!row?.messageId) return;
  await ctx.scheduler.runAfter(REFRESH_DELAY_MS, internal.discordBoard.pushBoard, { sessionId });
}
