import { type Infer, v } from "convex/values";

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
 * Connecting Discord or Aura to an account that doesn't have it yet: a guest,
 * or an account that signs in the other way.
 *
 * Convex Auth finishes the OAuth flow in an HTTP action and exchanges the
 * returned code with an unauthenticated call, so the auth callbacks never see
 * the guest who started the flow. Instead, the guest asks for a one-time link
 * token before leaving for Discord or Aura, keeps it in the browser, and hands
 * it back once signed in there. Only the browser that held the guest session
 * has the token, so only it can move the guest's data.
 */

const LINK_TOKEN_TTL_MS = 15 * 60 * 1000;

const linkProvider = v.union(v.literal("discord"), v.literal("aura"));
type LinkProvider = Infer<typeof linkProvider>;

export type CompleteGuestLinkResult =
  | { status: "linked"; provider: LinkProvider }
  | { status: "linked_account"; provider: LinkProvider }
  | { status: "still_guest" }
  | { status: "nothing_to_link" }
  | { status: "expired" }
  | { status: "discord_account_in_use" }
  | { status: "aura_account_in_use" };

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
 * A profile that was created automatically right after this sign-in (for
 * example by the activity ping) and has nothing attached to it yet can be
 * replaced by the guest's profile.
 *
 * So can an Aura profile of any age: looking around once with Aura must not
 * keep the books of someone's real account out of Aura for good.
 */
async function canBeReplaced(
  ctx: MutationCtx,
  profile: Doc<"profiles">,
  provider: LinkProvider,
  since: number,
) {
  if (profile.createdAt < since) {
    if (provider === "discord" || profile.displayName || profile.displayImage || profile.bio) {
      return false;
    }
    const [room, plus, streak, readAloud] = await Promise.all([
      ctx.db
        .query("rooms")
        .withIndex("by_ownerId", (q) => q.eq("ownerId", profile._id))
        .first(),
      ctx.db
        .query("plusMemberships")
        .withIndex("by_userId", (q) => q.eq("userId", profile._id))
        .first(),
      ctx.db
        .query("readingStreaks")
        .withIndex("by_userId_group", (q) => q.eq("userId", profile._id))
        .first(),
      ctx.db
        .query("readAloudProgress")
        .withIndex("by_userId_bookKey", (q) => q.eq("userId", profile._id))
        .first(),
    ]);
    if (room || plus || streak || readAloud) return false;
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

/** Lets the client know when it is signed in with Discord or Aura and can finish a link. */
export const getViewerLinkState = query({
  args: {},
  handler: async (
    ctx,
  ): Promise<{ authUserId: Id<"users">; hasDiscord: boolean; hasAura: boolean } | null> => {
    const identity = await ctx.auth.getUserIdentity();

    if (!identity) {
      return null;
    }

    const authUserId = getAuthUserIdFromIdentity(identity);

    return {
      authUserId,
      hasDiscord: await hasProviderAccount(ctx, authUserId, "discord"),
      hasAura: await hasProviderAccount(ctx, authUserId, "aura"),
    };
  },
});

/**
 * Called right before redirecting to Discord or Aura, by a guest or by an
 * account that signs in the other way and doesn't have this one yet.
 */
export const startGuestLink = mutation({
  args: { provider: v.optional(linkProvider) },
  handler: async (ctx, { provider = "discord" }): Promise<{ token: string } | null> => {
    const identity = await requireIdentity(ctx);
    const guestUserId = getAuthUserIdFromIdentity(identity);

    if (await hasProviderAccount(ctx, guestUserId, provider)) {
      return null;
    }

    await deleteLinkRequestsForGuest(ctx, guestUserId);

    const token = generateLinkToken();
    const now = Date.now();

    await ctx.db.insert("guestLinkRequests", {
      guestUserId,
      provider,
      tokenHash: await hashLinkToken(token),
      createdAt: now,
      expiresAt: now + LINK_TOKEN_TTL_MS,
    });

    return { token };
  },
});

/** Called after returning from Discord or Aura, signed in as that user. */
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
    const provider = request.provider ?? "discord";

    // Still signed in as the account that started (the code exchange has not
    // finished yet): keep the request so the client can try again.
    if (
      guestUserId === currentUserId ||
      !(await hasProviderAccount(ctx, currentUserId, provider))
    ) {
      return { status: "still_guest" };
    }

    await ctx.db.delete(request._id);

    if (!(await isGuestOnlyAuthUser(ctx, guestUserId))) {
      return linkAccountTo(provider, ctx, guestUserId, currentUserId, request.createdAt);
    }

    const guestProfile = await getProfileByAuthUserId(ctx, guestUserId);

    if (!guestProfile) {
      await deleteAuthUserAndRelatedData(ctx, guestUserId);
      return { status: "nothing_to_link" };
    }

    const currentProfile = await getProfileByAuthUserId(ctx, currentUserId);

    if (currentProfile) {
      if (!(await canBeReplaced(ctx, currentProfile, provider, request.createdAt))) {
        // This Discord or Aura account already has its own BookJourney profile.
        // Leave the guest data alone; it expires like any other guest.
        return { status: `${provider}_account_in_use` };
      }

      await ctx.db.delete(currentProfile._id);
    }

    await ctx.db.patch(guestProfile._id, {
      authUserId: currentUserId,
      isGuest: undefined,
      updatedAt: Date.now(),
    });

    await deleteAuthUserAndRelatedData(ctx, guestUserId);

    return { status: "linked", provider };
  },
});

/**
 * An account that signs in one way has just signed in with the other. Its
 * profile, and its other sign-ins, move onto the new user, so from now on Aura
 * and Discord both open the same BookJourney account. The browser stays signed
 * in as the new user, so nothing needs a second sign-in.
 */
async function linkAccountTo(
  provider: LinkProvider,
  ctx: MutationCtx,
  sourceUserId: Id<"users">,
  targetUserId: Id<"users">,
  requestedAt: number,
): Promise<CompleteGuestLinkResult> {
  if (!(await ctx.db.get(sourceUserId))) {
    return { status: "nothing_to_link" };
  }

  const sourceProfile = await getProfileByAuthUserId(ctx, sourceUserId);

  if (!sourceProfile) {
    return { status: "nothing_to_link" };
  }

  const targetProfile = await getProfileByAuthUserId(ctx, targetUserId);

  if (targetProfile) {
    if (!(await canBeReplaced(ctx, targetProfile, provider, requestedAt))) {
      // This Discord or Aura account already has its own BookJourney profile.
      // Leave both accounts as they are.
      return { status: `${provider}_account_in_use` };
    }

    await ctx.db.delete(targetProfile._id);
  }

  await ctx.db.patch(sourceProfile._id, {
    authUserId: targetUserId,
    isGuest: undefined,
    updatedAt: Date.now(),
  });

  // The sign-ins it already had now open the same user.
  const sourceAccounts = await ctx.db
    .query("authAccounts")
    .withIndex("userIdAndProvider", (q) => q.eq("userId", sourceUserId))
    .collect();

  for (const account of sourceAccounts) {
    if (account.provider === "anonymous") continue;
    if (await hasProviderAccount(ctx, targetUserId, account.provider)) continue;
    await ctx.db.patch(account._id, { userId: targetUserId });
  }

  // Signs the old account out elsewhere and removes what is left of it.
  await deleteAuthUserAndRelatedData(ctx, sourceUserId);

  return { status: "linked_account", provider };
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
