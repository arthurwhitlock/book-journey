import type { PictureSize } from "./pictureSize";

/**
 * Many saved covers point at a small picture although the same site keeps a larger
 * one. These rules know where, for the sites most covers come from.
 */

/** Addresses that may hold the same cover, larger; the best guess first. */
export function sharperCovers(raw: string): string[] {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return [];
  }
  const { hostname, pathname } = url;
  const out: string[] = [];

  // Google Books: zoom=1 is a thumbnail about 128 pixels wide.
  if (/^books\.google\.[a-z.]+$/.test(hostname) && pathname === "/books/content") {
    const id = url.searchParams.get("id");
    if (id) {
      const large = new URL(url);
      large.searchParams.set("zoom", "0");
      large.searchParams.delete("edge");
      out.push(large.toString());
      out.push(`https://books.google.com/books/publisher/content/images/frontcover/${encodeURIComponent(id)}?fife=w800-h1200`);
    }
  }

  // Open Library: without -S, -M or -L it hands back the picture as it was uploaded.
  if (hostname === "covers.openlibrary.org" && /-[SML]\.jpg$/i.test(pathname)) {
    const original = new URL(url);
    original.pathname = pathname.replace(/-[SML]\.jpg$/i, ".jpg");
    out.push(original.toString());
    if (!/-L\.jpg$/i.test(pathname)) {
      const large = new URL(url);
      large.pathname = pathname.replace(/-[SM]\.jpg$/i, "-L.jpg");
      out.push(large.toString());
    }
  }

  // Amazon and Goodreads: a size such as ._SX98_ sits before the file ending.
  if (/(^|\.)(media-amazon|ssl-images-amazon|images-amazon|gr-assets)\.com$/.test(hostname)) {
    const full = new URL(url);
    full.pathname = pathname
      .replace(/\._[^/]*_(?=\.[a-z]+$)/i, "")
      .replace(/(\/books\/\d+)[sm](?=\/)/, "$1l");
    if (full.pathname !== pathname) out.push(full.toString());
  }

  return out;
}

const GUTENBERG_COVER = /^\/cache\/epub\/(\d+)\/pg\1\.cover\.(?:small|medium)\.jpg$/;

/** For a Project Gutenberg cover: the book's page, which names its full cover, and the cover Gutenberg draws itself. */
export function gutenbergSource(raw: string): { page: string; drawn: string } | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.hostname !== "gutenberg.org" && !url.hostname.endsWith(".gutenberg.org")) return null;
  const id = url.pathname.match(GUTENBERG_COVER)?.[1];
  if (!id) return null;
  const folder = `https://www.gutenberg.org/cache/epub/${id}/`;
  return { page: `${folder}pg${id}-images.html`, drawn: `${folder}${id}-cover.png` };
}

/** The cover picture named near the top of a Gutenberg book page, kept inside that book's own folder. */
export function coverNamedIn(html: string, page: string): string | null {
  const name = html.match(/\b(?:href|src)\s*=\s*["']([^"']*cover[^"'/]*\.(?:jpe?g|png|webp))["']/i)?.[1];
  if (!name) return null;
  try {
    const url = new URL(name, page);
    const folder = page.slice(0, page.lastIndexOf("/") + 1);
    return url.toString().startsWith(folder) ? url.toString() : null;
  } catch {
    return null;
  }
}

type Picture = { type: string; size: PictureSize | null };

/**
 * Whether `found` is the same cover as `saved`, only larger. Sites answer with a
 * stand-in ("image not available") when they have no larger picture, so its shape
 * has to match, and Google's stand-in is a PNG where its covers are JPEGs.
 */
export function isSharper(saved: Picture, found: Picture, google = false): boolean {
  if (!saved.size || !found.size) return false;
  if (google && found.type === "image/png" && saved.type !== "image/png") return false;
  if (found.size.width < saved.size.width * 1.2) return false;
  const savedShape = saved.size.width / saved.size.height;
  const foundShape = found.size.width / found.size.height;
  return Math.abs(foundShape / savedShape - 1) < 0.04;
}
