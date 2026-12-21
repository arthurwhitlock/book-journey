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

/** Gutenberg's own cover picture for a book number. */
export function gutenbergCover(id: number): string {
  return `https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg`;
}

type OpenLibraryDoc = {
  title?: unknown;
  author_name?: unknown;
  id_project_gutenberg?: unknown;
  language?: unknown;
};

/**
 * Open Library's search lists the Project Gutenberg number of books Gutenberg
 * has. Used when Gutendex is slow or down; every book still comes from Gutenberg.
 */
export function parseOpenLibraryPage(body: unknown, page: number, pageSize: number): FreeBookPage {
  const data = (body ?? {}) as { numFound?: unknown; docs?: unknown };
  const docs = Array.isArray(data.docs) ? (data.docs as OpenLibraryDoc[]) : [];
  const books: FreeBook[] = [];
  const seen = new Set<number>();
  for (const doc of docs) {
    const ids = Array.isArray(doc.id_project_gutenberg) ? doc.id_project_gutenberg : [];
    const id = ids.map((raw) => Number(raw)).find((value) => Number.isInteger(value) && value > 0 && value < 1_000_000);
    if (!id || seen.has(id)) continue;
    const title = typeof doc.title === "string" ? doc.title.trim().slice(0, 200) : "";
    if (!title) continue;
    seen.add(id);
    books.push({
      id,
      title,
      authors: Array.isArray(doc.author_name)
        ? doc.author_name.filter((name): name is string => typeof name === "string").slice(0, 3)
        : [],
      coverUrl: gutenbergCover(id),
      languages: Array.isArray(doc.language)
        ? doc.language.filter((lang): lang is string => typeof lang === "string").slice(0, 3)
        : [],
      downloads: 0,
    });
  }
  const total = typeof data.numFound === "number" ? data.numFound : books.length;
  return { books, total, nextPage: page * pageSize < total ? page + 1 : null };
}

/** Well-loved classics shown before anyone searches, so the page opens full even if a catalog is slow. */
export const POPULAR_FREE_BOOKS: FreeBook[] = (
  [
    [1342, "Pride and Prejudice", "Jane Austen"],
    [84, "Frankenstein; Or, The Modern Prometheus", "Mary Wollstonecraft Shelley"],
    [11, "Alice's Adventures in Wonderland", "Lewis Carroll"],
    [1661, "The Adventures of Sherlock Holmes", "Arthur Conan Doyle"],
    [2701, "Moby Dick; Or, The Whale", "Herman Melville"],
    [1513, "Romeo and Juliet", "William Shakespeare"],
    [345, "Dracula", "Bram Stoker"],
    [98, "A Tale of Two Cities", "Charles Dickens"],
    [174, "The Picture of Dorian Gray", "Oscar Wilde"],
    [1260, "Jane Eyre: An Autobiography", "Charlotte Brontë"],
    [768, "Wuthering Heights", "Emily Brontë"],
    [2600, "War and Peace", "Leo Tolstoy"],
    [2554, "Crime and Punishment", "Fyodor Dostoyevsky"],
    [1184, "The Count of Monte Cristo", "Alexandre Dumas"],
    [120, "Treasure Island", "Robert Louis Stevenson"],
    [158, "Emma", "Jane Austen"],
    [76, "Adventures of Huckleberry Finn", "Mark Twain"],
    [36, "The War of the Worlds", "H. G. Wells"],
    [35, "The Time Machine", "H. G. Wells"],
    [5200, "Metamorphosis", "Franz Kafka"],
    [1400, "Great Expectations", "Charles Dickens"],
    [161, "Sense and Sensibility", "Jane Austen"],
    [16, "Peter Pan", "J. M. Barrie"],
    [113, "The Secret Garden", "Frances Hodgson Burnett"],
  ] as const
).map(([id, title, author]) => ({
  id,
  title,
  authors: [author],
  coverUrl: gutenbergCover(id),
  languages: ["en"],
  downloads: 0,
}));

const OPEN_LIBRARY_LANGUAGES: Record<string, string> = {
  en: "eng",
  fr: "fre",
  de: "ger",
  es: "spa",
  it: "ita",
  pt: "por",
  nl: "dut",
  fi: "fin",
};

/** Books per page when searching through Open Library. */
export const OPEN_LIBRARY_PAGE = 24;

/** Gutendex search for public-domain EPUBs. The trailing slash avoids a redirect. */
export function gutendexUrl(query: string, language: string, page: number): URL {
  const url = new URL("https://gutendex.com/books/");
  if (query) url.searchParams.set("search", query);
  url.searchParams.set("copyright", "false");
  url.searchParams.set("mime_type", "application/epub");
  if (language in OPEN_LIBRARY_LANGUAGES) url.searchParams.set("languages", language);
  if (page > 1) url.searchParams.set("page", String(page));
  return url;
}

/** Open Library search limited to books that have a Project Gutenberg number. */
export function openLibraryUrl(query: string, language: string, page: number): URL {
  const url = new URL("https://openlibrary.org/search.json");
  const parts = [query, "id_project_gutenberg:*"];
  if (OPEN_LIBRARY_LANGUAGES[language]) parts.push(`language:${OPEN_LIBRARY_LANGUAGES[language]}`);
  url.searchParams.set("q", parts.join(" "));
  url.searchParams.set("fields", "title,author_name,id_project_gutenberg,language");
  url.searchParams.set("limit", String(OPEN_LIBRARY_PAGE));
  url.searchParams.set("page", String(page));
  return url;
}

/**
 * Searches straight from the browser, for when the site's own search can't
 * reach the catalogs. Both catalogs allow this; tries Open Library first.
 */
export async function searchFromBrowser(query: string, language: string, page: number): Promise<FreeBookPage> {
  try {
    const response = await fetch(openLibraryUrl(query, language, page), { signal: AbortSignal.timeout(12000) });
    if (response.ok) return parseOpenLibraryPage(await response.json(), page, OPEN_LIBRARY_PAGE);
  } catch {
    // Fall through to Gutendex.
  }
  const response = await fetch(gutendexUrl(query, language, page), { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("The free book catalog didn't answer. Try again in a moment.");
  return parseGutendexPage(await response.json(), page);
}
