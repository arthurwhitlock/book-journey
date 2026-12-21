import { v } from "convex/values";

import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  action,
  httpAction,
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { getAuthUserIdFromIdentity, getProfileByAuthUserId } from "./lib/authProfile";
import {
  membershipIsActive,
  plusEntitlementId,
  plusMembershipOf,
  plusStateFromSubscriber,
  type PlusState,
  type RevenueCatSubscriberResponse,
} from "./lib/plus";
import { isGuestOnlyAuthUser } from "./users";

/**
 * Book Journey Plus, the optional subscription (see lib/plus.ts).
 *
 * The browser buys with RevenueCat's Web SDK, using the profile id as the
 * RevenueCat app user id. RevenueCat then tells us through a webhook, and the
 * Plus page can ask for a refresh straight after a purchase. Either way the
 * answer is read from RevenueCat's own API with the secret key, never taken
 * from what the browser or the webhook body says.
 *
 * Convex environment variables:
 * - REVENUECAT_SECRET_API_KEY: a RevenueCat v1 secret API key.
 * - REVENUECAT_WEBHOOK_AUTH: the exact Authorization header value set on the RevenueCat webhook.
 * - REVENUECAT_ENTITLEMENT_ID (optional): the entitlement that unlocks Plus, "plus" by default.
 * - REVENUECAT_ALLOW_SANDBOX (optional): "true" lets test purchases unlock Plus (for a dev deployment).
 */

const REVENUECAT_API = "https://api.revenuecat.com/v1";
/** A refresh from the Plus page asks RevenueCat at most this often per account. */
const REFRESH_COOLDOWN_MS = 10_000;

function sandboxAllowed() {
  return process.env.REVENUECAT_ALLOW_SANDBOX?.trim().toLowerCase() === "true";
}

async function fetchPlusState(appUserId: string): Promise<PlusState> {
  const secret = process.env.REVENUECAT_SECRET_API_KEY?.trim();
  if (!secret) throw new Error("Plus is not set up yet.");
  const response = await fetch(`${REVENUECAT_API}/subscribers/${encodeURIComponent(appUserId)}`, {
    headers: { Authorization: `Bearer ${secret}`, Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`RevenueCat answered ${response.status}.`);
  }
  const body = (await response.json()) as RevenueCatSubscriberResponse;
  return plusStateFromSubscriber(body, plusEntitlementId(), { allowSandbox: sandboxAllowed() });
}

/** What the Plus page and settings need to know about the signed-in account. */
export const getMyPlus = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const authUserId = getAuthUserIdFromIdentity(identity);
    const profile = await getProfileByAuthUserId(ctx, authUserId);
    if (!profile) return null;
    const guest =
      profile.isGuest === true ||
      profile.discordGuest === true ||
      (await isGuestOnlyAuthUser(ctx, authUserId));
    const row = await plusMembershipOf(ctx, profile._id);
    return {
      profileId: profile._id,
      // Guest accounts are deleted after 14 quiet days, so they can't subscribe.
      canSubscribe: !guest,
      active: membershipIsActive(row),
      expiresAt: row?.expiresAt ?? null,
      checkedAt: row?.checkedAt ?? null,
    };
  },
});

export const profileForRefreshInternal = internalQuery({
  args: { authUserId: v.id("users") },
  handler: async (ctx, { authUserId }) => {
    const profile = await getProfileByAuthUserId(ctx, authUserId);
    if (!profile) return null;
    const guest =
      profile.isGuest === true ||
      profile.discordGuest === true ||
      (await isGuestOnlyAuthUser(ctx, authUserId));
    const row = await plusMembershipOf(ctx, profile._id);
    return { profileId: profile._id, guest, checkedAt: row?.checkedAt ?? null };
  },
});

export const saveMembershipInternal = internalMutation({
  args: {
    userId: v.id("profiles"),
    active: v.boolean(),
    expiresAt: v.optional(v.number()),
    productId: v.optional(v.string()),
    store: v.optional(v.string()),
    sandbox: v.optional(v.boolean()),
  },
  handler: async (ctx, { userId, ...state }) => {
    if (!(await ctx.db.get(userId))) return;
    const now = Date.now();
    const row = await plusMembershipOf(ctx, userId);
    // Someone who never had Plus gets no row at all.
    if (!row && !state.active) return;
    const fields = {
      active: state.active,
      expiresAt: state.expiresAt,
      productId: state.productId,
      store: state.store,
      sandbox: state.sandbox,
      checkedAt: now,
      updatedAt: now,
    };
    if (row) {
      await ctx.db.patch(row._id, fields);
    } else {
      await ctx.db.insert("plusMemberships", { userId, ...fields });
    }
  },
});

/**
 * Asks RevenueCat about the signed-in account and saves the answer. The Plus
 * page calls it after a purchase, so the perks show without waiting for the
 * webhook.
 */
export const refreshMine = action({
  args: {},
  handler: async (ctx): Promise<{ active: boolean }> => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Sign in first.");
    const info = await ctx.runQuery(internal.plus.profileForRefreshInternal, {
      authUserId: getAuthUserIdFromIdentity(identity),
    });
    if (!info || info.guest) return { active: false };
    if (info.checkedAt !== null && Date.now() - info.checkedAt < REFRESH_COOLDOWN_MS) {
      const current = await ctx.runQuery(internal.plus.isActiveInternal, { userId: info.profileId });
      return { active: current };
    }
    const state = await fetchPlusState(info.profileId);
    await ctx.runMutation(internal.plus.saveMembershipInternal, { userId: info.profileId, ...state });
    return { active: state.active };
  },
});

export const isActiveInternal = internalQuery({
  args: { userId: v.id("profiles") },
  handler: async (ctx, { userId }) => membershipIsActive(await plusMembershipOf(ctx, userId)),
});

export const syncProfileInternal = internalAction({
  args: { userId: v.id("profiles") },
  handler: async (ctx, { userId }) => {
    const state = await fetchPlusState(userId);
    await ctx.runMutation(internal.plus.saveMembershipInternal, { userId, ...state });
  },
});

/** Schedules a RevenueCat check for every id in a webhook that is one of our profiles. */
export const queueSyncInternal = internalMutation({
  args: { appUserIds: v.array(v.string()) },
  handler: async (ctx, { appUserIds }) => {
    const seen = new Set<Id<"profiles">>();
    for (const raw of appUserIds) {
      const userId = ctx.db.normalizeId("profiles", raw);
      if (!userId || seen.has(userId)) continue;
      if (!(await ctx.db.get(userId))) continue;
      seen.add(userId);
      await ctx.scheduler.runAfter(0, internal.plus.syncProfileInternal, { userId });
    }
    return seen.size;
  },
});

function sameSecret(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

function idsFromEvent(event: Record<string, unknown>): string[] {
  const ids: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === "string" && value.length > 0 && value.length < 200) ids.push(value);
  };
  add(event.app_user_id);
  add(event.original_app_user_id);
  for (const key of ["aliases", "transferred_from", "transferred_to"]) {
    const list = event[key];
    if (Array.isArray(list)) list.slice(0, 20).forEach(add);
  }
  return ids;
}

/**
 * RevenueCat's webhook. It only says "look at these customers"; what they
 * have is read back from RevenueCat's API, so a forged body can't grant Plus.
 */
export const revenueCatWebhook = httpAction(async (ctx, request) => {
  const expected = process.env.REVENUECAT_WEBHOOK_AUTH?.trim();
  const given = request.headers.get("Authorization")?.trim() ?? "";
  if (!expected || !sameSecret(given, expected)) {
    return new Response("Unauthorized", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const event = (payload as { event?: unknown } | null)?.event;
  if (!event || typeof event !== "object") {
    return new Response("Bad request", { status: 400 });
  }
  const ids = idsFromEvent(event as Record<string, unknown>);
  if (ids.length > 0) {
    await ctx.runMutation(internal.plus.queueSyncInternal, { appUserIds: ids });
  }
  return new Response(null, { status: 200 });
});
