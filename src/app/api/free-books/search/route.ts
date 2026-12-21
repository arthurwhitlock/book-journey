import { NextResponse, type NextRequest } from "next/server";

import { parseGutendexPage } from "@/features/freeBooks/gutendex";

/**
 * Searches Project Gutenberg's public-domain books through the Gutendex API.
 * Answers are cached for a day, so popular searches don't reach Gutendex again.
 */

export const runtime = "nodejs";

const LANGUAGES = new Set(["en", "fr", "de", "es", "it", "pt", "nl", "fi", "tr"]);

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = (params.get("q") ?? "").trim().slice(0, 100);
  const page = Math.min(Math.max(Number.parseInt(params.get("page") ?? "1", 10) || 1, 1), 50);
  const language = params.get("lang") ?? "";

  const upstream = new URL("https://gutendex.com/books");
  if (query) upstream.searchParams.set("search", query);
  upstream.searchParams.set("copyright", "false");
  upstream.searchParams.set("mime_type", "application/epub");
  if (LANGUAGES.has(language)) upstream.searchParams.set("languages", language);
  if (page > 1) upstream.searchParams.set("page", String(page));

  try {
    const response = await fetch(upstream, {
      headers: { Accept: "application/json", "User-Agent": "BookJourney/1.0 (+https://bookreading.space)" },
      signal: AbortSignal.timeout(15000),
      next: { revalidate: 86400 },
    });
    if (!response.ok) {
      return NextResponse.json({ error: "The free book catalog didn't answer. Try again in a moment." }, { status: 502 });
    }
    const result = parseGutendexPage(await response.json(), page);
    return NextResponse.json(result, {
      headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" },
    });
  } catch {
    return NextResponse.json({ error: "The free book catalog didn't answer. Try again in a moment." }, { status: 502 });
  }
}
