import type { FunctionReturnType } from "convex/server";

import type { api } from "../../../../convex/_generated/api";
import { PICTURE_ATTR, SPLIT_ATTR } from "./cutBook";
import { ROOM_BLOCK_ATTR, roomBlocks } from "./passage";

/**
 * The room's book for someone without its file: the pages around the part being read, as the
 * server gives them (convex/roomBook.ts). The reader shows them like any other book.
 */
type Answer = NonNullable<FunctionReturnType<typeof api.roomBook.getRoomPagesServer>>;
export type RoomPdfPages = Extract<Answer, { format: "pdf" }>;
export type RoomEpubPages = Extract<Answer, { format: "epub" }>;
export type RoomBookLook = NonNullable<FunctionReturnType<typeof api.roomBook.getRoomBookLookServer>>;
/** What a reader needs to show them: the pages, and how the whole book looks. */
export type RoomPages = { title: string; look: RoomBookLook; pages: Answer };

const HIDDEN = "display: none !important";

function parse(html: string) {
  return new DOMParser().parseFromString(html, "application/xhtml+xml").documentElement;
}

/** Puts what follows after `into`, and closes the elements a cut went through. */
function join(into: Element, next: Element) {
  const last = into.lastChild as Element | null;
  const first = next.firstChild as Element | null;
  if (last?.nodeType === 1 && first?.nodeType === 1) {
    const split = last.getAttribute(SPLIT_ATTR);
    if (split !== null && split === first.getAttribute(SPLIT_ATTR)) {
      join(last, first);
      first.remove();
    }
  }
  for (const child of Array.from(next.childNodes)) into.appendChild(into.ownerDocument.importNode(child, true));
}

/**
 * The body of one of the book's files with only the pieces that are here. Paragraphs and
 * words before them are there as empty stand-ins, so every number means the same as in the
 * whole book.
 */
export function joinPieces(pieces: readonly { block: number; word: number; html: string }[]): Element | null {
  const [first, ...others] = pieces;
  if (!first) return null;
  const body = parse(first.html);
  for (const piece of others) join(body, parse(piece.html));
  const doc = body.ownerDocument;
  if (first.word > 0) {
    const [cut] = roomBlocks(body);
    const words = doc.createElementNS(body.namespaceURI, "span");
    words.setAttribute("style", HIDDEN);
    words.textContent = "– ".repeat(first.word);
    cut?.insertBefore(words, cut.firstChild);
  }
  const before = doc.createDocumentFragment();
  for (let block = 0; block < first.block; block += 1) {
    const standIn = doc.createElementNS(body.namespaceURI, "p");
    standIn.setAttribute(ROOM_BLOCK_ATTR, String(block));
    standIn.setAttribute("style", HIDDEN);
    before.appendChild(standIn);
  }
  body.insertBefore(before, body.firstChild);
  return body;
}

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const sectionFile = (section: number) => `s${section}.xhtml`;

const PICTURE_TIMEOUT_MS = 6000;
const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};
const XLINK = "http://www.w3.org/1999/xlink";

async function loadPicture(url: string): Promise<{ data: ArrayBuffer; type: string } | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(PICTURE_TIMEOUT_MS) });
    const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim();
    return response.ok && type in IMAGE_TYPES ? { data: await response.arrayBuffer(), type } : null;
  } catch {
    // The page shows without it.
    return null;
  }
}

/**
 * A small EPUB with the pages that are here, for the same reader that shows whole books.
 * All the book's files are in it, so they keep their numbers, but the others are empty and
 * out of the page-by-page order.
 */
export async function buildRoomEpub({ title, look }: Omit<RoomPages, "pages">, pages: RoomEpubPages): Promise<ArrayBuffer> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  );

  const pictures = new Map<number, string>();
  const items: string[] = [];
  await Promise.all(
    pages.pictures.map(async ({ number, url }) => {
      const picture = url ? await loadPicture(url) : null;
      if (!picture) return;
      const name = `p${number}.${IMAGE_TYPES[picture.type]}`;
      pictures.set(number, name);
      zip.file(name, picture.data);
      items.push(`<item id="p${number}" href="${name}" media-type="${picture.type}"/>`);
    }),
  );
  look.css.forEach((css, index) => {
    zip.file(`c${index}.css`, css);
    items.push(`<item id="c${index}" href="c${index}.css" media-type="text/css"/>`);
  });

  const shown = new Map<number, RoomEpubPages["pieces"]>();
  for (const piece of pages.pieces) shown.set(piece.section, [...(shown.get(piece.section) ?? []), piece]);
  const order: string[] = [];
  for (let section = 0; section < look.sections; section += 1) {
    const body = joinPieces(shown.get(section) ?? []);
    body?.querySelectorAll(`[${PICTURE_ATTR}]`).forEach((element) => {
      const name = pictures.get(Number(element.getAttribute(PICTURE_ATTR)));
      if (!name) return;
      if (element.localName.toLowerCase() === "img") element.setAttribute("src", name);
      else element.setAttributeNS(XLINK, "xlink:href", name);
    });
    const links = (look.sheets[section] ?? [])
      .map((sheet) => `<link rel="stylesheet" type="text/css" href="c${sheet}.css"/>`)
      .join("");
    zip.file(
      sectionFile(section),
      `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${escapeXml(title)}</title>${body ? links : ""}</head>${
        body ? new XMLSerializer().serializeToString(body) : "<body></body>"
      }</html>`,
    );
    items.push(`<item id="s${section}" href="${sectionFile(section)}" media-type="application/xhtml+xml"/>`);
    order.push(`<itemref idref="s${section}"${body ? "" : ' linear="no"'}/>`);
  }

  const entries = look.toc
    .flatMap(({ label, section, block, anchor }) => {
      const here = shown.get(section);
      // Chapters further on in this file aren't here; one that began before these pages is
      // the chapter they start in.
      if (here && block >= here.at(-1)!.block + here.at(-1)!.count) return [];
      const address = `${sectionFile(section)}${anchor && here && block >= here[0]!.block ? `#${anchor}` : ""}`;
      return `<li><a href="${escapeXml(address)}">${escapeXml(label)}</a></li>`;
    })
    .join("");
  zip.file(
    "nav.xhtml",
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${entries}</ol></nav></body></html>`,
  );
  items.push(`<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`);
  zip.file(
    "book.opf",
    `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">room</dc:identifier><dc:title>${escapeXml(title)}</dc:title><dc:language>${escapeXml(look.language ?? "")}</dc:language></metadata><manifest>${items.join("")}</manifest><spine>${order.join("")}</spine></package>`,
  );
  return await zip.generateAsync({ type: "arraybuffer" });
}

/** The text of the pages that are here, a paragraph at a time, for the book on the shelf. */
export function roomParagraphs(pages: Answer): { section: number; block: number; text: string; heading: boolean }[] {
  const clean = (text: string) => text.replace(/\s+/g, " ").trim();
  if (pages.format === "pdf") {
    return pages.pages.flatMap(({ number, text }) =>
      text
        .split(/\n\s*\n/)
        .map(clean)
        .filter(Boolean)
        .map((line) => ({ section: 0, block: number, text: line, heading: false })),
    );
  }
  const found: ReturnType<typeof roomParagraphs> = [];
  for (const piece of pages.pieces) {
    const headings = new Set(piece.headings);
    for (const element of roomBlocks(parse(piece.html))) {
      const block = Number(element.getAttribute(ROOM_BLOCK_ATTR));
      const text = clean(element.textContent ?? "");
      if (!text) continue;
      const last = found.at(-1);
      // The rest of a paragraph that a cut went through.
      if (last && last.section === piece.section && last.block === block) last.text = `${last.text} ${text}`;
      else found.push({ section: piece.section, block, text, heading: headings.has(block) });
    }
  }
  return found;
}
