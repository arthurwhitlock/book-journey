import type { NextRequest } from "next/server";

/**
 * Hands a reader one Project Gutenberg EPUB, for the book they chose to put on
 * their shelf, so they don't have to download and upload the file themselves.
 * Only gutenberg.org is ever asked, for one book by its number, and the answer
 * is cached so the same book is fetched from Gutenberg as rarely as possible.
 */

export const runtime = "nodejs";

const MAX_BYTES = 40 * 1024 * 1024;
const MAX_REDIRECTS = 4;

function onGutenberg(url: URL) {
  return url.protocol === "https:" && (url.hostname === "gutenberg.org" || url.hostname.endsWith(".gutenberg.org"));
}

async function fetchFromGutenberg(start: URL): Promise<Response | null> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": "BookJourney/1.0 (+https://bookreading.space)", Accept: "application/epub+zip" },
      signal: AbortSignal.timeout(20000),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return null;
      const next = new URL(location, url);
      if (!onGutenberg(next)) return null;
      url = next;
      continue;
    }
    return response.ok ? response : null;
  }
  return null;
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,6}$/.test(id)) return new Response("Not found", { status: 404 });

  // Gutenberg's EPUB 3 with pictures, then its older EPUB.
  for (const name of [`${id}.epub3.images`, `${id}.epub.images`]) {
    const response = await fetchFromGutenberg(new URL(`https://www.gutenberg.org/ebooks/${name}`));
    if (!response) continue;
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > MAX_BYTES) return new Response("Too large", { status: 413 });
    const data = await response.arrayBuffer();
    if (data.byteLength > MAX_BYTES) return new Response("Too large", { status: 413 });
    const head = new Uint8Array(data.slice(0, 2));
    // An EPUB is a ZIP file, which starts with "PK".
    if (head[0] !== 0x50 || head[1] !== 0x4b) continue;
    return new Response(data, {
      headers: {
        "Content-Type": "application/epub+zip",
        "Content-Length": String(data.byteLength),
        "Cache-Control": "public, max-age=86400, s-maxage=2592000, immutable",
      },
    });
  }
  return new Response("This book's EPUB couldn't be fetched just now.", { status: 502 });
}
