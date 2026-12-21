import type { Package, Purchases } from "@revenuecat/purchases-js";

/**
 * The RevenueCat Web SDK, set up for one BookJourney account. The SDK is
 * loaded only in the browser and only on the Plus page.
 *
 * NEXT_PUBLIC_REVENUECAT_WEB_API_KEY is the public API key of the Paddle web
 * app in RevenueCat. Without it the Plus page says Plus isn't open yet.
 */
export const REVENUECAT_WEB_API_KEY = process.env.NEXT_PUBLIC_REVENUECAT_WEB_API_KEY?.trim() ?? "";

export async function purchasesFor(appUserId: string): Promise<Purchases> {
  const { Purchases } = await import("@revenuecat/purchases-js");
  if (!Purchases.isConfigured()) {
    return Purchases.configure({ apiKey: REVENUECAT_WEB_API_KEY, appUserId });
  }
  const purchases = Purchases.getSharedInstance();
  if (purchases.getAppUserId() !== appUserId) {
    await purchases.changeUser(appUserId);
  }
  return purchases;
}

export async function isUserCancelled(error: unknown): Promise<boolean> {
  const { ErrorCode, PurchasesError } = await import("@revenuecat/purchases-js");
  return error instanceof PurchasesError && error.errorCode === ErrorCode.UserCancelledError;
}

export function packageLabel(pkg: Package): string {
  switch (pkg.packageType) {
    case "$rc_monthly":
      return "Monthly";
    case "$rc_annual":
      return "Yearly";
    case "$rc_six_month":
      return "Every 6 months";
    case "$rc_three_month":
      return "Every 3 months";
    case "$rc_weekly":
      return "Weekly";
    case "$rc_lifetime":
      return "Lifetime";
    default:
      return pkg.webBillingProduct.title || pkg.identifier;
  }
}

export function packagePrice(pkg: Package): string {
  const product = pkg.webBillingProduct;
  return product.price?.formattedPrice ?? product.currentPrice.formattedPrice;
}

/** Monthly first, then longer periods, so the cheapest way in reads first. */
export function sortPackages(packages: Package[]): Package[] {
  const order = ["$rc_weekly", "$rc_monthly", "$rc_three_month", "$rc_six_month", "$rc_annual", "$rc_lifetime"];
  const rank = (pkg: Package) => {
    const index = order.indexOf(pkg.packageType);
    return index === -1 ? order.length : index;
  };
  return [...packages].sort((a, b) => rank(a) - rank(b));
}
