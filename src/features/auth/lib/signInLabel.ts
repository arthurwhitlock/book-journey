/** Names for the ways an account can sign in, as the app shows them. */
const PROVIDER_NAMES: Record<string, string> = {
  discord: "Discord",
  aura: "Aura",
};

/**
 * A short label for how this account signs in: "Guest", "Discord", "Aura" or
 * "Discord + Aura". Falls back to "Account" when it can't tell.
 */
export function signInLabel(
  profile: { isGuest?: boolean; signInMethods?: string[] } | null | undefined,
): string {
  if (profile?.isGuest) return "Guest";
  const names = (profile?.signInMethods ?? []).map((id) => PROVIDER_NAMES[id] ?? id);
  return names.length ? names.join(" + ") : "Account";
}
