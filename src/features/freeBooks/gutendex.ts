/**
 * Free books from Project Gutenberg, found through Gutendex (gutendex.com), a
 * public JSON API over Gutenberg's catalog. Only books Gutenberg marks as not
 * under copyright in the US, and only ones with an EPUB, are listed.
 */

export type FreeBook = {
  id: number;
  title: string;
  authors: string[];
  coverUrl: string | null;
  languages: string[];
  downloads: number;
};

export type FreeBookPage = { books: FreeBook[]; total: number; nextPage: number | null };

type GutendexBook = {
  id?: unknown;
  title?: unknown;
  authors?: Array<{ name?: unknown }>;
  languages?: unknown;
  copyright?: unknown;
  formats?: Record<string, unknown>;
  download_count?: unknown;
};

/** "Austen, Jane" reads better as "Jane Austen". */
export function readableAuthor(name: string): string {
  const parts = name.split(",").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 2 && !/\d/.test(parts[1]!)) return `${parts[1]} ${parts[0]}`;
  return name.trim();
}

function httpsOnGutenberg(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.hostname !== "gutenberg.org" && !url.hostname.endsWith(".gutenberg.org")) return null;
    url.protocol = "https:";
    return url.toString();
  } catch {
    return null;
  }
}

export function parseGutendexPage(body: unknown, page: number): FreeBookPage {
  const data = (body ?? {}) as { count?: unknown; next?: unknown; results?: unknown };
  const results = Array.isArray(data.results) ? (data.results as GutendexBook[]) : [];
  const books: FreeBook[] = [];
  for (const raw of results) {
    if (typeof raw.id !== "number" || !Number.isInteger(raw.id) || raw.id <= 0) continue;
    if (raw.copyright !== false) continue;
    const formats = raw.formats ?? {};
    const hasEpub = Object.keys(formats).some((type) => type.startsWith("application/epub+zip"));
    if (!hasEpub) continue;
    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 200) : "";
    if (!title) continue;
    books.push({
      id: raw.id,
      title,
      authors: (raw.authors ?? [])
        .map((author) => (typeof author?.name === "string" ? readableAuthor(author.name) : ""))
        .filter(Boolean)
        .slice(0, 3),
      coverUrl: httpsOnGutenberg(formats["image/jpeg"]),
      languages: Array.isArray(raw.languages)
        ? raw.languages.filter((lang): lang is string => typeof lang === "string").slice(0, 3)
        : [],
      downloads: typeof raw.download_count === "number" ? raw.download_count : 0,
    });
  }
  return {
    books,
    total: typeof data.count === "number" ? data.count : books.length,
    nextPage: typeof data.next === "string" && data.next ? page + 1 : null,
  };
}
