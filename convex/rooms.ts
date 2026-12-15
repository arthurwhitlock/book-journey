import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import {
  getAuthUserIdFromIdentity,
  getProfileByAuthUserId,
  requireIdentity,
  upsertViewerProfile,
} from "./lib/authProfile";

const MAX_ROOMS = 30;
const MAX_NAME = 60;
const MAX_DESCRIPTION = 240;

function cleanName(value: string) {
  const name = value.trim().replace(/\s+/g, " ").slice(0, MAX_NAME);
  if (!name) throw new Error("The room needs a name.");
  return name;
}

async function getOwnedRoom(ctx: MutationCtx, roomId: Id<"rooms">) {
  const viewer = await upsertViewerProfile(ctx);
  const room = await ctx.db.get(roomId);
  if (!room || room.ownerId !== viewer._id) throw new Error("Room not found.");
  return room;
}

/** The viewer's rooms, newest first, each with its live session if there is one. */
export const listMyRoomsServer = query({
  args: {},
  handler: async (ctx) => {
    const identity = await requireIdentity(ctx);
    const viewer = await getProfileByAuthUserId(ctx, getAuthUserIdFromIdentity(identity));
    if (!viewer) return [];

    const rooms = await ctx.db
      .query("rooms")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", viewer._id))
      .order("desc")
      .take(MAX_ROOMS);

    return Promise.all(
      rooms.map(async (room) => {
        const live = await ctx.db
          .query("sessions")
          .withIndex("by_roomId_status", (q) => q.eq("roomId", room._id).eq("status", "active"))
          .first();
        return {
          _id: room._id,
          name: room.name,
          description: room.description ?? null,
          createdAt: room.createdAt,
          liveSessionId: live?._id ?? null,
          liveSessionTitle: live ? (live.title ?? live.bookTitle) : null,
        };
      }),
    );
  },
});

export const createRoomServer = mutation({
  args: { name: v.string(), description: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);
    const existing = await ctx.db
      .query("rooms")
      .withIndex("by_ownerId", (q) => q.eq("ownerId", viewer._id))
      .take(MAX_ROOMS);
    if (existing.length >= MAX_ROOMS) {
      throw new Error(`You can have up to ${MAX_ROOMS} rooms.`);
    }
    const now = Date.now();
    return ctx.db.insert("rooms", {
      ownerId: viewer._id,
      name: cleanName(args.name),
      description: args.description?.trim().slice(0, MAX_DESCRIPTION) || undefined,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const renameRoomServer = mutation({
  args: { roomId: v.id("rooms"), name: v.string() },
  handler: async (ctx, args) => {
    const room = await getOwnedRoom(ctx, args.roomId);
    await ctx.db.patch(room._id, { name: cleanName(args.name), updatedAt: Date.now() });
  },
});

/** Deletes the room only; its past sessions stay, without a room. */
export const deleteRoomServer = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const room = await getOwnedRoom(ctx, args.roomId);
    const live = await ctx.db
      .query("sessions")
      .withIndex("by_roomId_status", (q) => q.eq("roomId", room._id).eq("status", "active"))
      .first();
    if (live) throw new Error("End the live session in this room first.");

    const ended = await ctx.db
      .query("sessions")
      .withIndex("by_roomId_status", (q) => q.eq("roomId", room._id).eq("status", "ended"))
      .take(500);
    for (const session of ended) {
      await ctx.db.patch(session._id, { roomId: undefined });
    }
    await ctx.db.delete(room._id);
  },
});
