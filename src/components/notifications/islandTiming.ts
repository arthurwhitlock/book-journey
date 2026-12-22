/** How long the notification island stays open, and which messages it lets go. */

/** A short message that nothing waits behind. */
const SHORT_MS = 4_000;
/** The longest any message stays by itself. */
const LONG_MS = 9_000;
/** Reading time per letter, with a moment to notice it first. */
const NOTICE_MS = 1_000;
const PER_LETTER_MS = 55;
/** While another message waits, a short one stays at least this long. */
const HURRIED_MS = 1_800;
/** More than this many waiting would show old news, so the oldest of them go. */
const MAX_WAITING = 3;

/** `asked` is the length the caller set for this message, if it set one. */
export function holdMs(text: string, othersWaiting: boolean, asked?: number): number {
  if (asked === Infinity) return Infinity;
  const reading = NOTICE_MS + text.length * PER_LETTER_MS;
  if (othersWaiting) return Math.min(Math.max(reading, HURRIED_MS), asked ?? SHORT_MS);
  return asked ?? Math.min(Math.max(reading, SHORT_MS), LONG_MS);
}

type Message = { id: string | number; title?: unknown; description?: unknown };

/**
 * Which waiting messages to drop. `messages` is oldest first and the first one
 * is on screen: the same words again say nothing new, and a long line is old news.
 */
export function idsToDrop(messages: Message[]): Array<string | number> {
  const kept: Message[] = [];
  const dropped: Array<string | number> = [];
  for (const message of messages) {
    const repeats = kept.some((m) => m.title === message.title && m.description === message.description);
    if (repeats) dropped.push(message.id);
    else kept.push(message);
  }
  const waiting = kept.slice(1);
  return [...dropped, ...waiting.slice(0, Math.max(0, waiting.length - MAX_WAITING)).map((m) => m.id)];
}
