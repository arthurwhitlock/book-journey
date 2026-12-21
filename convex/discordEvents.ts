import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction, internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { getAuthUserIdFromIdentity } from "./lib/authProfile";
import { botConfig, callBot } from "./lib/auraBot";

/**
 * Discord events about reading, suggested as sessions to whoever created them.
 *
 * Every 15 minutes the Aura bot is asked for the upcoming events whose name
 * sounds like reading ("Book club: Dune"), in servers where BookJourney is on
 * and the server didn't turn suggestions off. Each event shows only to its
 * creator, once they are signed in with that Discord account, under My
 * sessions, with one press to open a session for it (name and description
 * filled in). Creators who already have a BookJourney account also get one
 * direct message from the bot per event; it has a button to stop these.
 * Nobody else is messaged.
 */

const SNOWFLAKE = /^\d{17,20}$/;
/** An event stays on the list until it has been running this long, or ended. */
const SHOW_AFTER_START_MS = 3 * 60 * 60 * 1000;

const eventValidator = v.object({
  guildId: v.string(),
  guildName: v.string(),
  eventId: v.string(),
  name: v.string(),
  description: v.union(v.null(), v.string()),
  startsAt: v.number(),
  endsAt: v.union(v.null(), v.number()),
  creatorId: v.string(),
  interested: v.number(),
});

type ScannedEvent = {
  guildId: string;
  guildName: string;
  eventId: string;
  name: string;
  description: string | null;
  startsAt: number;
  endsAt: number | null;
  creatorId: string;
  interested: number;
};

/** The bot's answer, kept to what it should hold. */
function parseScan(body: unknown): { events: ScannedEvent[]; scannedGuildIds: string[] } | null {
  const b = body as { ok?: unknown; events?: unknown; scannedGuildIds?: unknown } | null;
  if (!b || b.ok !== true || !Array.isArray(b.events) || !Array.isArray(b.scannedGuildIds)) return null;
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
  const events: ScannedEvent[] = [];
  for (const raw of b.events.slice(0, 500) as Record<string, unknown>[]) {
    const ids = [raw.guildId, raw.eventId, raw.creatorId];
    if (!ids.every((id) => typeof id === "string" && SNOWFLAKE.test(id))) continue;
    if (typeof raw.startsAt !== "number" || !Number.isFinite(raw.startsAt) || !text(raw.name, 100)) continue;
    events.push({
      guildId: raw.guildId as string,
      guildName: text(raw.guildName, 100),
      eventId: raw.eventId as string,
      name: text(raw.name, 100),
      description: text(raw.description, 500) || null,
      startsAt: raw.startsAt,
      endsAt: typeof raw.endsAt === "number" && Number.isFinite(raw.endsAt) ? raw.endsAt : null,
      creatorId: raw.creatorId as string,
      interested: typeof raw.interested === "number" ? Math.max(0, Math.round(raw.interested)) : 0,
    });
  }
  const scannedGuildIds = (b.scannedGuildIds as unknown[]).filter(
    (id): id is string => typeof id === "string" && SNOWFLAKE.test(id),
  );
  return { events, scannedGuildIds };
}

/** The cron: asks the bot for reading events, saves them and suggests the new ones to their creators. */
export const scan = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx): Promise<null> => {
    const config = botConfig();
    if (!config) return null;
    let found;
    try {
      found = parseScan(await callBot(`${config.base}/api/bookjourney/events`, config.secret, {}));
    } catch (error) {
      console.warn("[discord-events] scan failed:", (error as Error).message);
      return null;
    }
    if (!found) return null;
    const toOffer = await ctx.runMutation(internal.discordEvents.saveScanInternal, {
      events: found.events,
      scannedGuildIds: found.scannedGuildIds,
      now: Date.now(),
    });
    for (const event of toOffer) {
      try {
        await callBot(`${config.base}/api/bookjourney/events/offer`, config.secret, {
          guildId: event.guildId,
          eventId: event.eventId,
          creatorId: event.creatorId,
        });
      } catch (error) {
        console.warn("[discord-events] offer failed:", (error as Error).message);
      }
    }
    return null;
  },
});

/**
 * Saves a scan. Events of servers that answered but no longer list them are
 * dropped, unless a session was opened for them. Returns the new events whose
 * creators have a BookJourney account, to be sent their one message.
 */
export const saveScanInternal = internalMutation({
  args: { events: v.array(eventValidator), scannedGuildIds: v.array(v.string()), now: v.number() },
  returns: v.array(v.object({ guildId: v.string(), eventId: v.string(), creatorId: v.string() })),
  handler: async (ctx, { events, scannedGuildIds, now }) => {
    const toOffer: { guildId: string; eventId: string; creatorId: string }[] = [];
    for (const event of events) {
      const existing = await ctx.db
        .query("discordEvents")
        .withIndex("by_eventId", (q) => q.eq("eventId", event.eventId))
        .unique();
      const fields = {
        guildId: event.guildId,
        guildName: event.guildName,
        eventId: event.eventId,
        name: event.name,
        description: event.description ?? undefined,
        startsAt: event.startsAt,
        endsAt: event.endsAt ?? undefined,
        creatorDiscordId: event.creatorId,
        interested: event.interested,
        seenAt: now,
      };
      if (existing) {
        await ctx.db.patch(existing._id, fields);
        continue;
      }
      // Only creators who already use BookJourney get a message; the rest see it when they sign in.
      const account = await ctx.db
        .query("authAccounts")
        .withIndex("providerAndAccountId", (q) => q.eq("provider", "discord").eq("providerAccountId", event.creatorId))
        .first();
      const offer = Boolean(account) && event.startsAt > now;
      await ctx.db.insert("discordEvents", { ...fields, offeredAt: offer ? now : undefined });
      if (offer) toOffer.push({ guildId: event.guildId, eventId: event.eventId, creatorId: event.creatorId });
    }
    for (const guildId of scannedGuildIds) {
      const rows = await ctx.db.query("discordEvents").withIndex("by_guildId", (q) => q.eq("guildId", guildId)).take(200);
      for (const row of rows) {
        if (row.seenAt < now && !row.sessionId) await ctx.db.delete(row._id);
      }
    }
    return toOffer.slice(0, 50);
  },
});

async function viewerDiscordId(ctx: QueryCtx): Promise<string | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  const authUserId = getAuthUserIdFromIdentity(identity);
  const account = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", authUserId).eq("provider", "discord"))
    .first();
  return account?.providerAccountId ?? null;
}

const listedEvent = (row: Doc<"discordEvents">) => ({
  id: row._id,
  guildName: row.guildName,
  name: row.name,
  description: row.description ?? null,
  startsAt: row.startsAt,
  interested: row.interested,
});

/** The viewer's own upcoming reading events in Discord that have no session yet. */
export const listMineServer = query({
  args: {},
  returns: v.array(
    v.object({
      id: v.id("discordEvents"),
      guildName: v.string(),
      name: v.string(),
      description: v.union(v.null(), v.string()),
      startsAt: v.number(),
      interested: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const discordId = await viewerDiscordId(ctx);
    if (!discordId) return [];
    const now = Date.now();
    const rows = await ctx.db
      .query("discordEvents")
      .withIndex("by_creatorDiscordId", (q) => q.eq("creatorDiscordId", discordId))
      .take(50);
    return rows
      .filter((row) => !row.sessionId && !row.dismissedAt && row.startsAt > now - SHOW_AFTER_START_MS && (row.endsAt ?? Infinity) > now)
      .sort((a, b) => a.startsAt - b.startsAt)
      .slice(0, 10)
      .map(listedEvent);
  },
});

/** Hides one of the viewer's events from their list. */
export const dismissServer = mutation({
  args: { id: v.id("discordEvents") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (!row || row.creatorDiscordId !== (await viewerDiscordId(ctx))) return null;
    await ctx.db.patch(id, { dismissedAt: Date.now() });
    return null;
  },
});

/** Drops events that started more than a week ago, a batch a day. */
export const cleanupInternal = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const rows = await ctx.db.query("discordEvents").take(500);
    for (const row of rows) {
      if (row.startsAt < cutoff) await ctx.db.delete(row._id);
    }
    return null;
  },
});

/** For createSessionServer: the event, when the viewer created it. */
export async function ownEventFor(ctx: QueryCtx, id: Doc<"discordEvents">["_id"]): Promise<Doc<"discordEvents"> | null> {
  const row = await ctx.db.get(id);
  if (!row) return null;
  return row.creatorDiscordId === (await viewerDiscordId(ctx)) ? row : null;
}

