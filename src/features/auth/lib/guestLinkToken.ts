// Keeps the one-time guest link token across the Discord redirect.
// See convex/guestLink.ts for how the token is used on the server.

const STORAGE_KEY = "bookjourney:guest-link-token";

export function saveGuestLinkToken(token: string) {
  try {
    window.localStorage.setItem(STORAGE_KEY, token);
  } catch {
    // Storage can be unavailable (private mode); linking is best-effort.
  }
}

export function readGuestLinkToken(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function clearGuestLinkToken() {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
