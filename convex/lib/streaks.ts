import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { hasPlus } from "./plus";

/**
 * Reading streaks. Reading groups meet on their own schedule, not every day,
 * so a streak counts sessions, not days: each session of the same group in a
 * row that someone read a turn in adds one, and a session of that group they
 * didn't read in ends it.
 *
 * A group is the reading room a session runs in, or for older sessions with
 * no room, the host who started it. Only sessions where somebody read count,
 * so a test session nobody read in doesn't break anyone's streak.
 */

/** A badge only shows from this many sessions in a row. */
export const STREAK_BADGE_MIN = 2;
/** One shield for every this many sessions in a row. */
export const SHIELD_EVERY = 5;
/** Shields someone can hold at once. */
export const MAX_SHIELDS = 2;
/** Shields a Book Journey Plus member can hold at once. */
export const PLUS_MAX_SHIELDS = 4;

/** How many shields this reader can hold: more with Plus. Extra shields above the cap go once Plus ends. */
export async function shieldCapFor(ctx: QueryCtx | MutationCtx, userId: Id<"profiles">): Promise<number> {
  return (await hasPlus(ctx, userId)) ? PLUS_MAX_SHIELDS : MAX_SHIELDS;
}

/** Sessions of the group someone missed since they last read, or null when they never read in it. */
function missedSince(row: Doc<"readingStreaks"> | null, groupSeq: number): number | null {
  if (!row) return null;
  return Math.max(0, groupSeq - row.lastSeq);
}

/** Whether the streak survives the sessions missed so far, using shields. */
function survives(row: Doc<"readingStreaks"> | null, groupSeq: number): boolean {
  const missed = missedSince(row, groupSeq);
  return missed !== null && missed <= (row?.shields ?? 0);
}

export type StreakView = { count: number; shields: number; best: number };

export function streakGroupOf(session: Doc<"sessions">): string {
  return session.roomId ? `room:${session.roomId}` : `host:${session.createdBy}`;
}

async function groupRow(ctx: QueryCtx | MutationCtx, group: string) {
  return ctx.db
    .query("streakGroups")
    .withIndex("by_group", (q) => q.eq("group", group))
    .unique();
}

async function streakRow(ctx: QueryCtx | MutationCtx, userId: Id<"profiles">, group: string) {
  return ctx.db
    .query("readingStreaks")
    .withIndex("by_userId_group", (q) => q.eq("userId", userId).eq("group", group))
    .unique();
}

/**
 * The streak as it stands while a session runs: the sessions in a row before
 * this one, plus this one once they have read a turn in it. Missed sessions
 * use shields; a streak with fewer shields than missed sessions counts from zero.
 */
export async function liveStreak(
  ctx: QueryCtx | MutationCtx,
  session: Doc<"sessions">,
  userId: Id<"profiles">,
  readThisSession: boolean,
): Promise<StreakView> {
  const group = streakGroupOf(session);
  const [groupState, row, cap] = await Promise.all([
    groupRow(ctx, group),
    streakRow(ctx, userId, group),
    shieldCapFor(ctx, userId),
  ]);
  const seq = groupState?.seq ?? 0;
  const alive = survives(row, seq);
  const missed = missedSince(row, seq) ?? 0;
  const before = alive ? row!.count : 0;
  const shields = alive ? Math.min(cap, (row!.shields ?? 0) - missed) : 0;
  const best = row?.best ?? 0;
  // A session that has ended was already counted.
  if (session.status !== "active" || !readThisSession) return { count: before, shields, best };
  const count = before + 1;
  return {
    count,
    shields: Math.min(cap, shields + (count % SHIELD_EVERY === 0 ? 1 : 0)),
    best: Math.max(best, count),
  };
}

/**
 * Counts an ended session: the group's session number goes up by one, and
 * everyone who read a turn in it adds one to their streak (or starts at one
 * when they missed the session before). Runs once, when the session ends.
 */
export async function countSessionForStreaks(
  ctx: MutationCtx,
  session: Doc<"sessions">,
  readers: Id<"profiles">[],
): Promise<void> {
  const unique = [...new Set(readers)];
  if (unique.length === 0) return;
  const group = streakGroupOf(session);
  const now = Date.now();
  const groupState = await groupRow(ctx, group);
  const previous = groupState?.seq ?? 0;
  const seq = previous + 1;
  if (groupState) {
    if (groupState.lastSessionId === session._id) return;
    await ctx.db.patch(groupState._id, { seq, lastSessionId: session._id, updatedAt: now });
  } else {
    await ctx.db.insert("streakGroups", { group, seq, lastSessionId: session._id, updatedAt: now });
  }
  for (const userId of unique) {
    const row = await streakRow(ctx, userId, group);
    const alive = survives(row, previous);
    const missed = missedSince(row, previous) ?? 0;
    const count = alive ? row!.count + 1 : 1;
    const kept = alive ? (row!.shields ?? 0) - missed : 0;
    const cap = await shieldCapFor(ctx, userId);
    const shields = Math.min(cap, kept + (count % SHIELD_EVERY === 0 ? 1 : 0));
    if (row) {
      await ctx.db.patch(row._id, { count, best: Math.max(row.best, count), shields, lastSeq: seq, updatedAt: now });
    } else {
      await ctx.db.insert("readingStreaks", { userId, group, count, best: count, shields, lastSeq: seq, updatedAt: now });
    }
  }
}

/** Removes someone's streaks, when their account is deleted. */
export async function deleteStreaksOf(ctx: MutationCtx, userId: Id<"profiles">): Promise<void> {
  const rows = await ctx.db
    .query("readingStreaks")
    .withIndex("by_userId_group", (q) => q.eq("userId", userId))
    .collect();
  for (const row of rows) await ctx.db.delete(row._id);
}
