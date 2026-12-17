/** The book details a new session can take from an older session. */
export type BookSeed = {
  bookTitle: string;
  authorName?: string;
  bookCoverUrl?: string;
  synopsis?: string;
  /** Set when the details came from a specific past session. */
  sourceSessionId?: string;
};

export type PastBook = BookSeed & {
  key: string;
  lastUsedAt: number;
};

type SessionBookFields = {
  _id: string;
  bookTitle: string;
  authorName?: string;
  bookCoverUrl?: string;
  synopsis?: string;
  createdAt?: number;
  joinedAt?: number;
};

function clean(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function bookSeedFromSession(session: SessionBookFields): BookSeed {
  return {
    bookTitle: session.bookTitle.trim(),
    authorName: clean(session.authorName),
    bookCoverUrl: clean(session.bookCoverUrl),
    synopsis: clean(session.synopsis),
    sourceSessionId: session._id,
  };
}

export function bookSeedKey(seed: BookSeed | null | undefined) {
  if (!seed) return null;
  if (seed.sourceSessionId) return `session:${seed.sourceSessionId}`;
  return `book:${seed.bookTitle.trim().toLowerCase()}|${(seed.authorName ?? "").trim().toLowerCase()}`;
}

/**
 * The books from a person's sessions, newest first and one entry per book.
 * A repeated book takes the newest details, filling any blank fields from
 * older sessions of the same book.
 */
export function collectPastBooks(
  hosted: SessionBookFields[] | undefined,
  joined: SessionBookFields[] | undefined,
): PastBook[] {
  const entries: { session: SessionBookFields; lastUsedAt: number }[] = [];
  for (const session of hosted ?? []) {
    entries.push({ session, lastUsedAt: session.createdAt ?? 0 });
  }
  for (const session of joined ?? []) {
    entries.push({ session, lastUsedAt: session.joinedAt ?? session.createdAt ?? 0 });
  }
  entries.sort((a, b) => b.lastUsedAt - a.lastUsedAt);

  const byBook = new Map<string, PastBook>();
  for (const { session, lastUsedAt } of entries) {
    const bookTitle = session.bookTitle.trim();
    if (!bookTitle) continue;
    const authorName = clean(session.authorName);
    const key = `${bookTitle.toLowerCase()}|${(authorName ?? "").toLowerCase()}`;
    const existing = byBook.get(key);
    if (existing) {
      if (!existing.bookCoverUrl && session.bookCoverUrl) existing.bookCoverUrl = session.bookCoverUrl;
      if (!existing.synopsis && session.synopsis) existing.synopsis = session.synopsis;
      continue;
    }
    byBook.set(key, {
      key,
      lastUsedAt,
      ...bookSeedFromSession(session),
      bookTitle,
      authorName,
    });
  }
  return [...byBook.values()];
}
