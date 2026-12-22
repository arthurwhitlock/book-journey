/**
 * What to do after asking the Aura bot to mention a Discord event's interested
 * people (see discordEvents.startEvent). The bot asks Discord whether the event
 * has started; until it has, BookJourney asks again.
 */

/** While the event hasn't started: how often to look, so a start by hand or a moved time is noticed soon. */
export const LOOK_EVERY_MS = 2 * 60_000;
/** After an answer that may clear up: no permission yet, the host in another server, Discord not answering. */
export const RETRY_MS = 60_000;
/** How many of those in a row before giving up. */
export const MAX_TRIES = 30;

export type EventStartStep =
  | { state: "done" | "over" }
  | { state: "waiting"; afterMs: number; tries: number };

/** The next step for the bot's answer. Only ok means people were mentioned (or nobody had to be). */
export function nextEventStep(answer: unknown, now: number, tries: number): EventStartStep {
  const a = (answer && typeof answer === "object" ? answer : {}) as { ok?: unknown; error?: unknown; startsAt?: unknown };
  if (a.ok === true) return { state: "done" };
  if (a.error === "over" || a.error === "disabled" || a.error === "invalid") return { state: "over" };
  if (a.error === "not_started" && typeof a.startsAt === "number" && Number.isFinite(a.startsAt)) {
    return { state: "waiting", afterMs: Math.min(Math.max(a.startsAt - now, 1_000), LOOK_EVERY_MS), tries: 0 };
  }
  return tries + 1 >= MAX_TRIES ? { state: "over" } : { state: "waiting", afterMs: RETRY_MS, tries: tries + 1 };
}
