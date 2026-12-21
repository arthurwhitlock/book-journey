import { NextResponse, type NextRequest } from "next/server";

import {
  parseGutendexPage,
  parseOpenLibraryPage,
  POPULAR_FREE_BOOKS,
  type FreeBookPage,
} from "@/features/freeBooks/gutendex";

/**
 * Searches Project Gutenberg's public-domain books: through the Gutendex API,
 * or, when it is slow or down, through Open Library's search, which lists each
 * book's Gutenberg number. Answers are cached for a day.
 */

export const runtime = "nodejs";
export const maxDuration = 30;

const LANGUAGES: Record<string, string> = {
  en: "eng",
  fr: "fre",
  de: "ger",
  es: "spa",
  it: "ita",
  pt: "por",
  nl: "dut",
  fi: "fin",
};
const OPEN_LIBRARY_PAGE = 24;
const HEADERS = { Accept: "application/json", "User-Agent": "BookJourney/1.0 (+https://bookreading.space)" };

async function fromGutendex(query: string, language: string, page: number): Promise<FreeBookPage> {
  // The trailing slash matters: without it Gutendex answers with a redirect.
  const url = new URL("https://gutendex.com/books/");
  if (query) url.searchParams.set("search", query);
  url.searchParams.set("copyright", "false");
  url.searchParams.set("mime_type", "application/epub");
  if (language in LANGUAGES) url.searchParams.set("languages", language);
  if (page > 1) url.searchParams.set("page", String(page));
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000), next: { revalidate: 86400 } });
  if (!response.ok) throw new Error(`gutendex ${response.status}`);
  return parseGutendexPage(await response.json(), page);
}

async function fromOpenLibrary(query: string, language: string, page: number): Promise<FreeBookPage> {
  const url = new URL("https://openlibrary.org/search.json");
  const parts = [query, "id_project_gutenberg:*"];
  if (LANGUAGES[language]) parts.push(`language:${LANGUAGES[language]}`);
  url.searchParams.set("q", parts.join(" "));
  url.searchParams.set("fields", "title,author_name,id_project_gutenberg,language");
  url.searchParams.set("limit", String(OPEN_LIBRARY_PAGE));
  url.searchParams.set("page", String(page));
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(12000), next: { revalidate: 86400 } });
  if (!response.ok) throw new Error(`openlibrary ${response.status}`);
  return parseOpenLibraryPage(await response.json(), page, OPEN_LIBRARY_PAGE);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, 100);
  const page = Math.min(Math.max(Number.parseInt(params.get("page") ?? "1", 10) || 1, 1), 50);
  const language = params.get("lang") ?? "";
  const cache = { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" };

  try {
    return NextResponse.json(await fromGutendex(query, language, page), { headers: cache });
  } catch (error) {
    console.warn("[free-books] gutendex:", (error as Error).message);
  }
  if (query) {
    try {
      return NextResponse.json(await fromOpenLibrary(query, language, page), { headers: cache });
    } catch (error) {
      console.warn("[free-books] openlibrary:", (error as Error).message);
    }
  } else if (page === 1 && (!language || language === "en")) {
    return NextResponse.json(
      { books: POPULAR_FREE_BOOKS, total: POPULAR_FREE_BOOKS.length, nextPage: null },
      { headers: { "Cache-Control": "public, s-maxage=3600" } },
    );
  }
  return NextResponse.json({ error: "The free book catalog didn't answer. Try again in a moment." }, { status: 502 });
}
