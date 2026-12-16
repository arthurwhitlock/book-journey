"use node";

import { action } from "./_generated/server";
import { v } from "convex/values";

type BookData = { title: string; author?: string; coverUrl?: string; synopsis?: string };

const FETCH_TIMEOUT_MS = 8000;
const PAGE_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; BookJourneyBot/1.0; +https://bookreading.space)",
  Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en,tr;q=0.8",
};

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s{2,}/g, " ").trim();
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

/** Turn &amp;, &#39; and the like back into characters. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const value = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value < 0x110000 ? String.fromCodePoint(value) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

function clean(text: string | undefined | null, max = 300): string | undefined {
  if (!text) return undefined;
  const value = decodeEntities(stripHtml(text)).replace(/\s+/g, " ").trim();
  return value ? value.slice(0, max) : undefined;
}

/** Only http(s) images, made absolute and https, so the browser shows them. */
function cleanImageUrl(raw: string | undefined | null, base?: string): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(decodeEntities(raw.trim()), base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    url.protocol = "https:";
    return url.toString();
  } catch {
    return undefined;
  }
}

function extractOpenLibraryDescription(raw: unknown): string | undefined {
  if (typeof raw === "string" && raw.trim()) return raw.trim().slice(0, 1200);
  if (raw && typeof raw === "object" && "value" in raw) {
    const val = (raw as { value: unknown }).value;
    if (typeof val === "string" && val.trim()) return val.trim().slice(0, 1200);
  }
  return undefined;
}

function isValidIsbn10(isbn: string): boolean {
  if (!/^\d{9}[\dX]$/i.test(isbn)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const ch = isbn[i]!;
    sum += (ch === "X" || ch === "x" ? 10 : Number(ch)) * (10 - i);
  }
  return sum % 11 === 0;
}

function extractIsbn(text: string): string | null {
  const thirteen = text.match(/\b(97[89]\d{10})\b/);
  if (thirteen) return thirteen[1]!;
  // Amazon book pages use the ISBN-10 as their product id: /dp/0141439513
  const ten = text.match(/\/(?:dp|gp\/product|isbn)\/(\d{9}[\dX])\b/i);
  if (ten && isValidIsbn10(ten[1]!)) return ten[1]!.toUpperCase();
  return null;
}

async function get(url: string, headers?: Record<string, string>): Promise<Response | null> {
  try {
    return await fetch(url, { headers, redirect: "follow", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch {
    return null;
  }
}

async function safeJson(res: Response | null): Promise<Record<string, unknown> | null> {
  if (!res?.ok) return null;
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Open Library answers a cover URL even when it has none, so check that one is there. */
async function openLibraryCover(kind: "isbn" | "olid" | "id", key: string): Promise<string | undefined> {
  const url = `https://covers.openlibrary.org/b/${kind}/${encodeURIComponent(key)}-L.jpg?default=false`;
  const res = await get(url);
  if (!res?.ok) return undefined;
  return url.replace("?default=false", "");
}

function googleCover(info: Record<string, unknown> | undefined): string | undefined {
  const links = info?.imageLinks as Record<string, string> | undefined;
  const raw = links?.thumbnail ?? links?.smallThumbnail;
  // A larger image than the default thumbnail, without the folded-page curl.
  return cleanImageUrl(raw?.replace("&edge=curl", "").replace(/zoom=\d/, "zoom=1"));
}

function fromGoogleInfo(info: Record<string, unknown> | undefined): BookData | null {
  if (!info?.title) return null;
  const authors = info.authors as string[] | undefined;
  const rawDesc = info.description;
  const synopsis = typeof rawDesc === "string" && rawDesc.trim() ? clean(rawDesc, 1200) : undefined;
  const subtitle = typeof info.subtitle === "string" ? info.subtitle : undefined;
  return {
    title: clean(subtitle ? `${info.title as string}: ${subtitle}` : (info.title as string)) ?? (info.title as string),
    author: authors?.[0],
    coverUrl: googleCover(info),
    synopsis,
  };
}

async function fromGoogleBooksId(id: string): Promise<BookData | null> {
  const data = await safeJson(await get(`https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(id)}`));
  return fromGoogleInfo(data?.volumeInfo as Record<string, unknown> | undefined);
}

async function searchGoogleBooks(query: string): Promise<BookData | null> {
  const data = await safeJson(
    await get(`https://www.googleapis.com/books/v1/volumes?maxResults=5&q=${encodeURIComponent(query)}`),
  );
  const items = (data?.items as Array<{ volumeInfo?: Record<string, unknown> }> | undefined) ?? [];
  const withCover = items.find((item) => googleCover(item.volumeInfo));
  return fromGoogleInfo((withCover ?? items[0])?.volumeInfo);
}

async function fromOpenLibraryWork(olid: string): Promise<BookData | null> {
  const data = await safeJson(await get(`https://openlibrary.org/works/${olid}.json`));
  if (!data?.title) return null;

  let author: string | undefined;
  const authors = data.authors as Array<{ author: { key: string } }> | undefined;
  const authorKey = authors?.[0]?.author?.key;
  if (authorKey) {
    const ad = await safeJson(await get(`https://openlibrary.org${authorKey}.json`));
    if (ad?.name) author = ad.name as string;
  }
  const covers = data.covers as number[] | undefined;
  const coverId = covers?.find((id) => id > 0);
  const coverUrl = coverId
    ? `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`
    : await openLibraryCover("olid", olid);
  const synopsis = extractOpenLibraryDescription(data.description);
  return { title: data.title as string, author, coverUrl, synopsis };
}

async function fromIsbn(isbn: string): Promise<BookData | null> {
  const [openLibrary, google] = await Promise.all([
    safeJson(await get(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`)),
    searchGoogleBooks(`isbn:${isbn}`),
  ]);
  const book = openLibrary?.[`ISBN:${isbn}`] as Record<string, unknown> | undefined;
  const authors = book?.authors as Array<{ name: string }> | undefined;
  const cover = book?.cover as Record<string, string> | undefined;
  const title = (book?.title as string | undefined) ?? google?.title;
  if (!title) return null;
  return {
    title,
    author: authors?.[0]?.name ?? google?.author,
    coverUrl:
      cleanImageUrl(cover?.large ?? cover?.medium) ?? google?.coverUrl ?? (await openLibraryCover("isbn", isbn)),
    synopsis: google?.synopsis,
  };
}

type PageMeta = Map<string, string>;

/** Every <meta> tag's content, by its property, name or itemprop, whatever the attribute order. */
function readMeta(html: string): PageMeta {
  const meta: PageMeta = new Map();
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs = new Map<string, string>();
    for (const m of tag.matchAll(/([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
      attrs.set(m[1]!.toLowerCase(), m[2] ?? m[3] ?? m[4] ?? "");
    }
    const key = (attrs.get("property") ?? attrs.get("name") ?? attrs.get("itemprop"))?.toLowerCase();
    const content = attrs.get("content");
    if (key && content && !meta.has(key)) meta.set(key, content);
  }
  return meta;
}

/** A schema.org Book (or Product) in the page's JSON-LD, which Goodreads and many shops include. */
function readJsonLdBook(html: string): Record<string, unknown> | null {
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(m[1]!.trim());
    } catch {
      continue;
    }
    const queue: unknown[] = [parsed];
    while (queue.length) {
      const item = queue.shift();
      if (Array.isArray(item)) {
        queue.push(...item);
      } else if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        const type = record["@type"];
        const types = Array.isArray(type) ? type : [type];
        if (types.includes("Book") || types.includes("Product")) return record;
        if (record["@graph"]) queue.push(record["@graph"]);
        if (record.mainEntity) queue.push(record.mainEntity);
      }
    }
  }
  return null;
}

function nameOf(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return nameOf(value[0]);
  if (value && typeof value === "object" && "name" in value) return nameOf((value as { name: unknown }).name);
  return undefined;
}

function imageOf(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return imageOf(value[0]);
  if (value && typeof value === "object" && "url" in value) return imageOf((value as { url: unknown }).url);
  return undefined;
}

async function fromPage(url: string): Promise<BookData | null> {
  const res = await get(url, PAGE_HEADERS);
  if (!res?.ok) return null;
  const type = res.headers.get("content-type") ?? "";
  if (type && !/html|xml/i.test(type)) return null;
  const html = (await res.text()).slice(0, 2_000_000);
  const base = res.url || url;
  const meta = readMeta(html);
  const ld = readJsonLdBook(html);

  const title = clean(
    nameOf(ld?.name) ??
      meta.get("og:title") ??
      meta.get("twitter:title") ??
      html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)?.[1],
  );
  if (!title) return null;

  const description = clean(
    (typeof ld?.description === "string" ? ld.description : undefined) ??
      meta.get("og:description") ??
      meta.get("description") ??
      meta.get("twitter:description"),
    1200,
  );
  const author = clean(
    nameOf(ld?.author) ??
      meta.get("book:author") ??
      meta.get("author") ??
      description?.match(/\bby\s+([A-Z][^.,\n|]{1,60})/)?.[1],
    120,
  );
  const coverUrl = cleanImageUrl(
    imageOf(ld?.image) ??
      meta.get("og:image:secure_url") ??
      meta.get("og:image") ??
      meta.get("twitter:image") ??
      meta.get("twitter:image:src") ??
      html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i)?.[1],
    base,
  );
  // Use the description as a synopsis only when it says something (not just a tagline).
  const synopsis = description && description.length > 80 ? description : undefined;
  const isbn = typeof ld?.isbn === "string" ? ld.isbn.replace(/[^\dX]/gi, "") : undefined;
  return { title, author, coverUrl, synopsis, ...(isbn ? { isbn } : {}) } as BookData;
}

/** Fill a missing cover or author from Google Books, by ISBN when known, else by title. */
async function fillGaps(book: BookData & { isbn?: string }): Promise<BookData> {
  const { isbn, ...rest } = book;
  if (rest.coverUrl && rest.author) return rest;
  const shortTitle = rest.title.split(/\s[|–—-]\s|:\s/)[0]!.trim();
  const query = isbn ? `isbn:${isbn}` : `intitle:${shortTitle}${rest.author ? ` inauthor:${rest.author}` : ""}`;
  const match = await searchGoogleBooks(query);
  return {
    ...rest,
    author: rest.author ?? match?.author,
    coverUrl: rest.coverUrl ?? match?.coverUrl,
    synopsis: rest.synopsis ?? match?.synopsis,
  };
}

export const importBookFromUrl = action({
  args: { url: v.string() },
  handler: async (_ctx, { url }): Promise<BookData | null> => {
    try {
      let parsed: URL;
      try {
        parsed = new URL(url.trim());
      } catch {
        return null;
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
      const { hostname, pathname } = parsed;

      // Open Library: works page
      const olWork = pathname.match(/\/works\/(OL\w+)/i);
      if (hostname.includes("openlibrary.org") && olWork) {
        return await fromOpenLibraryWork(olWork[1]!);
      }

      // Open Library: edition page
      const olEdition = pathname.match(/\/books\/(OL\w+)/i);
      if (hostname.includes("openlibrary.org") && olEdition) {
        const data = await safeJson(await get(`https://openlibrary.org/books/${olEdition[1]!}.json`));
        const worksKey = (data?.works as Array<{ key: string }> | undefined)?.[0]?.key;
        if (worksKey) return await fromOpenLibraryWork(worksKey.replace("/works/", ""));
        return null;
      }

      // Google Books: ?id=... (books.google.*) or /books/edition/<title>/<id> (google.*)
      if (/(^|\.)books\.google\./.test(hostname) || /(^|\.)google\.[a-z.]+$/.test(hostname)) {
        const gid = parsed.searchParams.get("id") ?? pathname.match(/\/books\/edition\/[^/]*\/([\w-]{8,})/)?.[1];
        if (gid) {
          const book = await fromGoogleBooksId(gid);
          if (book) return book;
        }
      }

      // An ISBN in the address (Amazon's /dp/ISBN-10 too)
      const isbn = extractIsbn(url);
      if (isbn) {
        const book = await fromIsbn(isbn);
        if (book) return book;
      }

      // Goodreads, shops and any other page: its JSON-LD and meta tags, then fill the gaps.
      const page = await fromPage(parsed.toString());
      if (!page) return null;
      return await fillGaps(page);
    } catch {
      return null;
    }
  },
});
