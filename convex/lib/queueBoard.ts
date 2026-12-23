import { v, type Infer } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getProfileDisplayName } from "./authProfile";
import { siteUrl } from "./auraBot";
import { discordIdOfAuthUser } from "./voiceGuests";
import { sessionLookOf } from "./sessionLook";
import { hasPlus } from "./plus";
import { liveStreak, STREAK_BADGE_MIN } from "./streaks";
import { inTurnOrder } from "./turnOrder";

/**
 * The live queue that the Aura bot keeps in a Discord voice channel's chat.
 *
 * One message per session, posted when the host's session starts or the host
 * opens the session page while in a voice channel. Each change to the queue,
 * from the site or from Discord, edits that message, so it always lists who is
 * reading, who waits, and who is in the room but not in the queue.
 */

const MAX_NAMES = 50;

/** How long the thank-you message stays in the voice channel before the receipt replaces it. */
export const RECEIPT_AFTER_MS = 2 * 60_000;
// A short pause only gathers changes that land together (one click can run two
// mutations); the message used to wait a full second after every change.
const REFRESH_DELAY_MS = 150;

export const queueBoardValidator = v.object({
  bookTitle: v.string(),
  sessionUrl: v.string(),
  ended: v.boolean(),
  // A Plus host's look for the session: the Discord message's color and the room's name.
  accent: v.optional(v.string()),
  lookName: v.optional(v.string()),
  entries: v.array(
    v.object({
      name: v.string(),
      // Shown as a Discord mention when the reader has a Discord account.
      discordId: v.optional(v.string()),
      // Where they joined: "(from website)" is shown for the site.
      via: v.optional(v.union(v.literal("website"), v.literal("discord"), v.literal("voice"))),
      reading: v.boolean(),
      skipping: v.boolean(),
      // Sessions of this reading group in a row they read in, from STREAK_BADGE_MIN up.
      streak: v.optional(v.number()),
      // A Book Journey Plus member, shown with a ✦ mark.
      plus: v.optional(v.boolean()),
    }),
  ),
  // People in the voice channel who aren't in the queue.
  notInQueue: v.array(v.object({ name: v.string(), discordId: v.optional(v.string()) })),
  // Once the session has ended: who read and what they earned, for the thank-you
  // message and the receipt in the server's log channel.
  credits: v.optional(
    v.object({
      host: v.object({ name: v.string(), discordId: v.optional(v.string()) }),
      readers: v.array(
        v.object({
          name: v.string(),
          discordId: v.optional(v.string()),
          turns: v.number(),
          // One point per paragraph (EPUB) or page (PDF) read in a finished turn.
          points: v.number(),
        }),
      ),
      totalPoints: v.number(),
      unit: v.union(v.literal("paragraph"), v.literal("page")),
      startedAt: v.number(),
      endedAt: v.number(),
    }),
  ),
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
  const look = await sessionLookOf(ctx, session);
  const base = {
    bookTitle: session.bookTitle,
    sessionUrl: `${siteUrl()}/s/${session._id}`,
    ended,
    ...(look ? { accent: look.accent, lookName: look.name } : {}),
  };
  if (ended) return { ...base, entries: [], notInQueue: [], credits: await creditsOf(ctx, session) };

  const queue = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", session._id))
    .order("asc")
    .collect();
  const ordered = inTurnOrder(queue)
    .filter((item) => item.status !== "done" && !item.awaySince && !item.leftAt)
    .slice(0, MAX_NAMES);

  const entries: QueueBoard["entries"] = [];
  for (const item of ordered) {
    const profile = await ctx.db.get(item.userId);
    const streak = await liveStreak(ctx, session, item.userId, (item.turnsRead ?? 0) > 0);
    entries.push({
      name: nameOf(profile),
      discordId: await discordIdOf(ctx, profile),
      via: item.joinedVia ?? (profile?.discordGuest ? "discord" : undefined),
      reading: item.status === "reading",
      skipping: Boolean(item.isSkipped),
      ...(streak.count >= STREAK_BADGE_MIN ? { streak: streak.count } : {}),
      ...((await hasPlus(ctx, item.userId)) ? { plus: true } : {}),
    });
  }

  const notInQueue = (await voicePeopleNotInQueue(ctx, session, queue)).map(({ name, discordId }) => ({ name, discordId }));
  return { ...base, entries, notInQueue: notInQueue.slice(0, MAX_NAMES) };
}

/**
 * People in the voice channel who aren't in the queue: they haven't joined it,
 * or they left it and stayed in the channel. The host is never listed.
 */
export async function voicePeopleNotInQueue(
  ctx: QueryCtx | MutationCtx,
  session: Doc<"sessions">,
  queue: Doc<"queueItems">[],
): Promise<{ name: string; discordId?: string; avatarUrl?: string }[]> {
  const guests = await ctx.db
    .query("sessionVoiceGuests")
    .withIndex("by_sessionId", (q) => q.eq("sessionId", session._id))
    .collect();
  const queued = new Set<string>();
  const left: { name: string; discordId?: string }[] = [];
  for (const item of queue) {
    // Someone who left counts only while they are still in the channel.
    if (item.leftAt && (!item.inVoiceAt || item.userId === session.createdBy)) continue;
    const profile = await ctx.db.get(item.userId);
    const discordId = await discordIdOf(ctx, profile);
    if (item.leftAt) left.push({ name: nameOf(profile), discordId });
    else if (discordId) queued.add(discordId);
  }
  const people = guests
    .filter((guest) => !queued.has(guest.discordUserId))
    .map((guest) => ({
      name: guest.name.trim().slice(0, 80) || "Discord member",
      discordId: guest.discordUserId,
      avatarUrl: guest.avatarUrl,
    }));
  const listed = new Set(people.map((person) => person.discordId));
  return [...people, ...left.filter((person) => !person.discordId || !listed.has(person.discordId))];
}

/** Everyone who joined the queue, with what they read, most first. */
async function creditsOf(ctx: QueryCtx | MutationCtx, session: Doc<"sessions">): Promise<QueueBoard["credits"]> {
  const queue = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", session._id))
    .order("asc")
    .collect();
  const readers: NonNullable<QueueBoard["credits"]>["readers"] = [];
  for (const item of queue) {
    const profile = await ctx.db.get(item.userId);
    readers.push({
      name: nameOf(profile),
      discordId: await discordIdOf(ctx, profile),
      turns: item.turnsRead ?? 0,
      points: item.paragraphsRead ?? 0,
    });
  }
  readers.sort((a, b) => b.points - a.points || b.turns - a.turns);
  const host = await ctx.db.get(session.createdBy);
  return {
    host: { name: nameOf(host), discordId: await discordIdOf(ctx, host) },
    readers: readers.slice(0, MAX_NAMES),
    totalPoints: readers.reduce((sum, reader) => sum + reader.points, 0),
    unit: session.sharedBook?.format === "pdf" ? "page" : "paragraph",
    startedAt: session.createdAt,
    endedAt: session.endedAt ?? Date.now(),
  };
}

export type BoardNews = {
  welcome: { name: string; discordId?: string }[];
  pingReader: boolean;
};

const MAX_WELCOME = 5;
const personKey = (person: { name: string; discordId?: string }) => person.discordId ?? `name:${person.name}`;

/**
 * What changed since the message last showed: people who are new to the room or
 * the queue (greeted by name) and whether the turn moved to someone else (they
 * get a ping). Either posts the message again at the bottom of the chat.
 */
export function boardNews(lastJson: string | null, board: QueueBoard): BoardNews {
  const none: BoardNews = { welcome: [], pingReader: false };
  if (board.ended || !lastJson) return none;
  let last: QueueBoard;
  try {
    last = JSON.parse(lastJson) as QueueBoard;
  } catch {
    return none;
  }
  if (!Array.isArray(last?.entries) || !Array.isArray(last?.notInQueue)) return none;
  const before = new Set([...last.entries, ...last.notInQueue].map(personKey));
  const welcome: BoardNews["welcome"] = [];
  for (const person of [...board.entries, ...board.notInQueue]) {
    const key = personKey(person);
    if (before.has(key)) continue;
    before.add(key);
    welcome.push(person.discordId ? { name: person.name, discordId: person.discordId } : { name: person.name });
  }
  const readerNow = board.entries.find((entry) => entry.reading);
  const readerBefore = last.entries.find((entry) => entry.reading);
  return {
    welcome: welcome.slice(0, MAX_WELCOME),
    pingReader: Boolean(readerNow && (!readerBefore || personKey(readerNow) !== personKey(readerBefore))),
  };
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
