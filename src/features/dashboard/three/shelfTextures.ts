"use client";

import * as THREE from "three";

/** Pictures for the dashboard's 3D books, drawn on canvases: spines, covers and first pages. */

export type PageButton = { id: string; label: string; primary?: boolean };

/** A button drawn on a page, in the page's texture coordinates (0..1, v from the bottom). */
export type PageHitBox = { id: string; u0: number; u1: number; v0: number; v1: number };

function displayFont() {
  if (typeof document === "undefined") return "Georgia, serif";
  const fromNext = getComputedStyle(document.documentElement).getPropertyValue("--font-display-serif").trim();
  return fromNext ? `${fromNext}, Georgia, serif` : "Georgia, serif";
}

function bodyFont() {
  if (typeof document === "undefined") return "system-ui, sans-serif";
  const fromNext = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-sans").trim();
  return fromNext ? `${fromNext}, system-ui, sans-serif` : "system-ui, sans-serif";
}

function makeTexture(canvas: HTMLCanvasElement) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Text colour that reads on a given background. */
export function inkFor(background: string) {
  const c = new THREE.Color(background);
  const luminance = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return luminance > 0.45 ? "#2a1d12" : "#f3e7cf";
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth || !line) {
      line = next;
    } else {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines && words.join(" ") !== lines.join(" ")) {
    let last = lines[maxLines - 1]!;
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

function shade(color: string, amount: number) {
  const c = new THREE.Color(color);
  if (amount < 0) c.multiplyScalar(1 + amount);
  else c.lerp(new THREE.Color("#ffffff"), amount);
  return `#${c.getHexString()}`;
}

/**
 * The spine, read from top to bottom like most printed books. It wraps round a
 * curved spine, so the sides are shaded darker and raised bands catch the light.
 */
export function makeSpineTexture({
  title,
  color,
  live,
  accent,
}: {
  title: string;
  color: string;
  live?: boolean;
  accent: string;
}) {
  const w = 160;
  const h = 960;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const ink = inkFor(color);
  const lightInk = ink !== "#2a1d12";

  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);

  // cloth weave
  for (let y = 0; y < h; y += 2) {
    ctx.globalAlpha = 0.035 + ((y * 7) % 5) * 0.006;
    ctx.fillStyle = (y / 2) % 2 === 0 ? "#000" : "#fff";
    ctx.fillRect(0, y, w, 1);
  }
  for (let x = 0; x < w; x += 3) {
    ctx.globalAlpha = 0.025;
    ctx.fillStyle = x % 6 === 0 ? "#000" : "#fff";
    ctx.fillRect(x, 0, 1, h);
  }
  ctx.globalAlpha = 1;

  // wear at the head and tail
  const wear = ctx.createLinearGradient(0, 0, 0, h);
  wear.addColorStop(0, "rgba(0,0,0,0.28)");
  wear.addColorStop(0.03, "rgba(0,0,0,0)");
  wear.addColorStop(0.97, "rgba(0,0,0,0)");
  wear.addColorStop(1, "rgba(0,0,0,0.3)");
  ctx.fillStyle = wear;
  ctx.fillRect(0, 0, w, h);

  // raised bands: a dark groove under a light ridge
  const band = (y: number) => {
    const g = ctx.createLinearGradient(0, y - 7, 0, y + 7);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.35, "rgba(255,255,255,0.22)");
    g.addColorStop(0.6, "rgba(0,0,0,0.32)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 7, w, 14);
  };
  band(70);
  band(h - 78);

  // gilt rules beside the bands
  const gilt = ctx.createLinearGradient(0, 0, w, 0);
  gilt.addColorStop(0, shade(accent, -0.35));
  gilt.addColorStop(0.5, shade(accent, 0.35));
  gilt.addColorStop(1, shade(accent, -0.35));
  ctx.fillStyle = gilt;
  for (const y of [48, 54, 92, h - 100, h - 56, h - 50]) ctx.fillRect(14, y, w - 28, 2.5);

  // title, set in the middle of the spine with a soft shadow so it reads at a distance
  ctx.save();
  ctx.translate(w / 2, 118);
  ctx.rotate(Math.PI / 2);
  ctx.textBaseline = "middle";
  const room = h - 250;
  let size = 64;
  ctx.font = `600 ${size}px ${displayFont()}`;
  while (ctx.measureText(title).width > room && size > 40) {
    size -= 2;
    ctx.font = `600 ${size}px ${displayFont()}`;
  }
  let text = title;
  if (ctx.measureText(text).width > room) {
    // a long title goes onto two lines before it is cut
    ctx.font = `600 ${size - 8}px ${displayFont()}`;
    const lines = wrapLines(ctx, title, room, 2);
    const gap = size * 0.5;
    lines.forEach((line, i) => {
      const y = (i - (lines.length - 1) / 2) * gap * 1.9;
      ctx.fillStyle = lightInk ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.35)";
      ctx.fillText(line, 2, y + 2);
      ctx.fillStyle = ink;
      ctx.fillText(line, 0, y);
    });
    text = "";
  }
  if (text) {
    ctx.fillStyle = lightInk ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.35)";
    ctx.fillText(text, 2, 2);
    ctx.fillStyle = ink;
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();

  if (live) {
    ctx.fillStyle = "#3fbf7f";
    ctx.beginPath();
    ctx.arc(w / 2, h - 132, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // the curve: darker toward both edges, a soft highlight off-centre
  const round = ctx.createLinearGradient(0, 0, w, 0);
  round.addColorStop(0, "rgba(0,0,0,0.42)");
  round.addColorStop(0.18, "rgba(0,0,0,0.08)");
  round.addColorStop(0.4, "rgba(255,255,255,0.07)");
  round.addColorStop(0.62, "rgba(0,0,0,0)");
  round.addColorStop(0.84, "rgba(0,0,0,0.1)");
  round.addColorStop(1, "rgba(0,0,0,0.45)");
  ctx.fillStyle = round;
  ctx.fillRect(0, 0, w, h);

  const texture = makeTexture(canvas);
  texture.anisotropy = 8;
  return texture;
}

/** The edges of the pages: fine paper lines that run parallel to the covers. */
let pageEdgeTexture: THREE.CanvasTexture | null = null;
export function getPageEdgeTexture() {
  if (pageEdgeTexture) return pageEdgeTexture;
  const w = 256;
  const h = 16;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#efe4cc";
  ctx.fillRect(0, 0, w, h);
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let x = 0; x < w; x += 1) {
    const r = rand();
    ctx.fillStyle = r > 0.55 ? `rgba(120,96,60,${0.08 + r * 0.12})` : `rgba(255,252,240,${0.15 + r * 0.2})`;
    ctx.fillRect(x, 0, 1, h);
  }
  // shade toward the boards
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, "rgba(60,40,20,0.25)");
  g.addColorStop(0.08, "rgba(60,40,20,0)");
  g.addColorStop(0.92, "rgba(60,40,20,0)");
  g.addColorStop(1, "rgba(60,40,20,0.25)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  pageEdgeTexture = makeTexture(canvas);
  pageEdgeTexture.anisotropy = 8;
  return pageEdgeTexture;
}

/** The front cover. Draws the book's own cover image when the site allows it. */
export function makeCoverTexture({
  title,
  subtitle,
  color,
  accent,
  badge,
  coverUrl,
  onUpdate,
}: {
  title: string;
  subtitle?: string;
  color: string;
  accent: string;
  badge?: string;
  coverUrl?: string;
  onUpdate: () => void;
}) {
  const w = 512;
  const h = 944;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const ink = inkFor(color);

  function drawPlain() {
    const gradient = ctx.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, new THREE.Color(color).multiplyScalar(0.78).getStyle());
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.strokeRect(30, 30, w - 60, h - 60);
    ctx.lineWidth = 1;
    ctx.strokeRect(42, 42, w - 84, h - 84);
    ctx.fillStyle = ink;
    ctx.textAlign = "center";
    ctx.font = `500 56px ${displayFont()}`;
    const lines = wrapLines(ctx, title, w - 140, 5);
    const top = h * 0.36 - (lines.length - 1) * 34;
    lines.forEach((line, i) => ctx.fillText(line, w / 2, top + i * 68));
    if (subtitle) {
      ctx.font = `italic 30px ${displayFont()}`;
      ctx.globalAlpha = 0.85;
      wrapLines(ctx, subtitle, w - 140, 2).forEach((line, i) =>
        ctx.fillText(line, w / 2, top + lines.length * 68 + 30 + i * 38),
      );
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = accent;
    ctx.fillRect(w / 2 - 40, h - 150, 80, 2);
    ctx.fillStyle = ink;
    ctx.font = `600 18px ${bodyFont()}`;
    ctx.globalAlpha = 0.7;
    ctx.fillText("BOOKJOURNEY", w / 2, h - 110);
    ctx.globalAlpha = 1;
  }

  function drawBadge() {
    if (!badge) return;
    ctx.font = `700 20px ${bodyFont()}`;
    const width = ctx.measureText(badge).width + 28;
    ctx.fillStyle = "#2f8f5f";
    ctx.fillRect(w - width - 40, 52, width, 36);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.fillText(badge, w - width / 2 - 40, 77);
  }

  drawPlain();
  drawBadge();
  const texture = makeTexture(canvas);

  if (coverUrl) {
    // First straight from the cover's site. Many sites (and many AVIF covers) don't
    // let other sites read their pictures, so then once more through our own
    // /api/cover, which hands the same picture back from this site.
    const sources = [coverUrl];
    if (/^https?:\/\//i.test(coverUrl)) sources.push(`/api/cover?url=${encodeURIComponent(coverUrl)}`);
    const tryNext = (index: number) => {
      const src = sources[index];
      if (!src) return;
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.referrerPolicy = "no-referrer";
      image.decoding = "async";
      image.onerror = () => tryNext(index + 1);
      image.onload = () => {
        try {
          if (!image.width || !image.height) throw new Error("empty");
          const scale = Math.max(w / image.width, h / image.height);
          const dw = image.width * scale;
          const dh = image.height * scale;
          ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
          drawBadge();
          // Reading back throws when the site did not allow it; then try the next source.
          ctx.getImageData(0, 0, 1, 1);
          texture.needsUpdate = true;
          onUpdate();
        } catch {
          drawPlain();
          drawBadge();
          texture.needsUpdate = true;
          onUpdate();
          tryNext(index + 1);
        }
      };
      image.src = src;
    };
    tryNext(0);
  }
  return texture;
}

/**
 * The first page, seen when the book is opened: what the book is, and buttons
 * to act on it. Returns where each button sits so a click on the page can find it.
 */
export function makePageTexture({
  heading,
  title,
  lines,
  buttons,
  accent,
  side = "right",
}: {
  heading: string;
  title: string;
  lines: string[];
  buttons: PageButton[];
  accent: string;
  /** Which page of the open spread this is; the shading falls towards the spine. */
  side?: "left" | "right";
}) {
  const w = PAGE_W;
  const h = PAGE_H;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  paintPaper(ctx, side);

  const ink = "#2a1d12";
  const margin = 56;
  ctx.textAlign = "left";
  ctx.fillStyle = "#7a5a3a";
  ctx.font = `600 18px ${bodyFont()}`;
  ctx.fillText(heading.toUpperCase(), margin, 92);
  ctx.fillStyle = accent;
  ctx.fillRect(margin, 108, 48, 2);

  ctx.fillStyle = ink;
  ctx.font = `500 44px ${displayFont()}`;
  const titleLines = wrapLines(ctx, title, w - margin * 2, 3);
  titleLines.forEach((line, i) => ctx.fillText(line, margin, 172 + i * 52));
  let y = 172 + titleLines.length * 52 + 18;

  // The main button takes a whole row; the others share rows in pairs.
  const rows: PageButton[][] = [];
  for (const button of buttons) {
    const last = rows[rows.length - 1];
    if (!button.primary && last?.length === 1 && !last[0]!.primary) last.push(button);
    else rows.push([button]);
  }
  const boxes: PageHitBox[] = [];
  const buttonH = 58;
  const gap = 14;
  const top = h - 104 - rows.length * (buttonH + gap);

  ctx.font = `400 24px ${bodyFont()}`;
  ctx.fillStyle = "#4a3828";
  for (const text of lines) {
    const wrapped = wrapLines(ctx, text, w - margin * 2, 3);
    // A line that would run into the buttons is left out whole.
    if (y + (wrapped.length - 1) * 34 > top - 28) break;
    for (const line of wrapped) {
      ctx.fillText(line, margin, y);
      y += 34;
    }
    y += 10;
  }

  const placed = rows.flatMap((row, r) => {
    const buttonW = (w - margin * 2 - gap * (row.length - 1)) / row.length;
    return row.map((button, c) => ({
      button,
      x0: margin + c * (buttonW + gap),
      buttonW,
      by: top + r * (buttonH + gap),
      fontSize: row.length > 1 ? 21 : 24,
    }));
  });
  for (const { button, x0, buttonW, by, fontSize } of placed) {
    const x1 = x0 + buttonW;
    ctx.fillStyle = button.primary ? "#2a1d12" : "rgba(0,0,0,0)";
    ctx.strokeStyle = "#2a1d12";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x0, by, x1 - x0, buttonH, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = button.primary ? "#f4ecdb" : ink;
    ctx.font = `600 ${fontSize}px ${bodyFont()}`;
    ctx.textAlign = "center";
    ctx.fillText(button.label, x0 + buttonW / 2, by + buttonH / 2 + 8);
    ctx.textAlign = "left";
    boxes.push({ id: button.id, u0: x0 / w, u1: x1 / w, v0: 1 - (by + buttonH) / h, v1: 1 - by / h });
  }
  return { texture: makeTexture(canvas), boxes };
}

const PAGE_W = 512;
const PAGE_H = 944;

/** Paper with a little grain and shading towards the spine. */
function paintPaper(ctx: CanvasRenderingContext2D, side: "left" | "right") {
  const w = PAGE_W;
  const h = PAGE_H;
  ctx.fillStyle = "#f4ecdb";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i += 1) {
    const x = (i * 73.13) % w;
    const y = (i * 151.7) % h;
    ctx.fillStyle = i % 2 ? "rgba(120,90,50,0.035)" : "rgba(255,255,255,0.05)";
    ctx.fillRect(x, y, 2, 1);
  }
  const atLeft = side === "right";
  const gutter = ctx.createLinearGradient(atLeft ? 0 : w, 0, atLeft ? 64 : w - 64, 0);
  gutter.addColorStop(0, "rgba(80,55,30,0.24)");
  gutter.addColorStop(1, "rgba(80,55,30,0)");
  ctx.fillStyle = gutter;
  ctx.fillRect(atLeft ? 0 : w - 64, 0, 64, h);
}

export type InsideLine = { text: string; y: number; current?: boolean; heading?: boolean; indent?: boolean };
export type InsidePage = { lines: InsideLine[] };

const TEXT_MARGIN = 54;
const TEXT_TOP = 112;
const TEXT_BOTTOM = PAGE_H - 108;
const BODY_SIZE = 21;
const BODY_LEAD = 31;
const HEAD_SIZE = 27;
const HEAD_LEAD = 40;
const INDENT = 24;

function bodyFontFor(heading?: boolean) {
  return heading ? `600 ${HEAD_SIZE}px ${displayFont()}` : `400 ${BODY_SIZE}px ${displayFont()}`;
}

/**
 * Sets paragraphs as book pages: lines wrapped to the page width, indented
 * paragraphs, headings with room around them, a new page when one is full.
 */
export function layoutInsidePages(
  paragraphs: { text: string; current?: boolean; heading?: boolean }[],
): { pages: InsidePage[]; firstCurrentPage: number } {
  if (typeof document === "undefined") return { pages: [{ lines: [] }], firstCurrentPage: 0 };
  const ctx = document.createElement("canvas").getContext("2d")!;
  const width = PAGE_W - TEXT_MARGIN * 2;
  const pages: InsidePage[] = [];
  let lines: InsideLine[] = [];
  let y = TEXT_TOP;
  let firstCurrentPage = -1;
  const flush = () => {
    pages.push({ lines });
    lines = [];
    y = TEXT_TOP;
  };
  let afterHeading = true;
  for (const paragraph of paragraphs) {
    const heading = !!paragraph.heading && paragraph.text.length < 120;
    ctx.font = bodyFontFor(heading);
    const lead = heading ? HEAD_LEAD : BODY_LEAD;
    if (heading && lines.length > 0) y += BODY_LEAD;
    const words = paragraph.text.split(" ").filter(Boolean);
    let line = "";
    let first = !heading && !afterHeading;
    const push = (text: string) => {
      if (y + lead > TEXT_BOTTOM) flush();
      if (paragraph.current && firstCurrentPage < 0) firstCurrentPage = pages.length;
      lines.push({ text, y, current: paragraph.current, heading, indent: first });
      y += lead;
      first = false;
    };
    for (const word of words) {
      const room = width - (first ? INDENT : 0);
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= room || !line) {
        line = next;
      } else {
        push(line);
        line = word;
      }
    }
    if (line) push(line);
    if (heading) y += 8;
    afterHeading = heading;
  }
  if (lines.length > 0 || pages.length === 0) flush();
  return { pages, firstCurrentPage: Math.max(0, firstCurrentPage) };
}

/**
 * One right-hand page of the book's own text, with the running title at the top,
 * the page number and turn-page corners at the bottom. Lines from the part being
 * read now are marked. Returns where the corners sit so a click can find them.
 */
export function makeInsidePageTexture({
  page,
  number,
  total,
  title,
  note,
  accent,
  side = "right",
}: {
  page: InsidePage | null;
  number: number;
  total: number;
  title: string;
  /** Shown on its own, in the middle, when there is no text to show. */
  note?: string[];
  accent: string;
  /** Left pages turn back, right pages turn on. */
  side?: "left" | "right";
}) {
  const w = PAGE_W;
  const h = PAGE_H;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  paintPaper(ctx, side);
  const ink = "#2a1d12";
  const boxes: PageHitBox[] = [];

  ctx.textAlign = "center";
  ctx.fillStyle = "#8a6c4a";
  ctx.font = `italic 400 17px ${displayFont()}`;
  const head = wrapLines(ctx, title, w - TEXT_MARGIN * 2, 1)[0] ?? "";
  ctx.fillText(head, w / 2, 64);
  ctx.fillStyle = "rgba(122,90,58,0.35)";
  ctx.fillRect(w / 2 - 30, 78, 60, 1);

  if (note && note.length > 0) {
    ctx.fillStyle = "#5a4430";
    ctx.font = `italic 400 24px ${displayFont()}`;
    const wrapped = note.flatMap((text) => wrapLines(ctx, text, w - TEXT_MARGIN * 2 - 20, 4));
    let y = h / 2 - (wrapped.length * 36) / 2;
    for (const line of wrapped) {
      ctx.fillText(line, w / 2, y);
      y += 36;
    }
  } else if (!page || page.lines.length === 0) {
    ctx.fillStyle = "rgba(122,90,58,0.55)";
    ctx.font = `400 34px ${displayFont()}`;
    ctx.fillText("❦", w / 2, h / 2);
  } else {
    ctx.textAlign = "left";
    for (const line of page.lines) {
      const lead = line.heading ? HEAD_LEAD : BODY_LEAD;
      const y = line.y;
      if (line.current) {
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.2;
        ctx.fillRect(TEXT_MARGIN - 8, y - 2, w - TEXT_MARGIN * 2 + 16, lead);
        ctx.globalAlpha = 0.85;
        ctx.fillRect(TEXT_MARGIN - 18, y - 2, 3, lead);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = ink;
      ctx.font = bodyFontFor(line.heading);
      ctx.fillText(line.text, TEXT_MARGIN + (line.indent ? INDENT : 0), y + (line.heading ? 29 : 22));
    }
  }

  // footer: page number between two corners to turn the page
  ctx.textAlign = "center";
  ctx.fillStyle = "#7a5a3a";
  ctx.font = `400 18px ${displayFont()}`;
  if (total > 0 && number <= total) ctx.fillText(`${number}`, w / 2, h - 50);
  const corner = (id: string, x: number, glyph: string, enabled: boolean) => {
    ctx.globalAlpha = enabled ? 1 : 0.25;
    ctx.strokeStyle = "#2a1d12";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, h - 56, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#2a1d12";
    ctx.font = `600 28px ${bodyFont()}`;
    ctx.fillText(glyph, x, h - 46);
    ctx.globalAlpha = 1;
    if (enabled) boxes.push({ id, u0: (x - 40) / w, u1: (x + 40) / w, v0: 56 / h - 40 / h, v1: (56 + 40) / h });
  };
  if (total > 1 && number <= total) {
    if (side === "left") corner("page-prev", TEXT_MARGIN + 26, "‹", number > 1);
    else corner("page-next", w - TEXT_MARGIN - 26, "›", number < total);
  }
  return { texture: makeTexture(canvas), boxes };
}

/** A painted wooden sign. */
export function makeSignTexture({ text, wood, ink }: { text: string; wood: string; ink: string }) {
  const w = 768;
  const h = 144;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = wood;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 0.08;
  for (let y = 0; y < h; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? "#000" : "#fff";
    ctx.fillRect(0, y, w, 2);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 2;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.globalAlpha = 1;
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `500 64px ${displayFont()}`;
  ctx.fillText(text, w / 2, h / 2 + 4);
  return makeTexture(canvas);
}

/** A small card standing on a shelf. */
export function makeNoteTexture(lines: string[]) {
  const w = 384;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4ecdb";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#2a1d12";
  ctx.textAlign = "center";
  ctx.font = `500 34px ${displayFont()}`;
  lines.forEach((line, i) => ctx.fillText(line, w / 2, 100 + i * 48));
  return makeTexture(canvas);
}
