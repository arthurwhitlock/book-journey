import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import {
  getAuthUserIdFromIdentity,
  getProfileByAuthUserId,
  requireIdentity,
} from "./lib/authProfile";
import { deleteAuthUserAndRelatedData, isGuestOnlyAuthUser } from "./users";

/**
 * Connecting Discord to an account that doesn't have it yet: a guest, or an
 * account that signs in with Aura.
 *
 * Convex Auth finishes the Discord OAuth flow in an HTTP action and exchanges
 * the returned code with an unauthenticated call, so the auth callbacks never
 * see the guest who started the flow. Instead, the guest asks for a one-time
 * link token before leaving for Discord, keeps it in the browser, and hands it
 * back once signed in with Discord. Only the browser that held the guest
 * session has the token, so only it can move the guest's data.
 */

const LINK_TOKEN_TTL_MS = 15 * 60 * 1000;

export type CompleteGuestLinkResult =
  | { status: "linked" }
  | { status: "linked_account" }
  | { status: "still_guest" }
  | { status: "nothing_to_link" }
  | { status: "expired" }
  | { status: "discord_account_in_use" };

function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function generateLinkToken() {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

async function hashLinkToken(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return toHex(new Uint8Array(digest));
}

async function deleteLinkRequestsForGuest(ctx: MutationCtx, guestUserId: Id<"users">) {
  const requests = await ctx.db
    .query("guestLinkRequests")
    .withIndex("by_guestUserId", (q) => q.eq("guestUserId", guestUserId))
    .collect();

  await Promise.all(requests.map((request) => ctx.db.delete(request._id)));
}

async function hasProviderAccount(
  ctx: MutationCtx | QueryCtx,
  authUserId: Id<"users">,
  provider: string,
) {
  const account = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", authUserId).eq("provider", provider))
    .first();
  return account !== null;
}

/**
 * A profile that was created automatically right after this Discord sign-in
 * (for example by the activity ping) and has nothing attached to it yet can be
 * replaced by the guest's profile.
 */
async function isEmptyProfileCreatedSince(
  ctx: MutationCtx,
  profile: Doc<"profiles">,
  since: number,
) {
  if (profile.createdAt < since) {
    return false;
  }

  const [participant, hostedSession, pushSubscription, word, book] = await Promise.all([
    ctx.db
      .query("participants")
      .withIndex("by_userId", (q) => q.eq("userId", profile._id))
      .first(),
    ctx.db
      .query("sessions")
      .withIndex("by_createdBy_createdAt", (q) => q.eq("createdBy", profile._id))
      .first(),
    ctx.db
      .query("pushSubscriptions")
      .withIndex("by_userId", (q) => q.eq("userId", profile._id))
      .first(),
    ctx.db
      .query("sessionWords")
      .withIndex("by_userId", (q) => q.eq("userId", profile._id))
      .first(),
    ctx.db
      .query("books")
      .withIndex("by_ownerId_updatedAt", (q) => q.eq("ownerId", profile._id))
      .first(),
  ]);

  return !participant && !hostedSession && !pushSubscription && !word && !book;
}

/** Lets the client know when it is signed in with Discord and can finish a link. */
export const getViewerLinkState = query({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ authUserId: Id<"users">; hasDiscord: boolean } | null> => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      return null;
    }

    const authUserId = getAuthUserIdFromIdentity(identity);

    return {
      authUserId,
      hasDiscord: await hasProviderAccount(ctx, authUserId, "discord"),
    };
  },
});

/**
 * Called right before redirecting to Discord, by a guest or by an account that
 * signs in another way (Aura) and has no Discord yet.
 */
export const startGuestLink = mutation({
  args: {},
  handler: async (ctx): Promise<{ token: string } | null> => {
    const identity = await requireIdentity(ctx);
    const guestUserId = getAuthUserIdFromIdentity(identity);

    if (await hasProviderAccount(ctx, guestUserId, "discord")) {
      return null;
    }

    await deleteLinkRequestsForGuest(ctx, guestUserId);

    const token = generateLinkToken();
    const now = Date.now();

    await ctx.db.insert("guestLinkRequests", {
      guestUserId,
      tokenHash: await hashLinkToken(token),
      createdAt: now,
      expiresAt: now + LINK_TOKEN_TTL_MS,
    });

    return { token };
  },
});

/** Called after returning from Discord, signed in as the Discord user. */
export const completeGuestLink = mutation({
  args: {
    token: v.string(),
  },
  handler: async (ctx, { token }): Promise<CompleteGuestLinkResult> => {
    const identity = await requireIdentity(ctx);
    const currentUserId = getAuthUserIdFromIdentity(identity);
    const tokenHash = await hashLinkToken(token);

    const request = await ctx.db
      .query("guestLinkRequests")
      .withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
      .unique();

    if (!request) {
      return { status: "expired" };
    }

    if (request.expiresAt <= Date.now()) {
      await ctx.db.delete(request._id);
      return { status: "expired" };
    }

    const guestUserId = request.guestUserId;

    // Still signed in as the account that started (the Discord code exchange
    // has not finished yet): keep the request so the client can try again.
    if (
      guestUserId === currentUserId ||
      !(await hasProviderAccount(ctx, currentUserId, "discord"))
    ) {
      return { status: "still_guest" };
    }

    await ctx.db.delete(request._id);

    if (!(await isGuestOnlyAuthUser(ctx, guestUserId))) {
      return linkAccountToDiscord(ctx, guestUserId, currentUserId, request.createdAt);
    }

    const guestProfile = await getProfileByAuthUserId(ctx, guestUserId);

    if (!guestProfile) {
      await deleteAuthUserAndRelatedData(ctx, guestUserId);
      return { status: "nothing_to_link" };
    }

    const currentProfile = await getProfileByAuthUserId(ctx, currentUserId);

    if (currentProfile) {
      if (!(await isEmptyProfileCreatedSince(ctx, currentProfile, request.createdAt))) {
        // This Discord account already has its own BookJourney profile.
        // Leave the guest data alone; it expires like any other guest.
        return { status: "discord_account_in_use" };
      }

      await ctx.db.delete(currentProfile._id);
    }

    await ctx.db.patch(guestProfile._id, {
      authUserId: currentUserId,
      isGuest: undefined,
      updatedAt: Date.now(),
    });

    await deleteAuthUserAndRelatedData(ctx, guestUserId);

    return { status: "linked" };
  },
});

/**
 * An account that signs in another way (Aura) has just signed in with Discord.
 * Its profile, and its other sign-ins, move onto the Discord user, so from now
 * on Aura and Discord both open the same BookJourney account. The browser stays
 * signed in as the Discord user, so nothing needs a second sign-in.
 */
async function linkAccountToDiscord(
  ctx: MutationCtx,
  sourceUserId: Id<"users">,
  discordUserId: Id<"users">,
  requestedAt: number,
): Promise<CompleteGuestLinkResult> {
  if (!(await ctx.db.get(sourceUserId))) {
    return { status: "nothing_to_link" };
  }

  const sourceProfile = await getProfileByAuthUserId(ctx, sourceUserId);

  if (!sourceProfile) {
    return { status: "nothing_to_link" };
  }

  const discordProfile = await getProfileByAuthUserId(ctx, discordUserId);

  if (discordProfile) {
    if (!(await isEmptyProfileCreatedSince(ctx, discordProfile, requestedAt))) {
      // This Discord account already has its own BookJourney profile.
      // Leave both accounts as they are.
      return { status: "discord_account_in_use" };
    }

    await ctx.db.delete(discordProfile._id);
  }

  await ctx.db.patch(sourceProfile._id, {
    authUserId: discordUserId,
    isGuest: undefined,
    updatedAt: Date.now(),
  });

  // Aura (and any other sign-in) now opens the same user.
  const sourceAccounts = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", sourceUserId))
    .collect();

  for (const account of sourceAccounts) {
    if (account.provider === "anonymous") continue;
    if (await hasProviderAccount(ctx, discordUserId, account.provider)) continue;
    await ctx.db.patch(account._id, { userId: discordUserId });
  }

  // Signs the old account out elsewhere and removes what is left of it.
  await deleteAuthUserAndRelatedData(ctx, sourceUserId);

  return { status: "linked_account" };
}

/** Removes link requests nobody came back for. */
export const cleanupExpiredGuestLinks = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ deletedCount: number }> => {
    const now = Date.now();
    const requests = await ctx.db.query("guestLinkRequests").take(200);
    const expired = requests.filter((request) => request.expiresAt <= now);

    await Promise.all(expired.map((request) => ctx.db.delete(request._id)));

    return { deletedCount: expired.length };
  },
});
