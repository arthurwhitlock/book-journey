/** When a session nobody is in counts as left open, and ends by itself. */

/** This long with nobody in the session. */
export const SESSION_IDLE_MS = 2 * 60 * 60 * 1000;

/** The same, as people read it. */
export const SESSION_IDLE_TEXT = "2 hours";

/** While people are in it, that is written down at most this often. */
export const ACTIVE_WRITE_MS = 5 * 60 * 1000;

/** Whether it is time to write down again that people are in the session. */
export function isActiveWriteDue(lastActiveAt: number | undefined, now: number) {
  return lastActiveAt === undefined || now - lastActiveAt >= ACTIVE_WRITE_MS;
}

/**
 * Since when a session has been left open, or null while it should stay. One opened
 * ahead of a Discord event waits for it: its time starts to count when the event starts.
 */
export function leftOpenFrom(lastActiveAt: number, now: number, eventStartsAt?: number): number | null {
  const from = Math.max(lastActiveAt, eventStartsAt ?? 0);
  return now - from >= SESSION_IDLE_MS ? from : null;
}
