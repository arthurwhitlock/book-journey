import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Book Journey Plus: the optional subscription, sold with RevenueCat Web
 * Billing and paid through Paddle. Reading together stays free; Plus adds
 * extras on top (more streak shields, a supporter badge).
 *
 * RevenueCat's app user id is the BookJourney profile id, so a webhook or a
 * refresh can find the profile without any other lookup.
 */

/** The RevenueCat entitlement that unlocks Plus, unless REVENUECAT_ENTITLEMENT_ID says otherwise. */
export const DEFAULT_PLUS_ENTITLEMENT = "plus";

export function plusEntitlementId(): string {
  const fromEnv = process.env.REVENUECAT_ENTITLEMENT_ID?.trim();
  return fromEnv && fromEnv.length > 0 ? fromEnv : DEFAULT_PLUS_ENTITLEMENT;
}

/** Whether a saved membership counts right now. */
export function membershipIsActive(row: Doc<"plusMemberships"> | null, now = Date.now()): boolean {
  if (!row || !row.active) return false;
  return row.expiresAt === undefined || row.expiresAt > now;
}

export async function plusMembershipOf(ctx: QueryCtx | MutationCtx, userId: Id<"profiles">) {
  return ctx.db
    .query("plusMemberships")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
}

export async function hasPlus(ctx: QueryCtx | MutationCtx, userId: Id<"profiles">): Promise<boolean> {
  return membershipIsActive(await plusMembershipOf(ctx, userId));
}

/** Removes someone's saved membership, when their account is deleted. */
export async function deletePlusOf(ctx: MutationCtx, userId: Id<"profiles">): Promise<void> {
  const row = await plusMembershipOf(ctx, userId);
  if (row) await ctx.db.delete(row._id);
}

export type RevenueCatEntitlement = {
  expires_date?: string | null;
  grace_period_expires_date?: string | null;
  product_identifier?: string;
};

export type RevenueCatSubscription = {
  store?: string;
  is_sandbox?: boolean;
};

export type RevenueCatSubscriberResponse = {
  subscriber?: {
    entitlements?: Record<string, RevenueCatEntitlement | undefined>;
    subscriptions?: Record<string, RevenueCatSubscription | undefined>;
    non_subscriptions?: Record<string, Array<{ store?: string; is_sandbox?: boolean }> | undefined>;
  };
};

export type PlusState = {
  active: boolean;
  expiresAt?: number;
  productId?: string;
  store?: string;
  sandbox?: boolean;
};

function parseDate(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

/**
 * Reads the Plus entitlement out of RevenueCat's GET /v1/subscribers answer.
 * A sandbox (test) purchase only counts when allowSandbox is set, so a test
 * card can't unlock Plus on the live site.
 */
export function plusStateFromSubscriber(
  body: RevenueCatSubscriberResponse,
  entitlementId: string,
  options: { allowSandbox: boolean; now?: number },
): PlusState {
  const now = options.now ?? Date.now();
  const entitlement = body.subscriber?.entitlements?.[entitlementId];
  if (!entitlement) return { active: false };

  const productId = entitlement.product_identifier;
  const subscription = productId ? body.subscriber?.subscriptions?.[productId] : undefined;
  const oneTime = productId ? body.subscriber?.non_subscriptions?.[productId]?.at(-1) : undefined;
  const store = subscription?.store ?? oneTime?.store;
  const sandbox = subscription?.is_sandbox ?? oneTime?.is_sandbox ?? false;

  const expiresAt = parseDate(entitlement.expires_date);
  const graceEndsAt = parseDate(entitlement.grace_period_expires_date);
  const endsAt =
    expiresAt === undefined ? undefined : Math.max(expiresAt, graceEndsAt ?? expiresAt);
  // A null expires_date means the entitlement never ends (a lifetime purchase).
  const unexpired = entitlement.expires_date == null || (endsAt !== undefined && endsAt > now);
  const active = unexpired && (!sandbox || options.allowSandbox);

  return {
    active,
    ...(endsAt !== undefined ? { expiresAt: endsAt } : {}),
    ...(productId ? { productId } : {}),
    ...(store ? { store } : {}),
    sandbox,
  };
}
