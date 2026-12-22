/** A book on the viewer's shelves (My Books), as listed for the session reader. */
export type ShelfBookRow = {
  id: string;
  key: string;
  title: string;
  authorName?: string;
  coverUrl?: string;
  file?: { name: string; size: number; format: "epub" | "pdf" };
  hasServerFile: boolean;
  hidden: boolean;
  aka: string[];
  updatedAt: number;
};

export type ShelfBook = ShelfBookRow & {
  /** Its file is kept on this device. */
  onDevice: boolean;
};

export type ShelfBookChoices = {
  /** The shelf book that is this session's book, when its file can be opened. */
  related: ShelfBook | null;
  /** The session's book is on the shelf, but no copy of its file is on this device or the server. */
  relatedWithoutFile: ShelfBookRow | null;
  /** Other shelf books whose file can be opened here, newest first. */
  others: ShelfBook[];
};

function norm(value: string | undefined) {
  return (value ?? "").trim().toLowerCase();
}

function keyOf(title: string, authorName?: string) {
  return `${norm(title)}|${norm(authorName)}`;
}

/**
 * Whether a shelf book is the session's book: the same title and author, a name the
 * book had before it was renamed, or the same title where either side has no author.
 */
export function isSessionBook(row: ShelfBookRow, bookTitle: string, authorName?: string) {
  const title = norm(bookTitle);
  if (!title) return false;
  const key = keyOf(bookTitle, authorName);
  if (row.key === key || row.aka.includes(key)) return true;
  if (norm(row.title) !== title) return false;
  return !norm(authorName) || !norm(row.authorName);
}

/**
 * The shelf books the session reader can open: the session's own book first, then
 * the rest that have a file on this device or on the server. Hidden books stay out.
 */
export function shelfBookChoices(
  rows: ShelfBookRow[],
  onDeviceIds: ReadonlySet<string>,
  session: {
    bookTitle?: string;
    authorName?: string;
    /** The file the room already reads, when the host shared one. */
    file?: { name: string; size: number; format: "epub" | "pdf" } | null;
  },
): ShelfBookChoices {
  const visible = rows.filter((row) => !row.hidden);
  const canOpen = (row: ShelfBookRow) => onDeviceIds.has(row.id) || (row.hasServerFile && Boolean(row.file));
  const withDevice = (row: ShelfBookRow): ShelfBook => ({ ...row, onDevice: onDeviceIds.has(row.id) });

  const sameFile = (row: ShelfBookRow) =>
    Boolean(
      session.file &&
        row.file &&
        row.file.name === session.file.name &&
        row.file.size === session.file.size &&
        row.file.format === session.file.format,
    );
  const matches = visible.filter(
    (row) => sameFile(row) || (session.bookTitle ? isSessionBook(row, session.bookTitle, session.authorName) : false),
  );
  // The room's own file wins, then an exact title and author, then a title-only match.
  const exactKey = session.bookTitle ? keyOf(session.bookTitle, session.authorName) : null;
  const rank = (row: ShelfBookRow) => (sameFile(row) ? 2 : row.key === exactKey ? 1 : 0);
  matches.sort((a, b) => rank(b) - rank(a));
  const openable = matches.find(canOpen) ?? null;
  const related = openable ? withDevice(openable) : null;
  const relatedWithoutFile = related ? null : (matches[0] ?? null);

  const others = visible
    .filter((row) => row.id !== related?.id && canOpen(row))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(withDevice);
  return { related, relatedWithoutFile, others };
}
