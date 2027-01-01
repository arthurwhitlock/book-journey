import type { FunctionReturnType } from "convex/server";

import { collectPastBooks } from "@/features/sessions/lib/bookSeed";
import type { api } from "../../../../convex/_generated/api";

type MineList = FunctionReturnType<typeof api.sessions.listMySessionsServer>;
type JoinedList = FunctionReturnType<typeof api.sessions.listJoinedSessionsServer>;
type PublicList = FunctionReturnType<typeof api.sessions.listPublicSessionsServer>;
type LibraryList = FunctionReturnType<typeof api.books.listMyBooksServer>;

/** A session as the notebook lists it. */
export type BookSession = {
  id: string;
  title: string;
  bookTitle: string;
  hostName?: string;
  live: boolean;
  /** You host it, you joined it, or it is open for anyone to join. */
  role: "host" | "member" | "open";
  readers?: number;
  readingNow?: string;
  waiting?: number;
  needsPasscode?: boolean;
  /** The room has its book shared, and you can read along in it. */
  format?: "epub" | "pdf";
  /** That is a Free book, so you can open all of it. */
  isFree?: boolean;
  passage?: { section: number; start: number; end: number };
  at: number;
};

/** One book on the shelves of My Books. */
export type MyBook = {
  key: string;
  title: string;
  authorName?: string;
  coverUrl?: string;
  synopsis?: string;
  /** Its row in My Books, when it was added there (not only read in a session). */
  libraryId?: string;
  /** The file kept with it, as noted when it was added on some device. */
  file?: { name: string; size: number; format: "epub" | "pdf" };
  /** Its file is kept on the server (Free books), so it opens on any device. */
  hasServerFile?: boolean;
  /** Sessions with this book, live ones first. */
  sessions: BookSession[];
  at: number;
};

export function bookKeyOf(title: string, authorName?: string) {
  return `${title.trim().toLowerCase()}|${(authorName ?? "").trim().toLowerCase()}`;
}

/** A room you are in where this book can be read along: at least the pages around the part. */
export function sharedRoomOf(book: MyBook) {
  return book.sessions.find((s) => s.live && s.role !== "open" && s.format);
}

/** One of those where all of the book can be opened, which only Free books allow. */
export function freeRoomOf(book: MyBook) {
  return book.sessions.find((s) => s.live && s.role !== "open" && s.format && s.isFree);
}

/** Who is reading the book now, or null when nobody is. */
export function liveHeadingOf(book: MyBook) {
  const live = book.sessions.filter((s) => s.live);
  if (live.some((s) => s.role === "host")) return "You're hosting it · live";
  return live.length ? "Being read together · live" : null;
}

/** Where the book's file is, or an empty string when it has none. */
export function fileNoteOf(book: MyBook, hasFile: boolean) {
  return hasFile ? "Its file is on this device." : book.file ? "Its file is on another device." : "";
}

/** One line about a session: who hosts it, who reads, who waits. */
export function describeSession(session: BookSession) {
  if (!session.live) return "Ended";
  const parts: string[] = [];
  if (session.role === "host") parts.push("You host it");
  else if (session.hostName) parts.push(`Hosted by ${session.hostName}`);
  if (session.readingNow) parts.push(`${session.readingNow} is reading`);
  else if (session.readers !== undefined) parts.push(`${session.readers} ${session.readers === 1 ? "reader" : "readers"}`);
  if (session.waiting) parts.push(`${session.waiting} in line`);
  // Said in words, so a code asked for on joining is no surprise.
  if (session.needsPasscode && session.role === "open") parts.push("Needs the host's code");
  return parts.join(" · ");
}

/** What the button to go into a session says. */
export function sessionActionLabel(session: BookSession) {
  return session.role === "open" ? "Join" : session.live ? "Enter" : "Open";
}

type SessionFileFields = {
  sharedBook?: { format: "epub" | "pdf"; roomBookId?: string; freeBookId?: string };
  passage?: { section: number; start: number; end: number };
};

function fileOf(session: object) {
  const fields = session as SessionFileFields;
  const passage = fields.passage;
  return {
    format: fields.sharedBook?.roomBookId || fields.sharedBook?.freeBookId ? fields.sharedBook.format : undefined,
    isFree: Boolean(fields.sharedBook?.freeBookId),
    passage: passage ? { section: passage.section, start: passage.start, end: passage.end } : undefined,
  };
}

function sortSessions(list: BookSession[]) {
  return list.sort((a, b) => (a.live === b.live ? b.at - a.at : a.live ? -1 : 1));
}

/** Every session you can see, one entry each: hosted, joined, then open ones. */
export function collectSessions(mine: MineList | undefined, joined: JoinedList | undefined, open: PublicList | undefined) {
  const byId = new Map<string, BookSession & { authorName?: string }>();
  for (const s of mine ?? []) {
    const live = s.status === "active";
    byId.set(s._id, {
      id: s._id,
      title: s.title || s.bookTitle,
      bookTitle: s.bookTitle,
      authorName: s.authorName,
      hostName: s.hostName,
      live,
      role: "host",
      readers: s.participantCount,
      readingNow: live ? s.currentReaderName : undefined,
      waiting: live ? s.activeQueueCount : undefined,
      ...(live ? fileOf(s) : {}),
      at: s.createdAt,
    });
  }
  for (const s of joined ?? []) {
    if (byId.has(s._id) || s.status !== "active") continue;
    byId.set(s._id, {
      id: s._id,
      title: s.title || s.bookTitle,
      bookTitle: s.bookTitle,
      authorName: s.authorName,
      hostName: s.hostName,
      live: true,
      role: "member",
      ...fileOf(s),
      at: s.joinedAt,
    });
  }
  for (const s of open ?? []) {
    if (byId.has(s.id)) continue;
    byId.set(s.id, {
      id: s.id,
      title: s.title || s.bookTitle,
      bookTitle: s.bookTitle,
      authorName: s.authorName,
      hostName: s.hostName,
      live: true,
      role: "open",
      readers: s.memberCount,
      needsPasscode: s.isPasscodeProtected,
      at: s.createdAt,
    });
  }
  return [...byId.values()];
}

/**
 * My Books: the books you added, and the books of sessions you hosted or joined,
 * one entry per title and author, newest first. A book you took off stays off.
 */
export function collectMyBooks(
  library: LibraryList | undefined,
  mine: MineList | undefined,
  joined: JoinedList | undefined,
  sessions: ReturnType<typeof collectSessions>,
): MyBook[] {
  const books = new Map<string, MyBook>();
  const hidden = new Set<string>();
  /** Old title and author pairs of renamed books, pointing at their new key. */
  const renamed = new Map<string, string>();
  for (const row of library ?? []) {
    if (row.hidden) {
      hidden.add(row.key);
      for (const old of row.aka ?? []) hidden.add(old);
      continue;
    }
    for (const old of row.aka ?? []) renamed.set(old, row.key);
    books.set(row.key, {
      key: row.key,
      title: row.title,
      authorName: row.authorName,
      coverUrl: row.coverUrl,
      synopsis: row.synopsis,
      libraryId: row.id,
      file: row.file,
      hasServerFile: row.hasServerFile,
      sessions: [],
      at: row.updatedAt,
    });
  }
  // A key that is a book's own wins over one that a renamed book used to have.
  for (const [old, now] of [...renamed]) if (books.has(old) || !books.has(now)) renamed.delete(old);
  const keyOf = (title: string, authorName?: string) => {
    const key = bookKeyOf(title, authorName);
    return renamed.get(key) ?? key;
  };
  for (const past of collectPastBooks(mine, joined)) {
    const key = keyOf(past.bookTitle, past.authorName);
    if (hidden.has(key)) continue;
    const existing = books.get(key);
    if (existing) {
      existing.coverUrl ??= past.bookCoverUrl;
      existing.synopsis ??= past.synopsis;
      continue;
    }
    books.set(key, {
      key,
      title: past.bookTitle,
      authorName: past.authorName,
      coverUrl: past.bookCoverUrl,
      synopsis: past.synopsis,
      sessions: [],
      at: past.lastUsedAt,
    });
  }
  for (const session of sessions) {
    const book = books.get(keyOf(session.bookTitle, session.authorName));
    if (!book || (session.role === "open" && !session.live)) continue;
    book.sessions.push(session);
  }
  for (const book of books.values()) {
    sortSessions(book.sessions);
    const latest = book.sessions.find((s) => s.role !== "open");
    if (latest && latest.at > book.at) book.at = latest.at;
  }
  return [...books.values()].sort((a, b) => b.at - a.at);
}
