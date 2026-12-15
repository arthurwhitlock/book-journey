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
 * Env (Convex): AURA_BOT_SECRET (same value as BOOKJOURNEY_BOT_SECRET on the
 * Aura site). Optional: AURA_BOT_URL (default https://aurafocus.life). The
 * session link in the Discord note uses SITE_URL. Without the secret nothing
 * is asked and sessions start as before.
 */

const MAX_MEMBERS = 50;
const SNOWFLAKE = /^\d{17,20}$/;

type VoiceMember = { discordUserId: string; name: string; avatarUrl?: string };
type Lookup =
  | { status: "ok"; room: { members: VoiceMember[] } }
  | { status: "not_in_voice" }
  | { status: "unavailable" };

function botConfig() {
  const secret = process.env.AURA_BOT_SECRET?.trim();
  if (!secret) return null;
  const base = (process.env.AURA_BOT_URL?.trim() || "https://aurafocus.life").replace(/\/+$/, "");
  const site = (process.env.SITE_URL?.trim() || "https://bookreading.space").replace(/\/+$/, "");
  return { secret, base, site };
}

/** Checks the bot's answer; anything off counts as "unavailable". */
export function parseLookup(body: unknown): Lookup {
  if (!body || typeof body !== "object") return { status: "unavailable" };
  const b = body as { status?: unknown; room?: { members?: unknown } };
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
  return { status: "ok", room: { members } };
}

async function callBot(path: string, secret: string, body: unknown): Promise<unknown> {
  const response = await fetch(path, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Aura bot answered ${response.status}`);
  return response.json();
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

async function appendToQueue(ctx: MutationCtx, sessionId: Id<"sessions">, userId: Id<"profiles">) {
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
  });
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
  },
  returns: v.object({ added: v.array(v.string()), notOnBookJourney: v.array(v.string()) }),
  handler: async (ctx, { sessionId, members }) => {
    const session = await ctx.db.get(sessionId);
    if (!session || session.status !== "active") return { added: [], notOnBookJourney: [] };

    const added: string[] = [];
    const notOnBookJourney: string[] = [];
    for (const member of members.slice(0, MAX_MEMBERS)) {
      const account = await ctx.db
        .query("authAccounts")
        .withIndex("providerAndAccountId", (q) =>
          q.eq("provider", "discord").eq("providerAccountId", member.discordUserId),
        )
        .unique();
      const profile = account ? await getProfileByAuthUserId(ctx, account.userId) : null;

      if (profile) {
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
        }
        await appendToQueue(ctx, sessionId, profile._id);
        added.push(member.discordUserId);
        continue;
      }

      const guest = await ctx.db
        .query("sessionVoiceGuests")
        .withIndex("by_sessionId_discordUserId", (q) =>
          q.eq("sessionId", sessionId).eq("discordUserId", member.discordUserId),
        )
        .first();
      if (guest) {
        await ctx.db.patch(guest._id, { name: member.name, avatarUrl: member.avatarUrl });
      } else {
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

    await ctx.db.patch(sessionId, {
      voiceRoom: {
        status: "added",
        added: added.length,
        notOnBookJourney: notOnBookJourney.length,
        at: Date.now(),
      },
    });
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

    const result = await ctx.runMutation(internal.voiceRoom.applyVoiceRoomInternal, {
      sessionId,
      members: lookup.room.members,
    });
    if (result.added.length === 0 && result.notOnBookJourney.length === 0) return null;

    try {
      await callBot(`${config.base}/api/bookjourney/voice-room/announce`, config.secret, {
        discordUserId: host.discordUserId,
        bookTitle: host.bookTitle,
        sessionUrl: `${config.site}/s/${sessionId}`,
        added: result.added,
        notOnBookJourney: result.notOnBookJourney,
      });
    } catch (error) {
      // The queue is filled either way; only the note in Discord is missing.
      console.warn("[voice-room] announce failed:", (error as Error).message);
    }
    return null;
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
    return {
      hostHasDiscord,
      status: session.voiceRoom ?? null,
      guests: guests.map((guest) => ({ name: guest.name, avatarUrl: guest.avatarUrl ?? null })),
    };
  },
});
