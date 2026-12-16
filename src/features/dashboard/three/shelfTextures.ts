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

/** The spine, read from top to bottom like most printed books. */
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
  const w = 96;
  const h = 576;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const ink = inkFor(color);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  // cloth grain
  ctx.globalAlpha = 0.06;
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? "#000" : "#fff";
    ctx.fillRect(0, y, w, 1);
  }
  ctx.globalAlpha = 1;
  // gilt bands
  ctx.fillStyle = accent;
  for (const y of [26, 34, h - 40, h - 32]) ctx.fillRect(8, y, w - 16, 3);

  ctx.save();
  ctx.translate(w / 2, 52);
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = ink;
  ctx.textBaseline = "middle";
  let size = 34;
  ctx.font = `500 ${size}px ${displayFont()}`;
  const room = h - 130;
  while (ctx.measureText(title).width > room && size > 20) {
    size -= 2;
    ctx.font = `500 ${size}px ${displayFont()}`;
  }
  let text = title;
  while (ctx.measureText(text).width > room && text.length > 2) text = `${text.slice(0, -2)}…`;
  ctx.fillText(text, 0, 0);
  ctx.restore();

  if (live) {
    ctx.fillStyle = "#3fbf7f";
    ctx.beginPath();
    ctx.arc(w / 2, h - 62, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  return makeTexture(canvas);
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
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    image.onload = () => {
      try {
        const scale = Math.max(w / image.width, h / image.height);
        const dw = image.width * scale;
        const dh = image.height * scale;
        ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
        drawBadge();
        // Reading back throws when the site did not allow it; then keep the plain cover.
        ctx.getImageData(0, 0, 1, 1);
        texture.needsUpdate = true;
        onUpdate();
      } catch {
        drawPlain();
        drawBadge();
        texture.needsUpdate = true;
        onUpdate();
      }
    };
    image.src = coverUrl;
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
}: {
  heading: string;
  title: string;
  lines: string[];
  buttons: PageButton[];
  accent: string;
}) {
  const w = 512;
  const h = 944;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4ecdb";
  ctx.fillRect(0, 0, w, h);
  // soft shading towards the gutter (left edge of the right-hand page)
  const gutter = ctx.createLinearGradient(0, 0, 60, 0);
  gutter.addColorStop(0, "rgba(80,55,30,0.22)");
  gutter.addColorStop(1, "rgba(80,55,30,0)");
  ctx.fillStyle = gutter;
  ctx.fillRect(0, 0, 60, h);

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

  ctx.font = `400 24px ${bodyFont()}`;
  ctx.fillStyle = "#4a3828";
  for (const text of lines) {
    for (const line of wrapLines(ctx, text, w - margin * 2, 3)) {
      ctx.fillText(line, margin, y);
      y += 34;
    }
    y += 10;
  }

  const boxes: PageHitBox[] = [];
  const buttonH = 64;
  let by = h - 80 - buttons.length * (buttonH + 16);
  for (const button of buttons) {
    const x0 = margin;
    const x1 = w - margin;
    ctx.fillStyle = button.primary ? "#2a1d12" : "rgba(0,0,0,0)";
    ctx.strokeStyle = "#2a1d12";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x0, by, x1 - x0, buttonH, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = button.primary ? "#f4ecdb" : ink;
    ctx.font = `600 24px ${bodyFont()}`;
    ctx.textAlign = "center";
    ctx.fillText(button.label, w / 2, by + buttonH / 2 + 8);
    ctx.textAlign = "left";
    boxes.push({ id: button.id, u0: x0 / w, u1: x1 / w, v0: 1 - (by + buttonH) / h, v1: 1 - by / h });
    by += buttonH + 16;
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
