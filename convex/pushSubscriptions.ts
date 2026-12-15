import { v } from "convex/values";

import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { getViewerProfile, upsertViewerProfile } from "./lib/authProfile";

/**
 * The public half of the VAPID key pair that sends the push messages.
 * It is public by design. Reading it here means the browser always subscribes
 * with the same key the server signs with, and the site needs no extra
 * build-time variable for it.
 */
export const getVapidPublicKey = query({
  args: {},
  handler: async () => {
    const key = process.env.VAPID_PUBLIC_KEY?.trim();
    const ready = Boolean(key && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
    return ready ? key! : null;
  },
});

export const savePushSubscription = mutation({
  args: {
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await upsertViewerProfile(ctx);

    const existing = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_userId", (q) => q.eq("userId", viewer._id))
      .filter((q) => q.eq(q.field("endpoint"), args.endpoint))
      .unique();

    if (existing) {
      return existing._id;
    }

    return ctx.db.insert("pushSubscriptions", {
      userId: viewer._id,
      endpoint: args.endpoint,
      p256dh: args.p256dh,
      auth: args.auth,
    });
  },
});

export const deletePushSubscription = mutation({
  args: {
    endpoint: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await getViewerProfile(ctx);

    if (!viewer) {
      return null;
    }

    const existing = await ctx.db
      .query("pushSubscriptions")
      .withIndex("by_userId", (q) => q.eq("userId", viewer._id))
      .filter((q) => q.eq(q.field("endpoint"), args.endpoint))
      .unique();

    if (!existing) {
      return null;
    }

    await ctx.db.delete(existing._id);
    return existing._id;
  },
});

export const getSubscriptionsForUser = internalQuery({
  args: {
    userId: v.id("profiles"),
  },
  handler: async (ctx, args) => {
    return ctx.db
      .query("pushSubscriptions")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .collect();
  },
});

export const removeStaleSubscription = internalMutation({
  args: {
    endpoint: v.string(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("pushSubscriptions")
      .filter((q) => q.eq(q.field("endpoint"), args.endpoint))
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
    }
  },
});
