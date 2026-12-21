import type { SessionListItem } from "../types";
import { buildSessionInviteCodeFromSessionId } from "./inviteLinks";

export type SessionStatusFilter = "all" | "active" | "ended";
export type SessionsSortMode =
  | "active-first"
  | "recent"
  | "oldest"
  | "title"
  | "readers";

export const DEFAULT_SORT_MODE: SessionsSortMode = "active-first";

export const STATUS_FILTERS: { value: SessionStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "ended", label: "Ended" },
];

export const SORT_MODES: { value: SessionsSortMode; label: string }[] = [
  { value: "active-first", label: "Active first" },
  { value: "recent", label: "Newest" },
  { value: "oldest", label: "Oldest" },
  { value: "title", label: "Title A to Z" },
  { value: "readers", label: "Most readers" },
];

/** A stored choice can be missing or from an older version of the page. */
export function readStatusFilter(stored: string | null): SessionStatusFilter {
  return STATUS_FILTERS.find((option) => option.value === stored)?.value ?? "all";
}

export function readSortMode(stored: string | null): SessionsSortMode {
  return SORT_MODES.find((option) => option.value === stored)?.value ?? DEFAULT_SORT_MODE;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_AFTER_END_MS = 7 * DAY_MS;

/** Ended sessions are deleted a week later; this says how long is left. */
export function deletionLabel(endedAt: number | undefined, now: number) {
  if (endedAt === undefined) return null;
  const daysLeft = Math.ceil((endedAt + KEPT_AFTER_END_MS - now) / DAY_MS);
  return daysLeft > 0 ? `Deletes in ${daysLeft}d` : "Deleting soon";
}

export function sessionTitle(session: SessionListItem) {
  return session.title || session.bookTitle;
}

/** The line under the title: the author, plus the book when the session has its own name. */
export function sessionByline(session: SessionListItem) {
  const author = session.authorName ? `by ${session.authorName}` : "";
  if (session.title && session.title !== session.bookTitle) {
    return [session.bookTitle, author].filter(Boolean).join(" ");
  }
  return author;
}

export function countLabel(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

export function summarizeSessions(sessions: SessionListItem[]) {
  let active = 0;
  let readers = 0;
  let queued = 0;
  for (const session of sessions) {
    if (session.status === "active") active += 1;
    readers += session.participantCount ?? 0;
    queued += session.activeQueueCount ?? 0;
  }
  return { total: sessions.length, active, ended: sessions.length - active, readers, queued };
}

function matchesSearch(session: SessionListItem, search: string) {
  return [
    session.title,
    session.bookTitle,
    session.authorName,
    session._id,
    buildSessionInviteCodeFromSessionId(session._id),
  ].some((value) => value?.toLowerCase().includes(search));
}

function compareTitles(left: SessionListItem, right: SessionListItem) {
  return sessionTitle(left).localeCompare(sessionTitle(right), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

/** When something last happened to the session itself: it ended, or it started. */
function lastChange(session: SessionListItem) {
  return session.endedAt ?? session.createdAt;
}

function compareSessions(
  left: SessionListItem,
  right: SessionListItem,
  sortMode: SessionsSortMode,
) {
  const newestFirst = right.createdAt - left.createdAt;
  switch (sortMode) {
    case "recent":
      return newestFirst;
    case "oldest":
      return -newestFirst;
    case "title":
      return compareTitles(left, right) || newestFirst;
    case "readers":
      return (right.participantCount ?? 0) - (left.participantCount ?? 0) || newestFirst;
    case "active-first":
      if (left.status !== right.status) return left.status === "active" ? -1 : 1;
      return lastChange(right) - lastChange(left);
  }
}

export function listSessions(
  sessions: SessionListItem[],
  options: { search: string; status: SessionStatusFilter; sort: SessionsSortMode },
) {
  const search = options.search.trim().toLowerCase();
  return sessions
    .filter((session) => options.status === "all" || session.status === options.status)
    .filter((session) => !search || matchesSearch(session, search))
    .sort((left, right) => compareSessions(left, right, options.sort));
}
