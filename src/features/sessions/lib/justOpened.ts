/**
 * What the home page hands to the room it has just opened, on this device only:
 * the book to open there, and the passcode, which the server keeps only as a hash.
 */
export type JustOpened = { passcode?: string };

const noteKey = (sessionId: string) => `bj-just-opened:${sessionId}`;
const BOOK_KEY = "bj-open-book";

export function leaveForRoom(sessionId: string, { passcode, bookId }: { passcode?: string; bookId?: string }) {
  try {
    sessionStorage.setItem(noteKey(sessionId), JSON.stringify({ passcode } satisfies JustOpened));
    if (bookId) sessionStorage.setItem(BOOK_KEY, bookId);
    else sessionStorage.removeItem(BOOK_KEY);
  } catch {
    // The room still opens; the host opens the book and copies the link there.
  }
}

const listeners = new Set<() => void>();

export function watchJustOpened(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The note as it was saved, so it compares equal until it changes. */
export function savedJustOpened(sessionId: string): string | null {
  try {
    return sessionStorage.getItem(noteKey(sessionId));
  } catch {
    return null;
  }
}

export function readJustOpened(saved: string | null): JustOpened | null {
  try {
    return saved ? (JSON.parse(saved) as JustOpened) : null;
  } catch {
    return null;
  }
}

export function forgetJustOpened(sessionId: string) {
  try {
    sessionStorage.removeItem(noteKey(sessionId));
  } catch {
    // Nothing was kept.
  }
  for (const listener of listeners) listener();
}

/** True once for the book the home page opened the room with, so it opens by itself one time. */
export function takeBookToOpen(bookId: string) {
  try {
    if (sessionStorage.getItem(BOOK_KEY) !== bookId) return false;
    sessionStorage.removeItem(BOOK_KEY);
    return true;
  } catch {
    return false;
  }
}
