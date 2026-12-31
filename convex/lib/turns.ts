import type { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { scheduleBoardRefresh } from "./queueBoard";
import { markSessionActive } from "./sessionActivity";
import { inTurnOrder, nextInTurn } from "./turnOrder";

/** Everyone in the session's queue in turn order, those who are away or done included. */
export async function queueOf(ctx: QueryCtx | MutationCtx, sessionId: Id<"sessions">) {
  const queue = await ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_position", (q) => q.eq("sessionId", sessionId))
    .order("asc")
    .collect();
  return inTurnOrder(queue);
}

export async function queueItemOf(
  ctx: QueryCtx | MutationCtx,
  sessionId: Id<"sessions">,
  userId: Id<"profiles">,
) {
  return ctx.db
    .query("queueItems")
    .withIndex("by_sessionId_userId", (q) => q.eq("sessionId", sessionId).eq("userId", userId))
    .unique();
}

const positionAtEnd = (queue: readonly Doc<"queueItems">[]) =>
  Math.max(-1, ...queue.map((item) => item.position)) + 1;

/**
 * Every change to the queue ends here. One person reads (the next in turn when nobody
 * did), they stand first, and the stored places are the ones everybody sees. The turn
 * always goes to the top of the list, so nobody can be left standing above the reader.
 * Returns who starts reading because of the change, or null.
 */
export async function settleQueue(ctx: MutationCtx, sessionId: Id<"sessions">): Promise<Doc<"queueItems"> | null> {
  await scheduleBoardRefresh(ctx, sessionId);
  await markSessionActive(ctx, sessionId);
  const queue = await queueOf(ctx, sessionId);
  const reader = queue.find((item) => item.status === "reading") ?? nextInTurn(queue);
  const starts = reader !== null && reader.status !== "reading";
  const settled = inTurnOrder(
    queue.map((item) => {
      if (item._id === reader?._id) return { ...item, status: "reading" as const };
      return item.status === "reading" ? { ...item, status: "waiting" as const } : item;
    }),
  );
  const before = new Map(queue.map((item) => [item._id, item]));
  for (const [position, item] of settled.entries()) {
    const { status } = item;
    const old = before.get(item._id)!;
    if (old.position !== position || old.status !== status) await ctx.db.patch(item._id, { position, status });
  }
  return starts ? reader : null;
}

/**
 * Settles the queue after the reader's turn ended or they left, and tells the next reader.
 * With repeat on, a round that ran out starts again rather than leaving nobody reading.
 */
export async function passTurnOn(ctx: MutationCtx, session: Doc<"sessions">): Promise<Doc<"queueItems"> | null> {
  let next = await settleQueue(ctx, session._id);
  if (!next && session.isRepeatEnabled !== false) {
    const queue = await queueOf(ctx, session._id);
    const done = queue.filter((item) => item.status === "done");
    if (done.length > 0 && !queue.some((item) => item.status === "reading")) {
      for (const item of done) await ctx.db.patch(item._id, { status: "waiting" });
      next = await settleQueue(ctx, session._id);
    }
  }
  if (next) {
    await ctx.scheduler.runAfter(0, internal.pushNotificationsAction.sendTurnNotification, {
      userId: next.userId,
      bookTitle: session.bookTitle,
      sessionId: session._id,
    });
  }
  return next;
}

/**
 * Ends someone's turn: they go to the end of the queue. With repeat on they wait there for
 * their next turn, so nobody (the host included) drops out of the list after reading.
 * Without repeat, their turn is done for the session.
 */
export async function endTurnOf(
  ctx: MutationCtx,
  session: Doc<"sessions">,
  item: Doc<"queueItems">,
  extra: Partial<Pick<Doc<"queueItems">, "turnsRead" | "paragraphsRead" | "isSkipped" | "skipReason">> = {},
) {
  const queue = await queueOf(ctx, session._id);
  await ctx.db.patch(item._id, {
    ...extra,
    status: session.isRepeatEnabled === false ? "done" : "waiting",
    position: positionAtEnd(queue),
  });
}

/**
 * Puts someone in the queue, whichever way they join: the site, the bot, or the host. One
 * person has one place, also when they press both at the same moment.
 *
 * - New, back after leaving, or done with their turn: the end of the queue.
 * - In the queue already, also when only away for a moment or sitting out: they keep
 *   their place and are in turn again.
 */
export async function enterQueue(
  ctx: MutationCtx,
  sessionId: Id<"sessions">,
  userId: Id<"profiles">,
  { via, inVoice = false }: { via?: "website" | "discord"; inVoice?: boolean },
): Promise<{ item: Doc<"queueItems">; wasIn: boolean }> {
  const now = Date.now();
  const existing = await queueItemOf(ctx, sessionId, userId);
  const holdsPlace = existing !== null && existing.status !== "done" && !existing.leftAt;
  const wasIn = holdsPlace && !existing.awaySince && !existing.isSkipped;
  const isBack = existing !== null && (!holdsPlace || Boolean(existing.awaySince));
  const here = {
    isSkipped: false,
    skipReason: undefined,
    awaySince: undefined,
    leftAt: undefined,
    ...(inVoice ? { inVoiceAt: now } : {}),
    // A fresh join time gives them the same couple of minutes to come into the voice channel.
    ...(isBack ? { joinedAt: now, ...(inVoice ? {} : { inVoiceAt: undefined }) } : {}),
  };
  let id = existing?._id;
  if (id && holdsPlace) {
    if (!wasIn || inVoice) await ctx.db.patch(id, here);
  } else {
    const place = { ...here, position: positionAtEnd(await queueOf(ctx, sessionId)), status: "waiting" as const };
    if (id) await ctx.db.patch(id, { ...place, joinedVia: via });
    else id = await ctx.db.insert("queueItems", { sessionId, userId, joinedAt: now, ...place, joinedVia: via });
  }
  await settleQueue(ctx, sessionId);
  const item = await ctx.db.get(id);
  if (!item) throw new Error("Failed to create queue entry.");
  return { item, wasIn };
}
