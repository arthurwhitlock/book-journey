import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { pictureSize, type PictureSize } from "./pictureSize";
import { coverNamedIn, gutenbergSource, isSharper, sharperCovers } from "./sharperCovers";

/**
 * Passes a book cover through this site, so the 3D shelf can draw covers from
 * sites that don't allow other sites to read their pictures (many book sites,
 * and many AVIF covers). Only pictures come back: JPEG, PNG, GIF, WebP and AVIF,
 * known by their first bytes rather than by what the other site says.
 *
 * With `best=1` it looks for a larger picture of the same cover first (many saved
 * covers are thumbnails) and falls back to the saved one.
 */

export const runtime = "nodejs";

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
/** With best=1: how long to look for a larger picture, and when the saved one is large enough already. */
const BEST_TIMEOUT_MS = 7000;
const SHARP_WIDTH = 800;
/** A larger picture past this is slow to load on a shelf full of books. */
const MAX_BEST_BYTES = 4 * 1024 * 1024;
/** How much of a book page is read to find its cover's name. */
const PAGE_HEAD_BYTES = 48 * 1024;

function privateAddress(address: string) {
  const v = isIP(address);
  if (v === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  if (v === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith("::ffff:")) return privateAddress(lower.slice(7));
    return (
      lower === "::" ||
      lower === "::1" ||
      lower.startsWith("fc") ||
      lower.startsWith("fd") ||
      lower.startsWith("fe80") ||
      lower.startsWith("ff")
    );
  }
  return true;
}

async function safeUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || /\.(localhost|local|internal)$/i.test(host)) return null;
  if (isIP(host)) return privateAddress(host) ? null : url;
  try {
    const addresses = await lookup(host, { all: true });
    if (!addresses.length || addresses.some((entry) => privateAddress(entry.address))) return null;
  } catch {
    return null;
  }
  return url;
}

function pictureType(bytes: Uint8Array) {
  const text = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && text(1, 4) === "PNG") return "image/png";
  if (text(0, 4) === "GIF8") return "image/gif";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  if (text(4, 8) === "ftyp" && /^avi[fs]$/.test(text(8, 12))) return "image/avif";
  return null;
}

async function readCapped(response: Response) {
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_BYTES) return null;
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function fail(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "public, max-age=300" } });
}

type Fetched = { bytes: Uint8Array<ArrayBuffer>; type: string; size: PictureSize | null };

/** Fetches a public address, checking every redirect too; null when it isn't allowed. */
async function fetchPublic(raw: string, signal: AbortSignal, accept: string): Promise<Response | null> {
  let url = await safeUrl(raw);
  for (let hop = 0; url && hop <= MAX_REDIRECTS; hop++) {
    const response: Response = await fetch(url, { redirect: "manual", signal, headers: { Accept: accept } });
    const next = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !next) return response;
    url = await safeUrl(new URL(next, url).toString());
  }
  return null;
}

/** The picture at an address, or the status to answer with. */
async function fetchPicture(raw: string, signal: AbortSignal): Promise<Fetched | number> {
  const response = await fetchPublic(raw, signal, "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8");
  if (!response) return 400;
  if (!response.ok) return 502;
  const bytes = await readCapped(response);
  if (!bytes) return 413;
  const type = pictureType(bytes);
  if (!type) return 415;
  return { bytes, type, size: pictureSize(bytes, type) };
}

/** The first part of a web page, enough for its <head>. */
async function readPageHead(raw: string, signal: AbortSignal) {
  const response = await fetchPublic(raw, signal, "text/html");
  if (!response?.ok || !response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = "";
  while (html.length < PAGE_HEAD_BYTES) {
    const { done, value } = await reader.read();
    if (done) return html;
    html += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return html;
}

/** A larger picture of the same cover, or null when the site has none. */
async function findSharper(raw: string, saved: Fetched): Promise<Fetched | null> {
  if (!saved.size || saved.size.width >= SHARP_WIDTH) return null;
  const signal = AbortSignal.timeout(BEST_TIMEOUT_MS);
  const google = /^https?:\/\/books\.google\./i.test(raw);
  try {
    const candidates = sharperCovers(raw);
    const gutenberg = gutenbergSource(raw);
    if (gutenberg) {
      const named = coverNamedIn(await readPageHead(gutenberg.page, signal).catch(() => ""), gutenberg.page);
      if (named) candidates.push(named);
      candidates.push(gutenberg.drawn);
    }
    for (const candidate of candidates) {
      const found = await fetchPicture(candidate, signal);
      if (typeof found === "number" || found.bytes.byteLength > MAX_BEST_BYTES) continue;
      if (isSharper(saved, found, google)) return found;
    }
  } catch {
    // Too slow or unreachable: the saved picture does.
  }
  return null;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const raw = params.get("url");
  if (!raw || raw.length > 2048) return fail(400);

  try {
    const saved = await fetchPicture(raw, AbortSignal.timeout(TIMEOUT_MS));
    if (typeof saved === "number") return fail(saved);
    const sharper = params.get("best") === "1" ? await findSharper(raw, saved) : null;
    const { bytes, type, size } = sharper ?? saved;

    return new Response(bytes, {
      headers: {
        "Content-Type": type,
        "Content-Length": String(bytes.byteLength),
        // Kept at Vercel's edge, so the same cover is fetched once and not per visit.
        "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
        ...(size ? { "X-Cover-Size": `${size.width}x${size.height}` } : {}),
      },
    });
  } catch {
    return fail(504);
  }
}
