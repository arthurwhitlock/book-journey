import { NextResponse, type NextRequest } from "next/server";

import {
  gutendexUrl,
  OPEN_LIBRARY_PAGE,
  openLibraryUrl,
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

const HEADERS = { Accept: "application/json", "User-Agent": "BookJourney/1.0 (+https://bookreading.space)" };

async function fromGutendex(query: string, language: string, page: number): Promise<FreeBookPage> {
  const url = gutendexUrl(query, language, page);
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000), next: { revalidate: 86400 } });
  if (!response.ok) throw new Error(`gutendex ${response.status}`);
  return parseGutendexPage(await response.json(), page);
}

async function fromOpenLibrary(query: string, language: string, page: number): Promise<FreeBookPage> {
  const url = openLibraryUrl(query, language, page);
  const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(12000), next: { revalidate: 86400 } });
  if (!response.ok) throw new Error(`openlibrary ${response.status}`);
  return parseOpenLibraryPage(await response.json(), page, OPEN_LIBRARY_PAGE);
}

/** The message and, for a network failure, its cause, so the logs say why. */
function describe(error: unknown): string {
  const err = error as Error & { cause?: { code?: string; message?: string } };
  const cause = err.cause ? ` (${err.cause.code ?? ""} ${err.cause.message ?? ""})` : "";
  return `${err.message}${cause}`;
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
    console.warn("[free-books] gutendex:", describe(error));
  }
  if (query) {
    try {
      return NextResponse.json(await fromOpenLibrary(query, language, page), { headers: cache });
    } catch (error) {
      console.warn("[free-books] openlibrary:", describe(error));
    }
  } else if (page === 1 && (!language || language === "en")) {
    return NextResponse.json(
      { books: POPULAR_FREE_BOOKS, total: POPULAR_FREE_BOOKS.length, nextPage: null },
      { headers: { "Cache-Control": "public, s-maxage=3600" } },
    );
  }
  return NextResponse.json({ error: "The free book catalog didn't answer. Try again in a moment." }, { status: 502 });
}
