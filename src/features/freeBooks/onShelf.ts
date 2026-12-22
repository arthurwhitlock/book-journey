/** A book on the reader's shelves, as Free books needs it. */
export type ShelfBook = {
  id: string;
  /** Lowercase "title|author" pairs: its own, and the ones it had before a rename. */
  keys: string[];
  /** Set when it was added from Free books. */
  gutenbergId?: number;
  title: string;
  authorName?: string;
  coverUrl?: string;
  hasFile: boolean;
};

const keyOf = (title: string, author?: string) => `${title.trim().toLowerCase()}|${(author ?? "").trim().toLowerCase()}`;

/**
 * Finds a free book on the reader's shelves: by its Gutenberg number first, then by
 * the same title and author. The two catalogs spell some titles differently, so the
 * number is what makes this reliable.
 */
export function shelfFinder(shelf: ShelfBook[]) {
  const byNumber = new Map<number, ShelfBook>();
  const byKey = new Map<string, ShelfBook>();
  for (const book of shelf) if (book.gutenbergId !== undefined) byNumber.set(book.gutenbergId, book);
  // A book's own title and author win over ones another book used to have.
  for (const book of shelf) if (book.keys[0]) byKey.set(book.keys[0], book);
  for (const book of shelf) for (const key of book.keys.slice(1)) if (!byKey.has(key)) byKey.set(key, book);
  return (book: { id: number; title: string; authors: string[] }): ShelfBook | null =>
    byNumber.get(book.id) ?? byKey.get(keyOf(book.title, book.authors[0])) ?? null;
}
