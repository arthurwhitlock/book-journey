import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Passes a book cover through this site, so the 3D shelf can draw covers from
 * sites that don't allow other sites to read their pictures (many book sites,
 * and many AVIF covers). Only pictures come back: JPEG, PNG, GIF, WebP and AVIF,
 * known by their first bytes rather than by what the other site says.
 */

export const runtime = "nodejs";

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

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

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("url");
  if (!raw || raw.length > 2048) return fail(400);

  let url = await safeUrl(raw);
  if (!url) return fail(400);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      response = await fetch(url, {
        redirect: "manual",
        signal: controller.signal,
        headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" },
      });
      const next = response.headers.get("location");
      if (response.status < 300 || response.status >= 400 || !next) break;
      url = await safeUrl(new URL(next, url).toString());
      if (!url) return fail(400);
      response = null;
    }
    if (!response || !response.ok) return fail(502);

    const bytes = await readCapped(response);
    if (!bytes) return fail(413);
    const type = pictureType(bytes);
    if (!type) return fail(415);

    return new Response(bytes, {
      headers: {
        "Content-Type": type,
        "Content-Length": String(bytes.byteLength),
        // Kept at Vercel's edge, so the same cover is fetched once and not per visit.
        "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch {
    return fail(504);
  } finally {
    clearTimeout(timer);
  }
}
