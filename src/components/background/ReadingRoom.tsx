"use client";

import { memo, useMemo, type ReactNode } from "react";

import type { RoomPalette } from "./themes";

const VIEW_W = 1600;
const VIEW_H = 1000;
const ROWS = 5;
const ROW_H = VIEW_H / ROWS;
const BOARD = 14;
const UPRIGHT = 18;
const BAYS = 3;

type Shape =
  | { kind: "spine"; x: number; y: number; w: number; h: number; color: number; band: boolean; tilt: number }
  | { kind: "flat"; x: number; y: number; w: number; h: number; color: number };

/** Same numbers on the server and in the browser, so the shelves never jump on load. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildShelves(): Shape[] {
  const rand = seeded(20261216);
  const shapes: Shape[] = [];
  const bayW = (VIEW_W - UPRIGHT * (BAYS + 1)) / BAYS;
  for (let row = 0; row < ROWS; row += 1) {
    const floor = (row + 1) * ROW_H - BOARD;
    const inner = ROW_H - BOARD - 18;
    for (let bay = 0; bay < BAYS; bay += 1) {
      const start = UPRIGHT + bay * (bayW + UPRIGHT) + 6;
      const end = start + bayW - 12;
      let x = start;
      while (x < end - 12) {
        const roll = rand();
        if (roll < 0.06) {
          x += 24 + rand() * 50; // a gap on the shelf
          continue;
        }
        if (roll < 0.12) {
          // A short stack of books lying flat.
          const count = 2 + Math.floor(rand() * 3);
          const w = 70 + rand() * 40;
          if (x + w > end) break;
          let y = floor;
          for (let i = 0; i < count; i += 1) {
            const h = 11 + rand() * 7;
            const shrink = rand() * 10;
            y -= h;
            shapes.push({ kind: "flat", x: x + shrink / 2, y, w: w - shrink, h, color: Math.floor(rand() * 64) });
          }
          x += w + 4;
          continue;
        }
        const w = 13 + rand() * 18;
        if (x + w > end) break;
        const h = inner * (0.6 + rand() * 0.36);
        const lean = roll > 0.95 ? -(6 + rand() * 6) : 0;
        shapes.push({
          kind: "spine",
          x,
          y: floor - h,
          w,
          h,
          color: Math.floor(rand() * 64),
          band: rand() < 0.45,
          tilt: lean,
        });
        x += w + (lean ? 10 : 1 + rand() * 1.5);
      }
    }
  }
  return shapes;
}

const SHAPES = buildShelves();

const GRAIN =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.45 0 0 0 0 0.4 0 0 0 0.55 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

const DUST = Array.from({ length: 16 }, (_, i) => {
  const rand = seeded(900 + i);
  return {
    left: `${6 + rand() * 34}%`,
    top: `${8 + rand() * 50}%`,
    size: 1.5 + rand() * 2.2,
    delay: `${-rand() * 18}s`,
    duration: `${14 + rand() * 12}s`,
  };
});

function Bookcase({ palette }: { palette: RoomPalette }) {
  const { shelf, spines } = palette;
  const bayW = (VIEW_W - UPRIGHT * (BAYS + 1)) / BAYS;
  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 size-full"
      role="presentation"
    >
      <defs>
        <linearGradient id="bj-shelf-depth" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#000" stopOpacity="0.45" />
          <stop offset="0.35" stopColor="#000" stopOpacity="0.12" />
          <stop offset="1" stopColor="#000" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id="bj-spine-shade" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity="0.28" />
          <stop offset="0.3" stopColor="#fff" stopOpacity="0.08" />
          <stop offset="0.7" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.32" />
        </linearGradient>
      </defs>
      {/* The back of the bookcase */}
      <rect width={VIEW_W} height={VIEW_H} fill={shelf} />
      {Array.from({ length: ROWS }, (_, row) => (
        <rect key={`depth-${row}`} x={0} y={row * ROW_H} width={VIEW_W} height={ROW_H} fill="url(#bj-shelf-depth)" />
      ))}
      {SHAPES.map((shape, index) => {
        const color = spines[shape.color % spines.length]!;
        if (shape.kind === "flat") {
          return (
            <g key={index}>
              <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} fill={color} rx={1.5} />
              <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} fill="#000" opacity={0.12} rx={1.5} />
            </g>
          );
        }
        const transform = shape.tilt
          ? `rotate(${shape.tilt} ${shape.x + shape.w} ${shape.y + shape.h})`
          : undefined;
        return (
          <g key={index} transform={transform}>
            <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} fill={color} rx={1.5} />
            <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} fill="url(#bj-spine-shade)" rx={1.5} />
            {shape.band ? (
              <>
                <rect x={shape.x + 1} y={shape.y + shape.h * 0.12} width={shape.w - 2} height={3} fill="#e8d3a2" opacity={0.35} />
                <rect x={shape.x + 1} y={shape.y + shape.h * 0.82} width={shape.w - 2} height={2} fill="#e8d3a2" opacity={0.3} />
              </>
            ) : null}
          </g>
        );
      })}
      {/* Shelf boards and uprights */}
      {Array.from({ length: ROWS }, (_, row) => (
        <g key={`board-${row}`}>
          <rect x={0} y={(row + 1) * ROW_H - BOARD} width={VIEW_W} height={BOARD} fill={shelf} />
          <rect x={0} y={(row + 1) * ROW_H - BOARD} width={VIEW_W} height={3} fill="#fff" opacity={0.08} />
          <rect x={0} y={(row + 1) * ROW_H - 3} width={VIEW_W} height={3} fill="#000" opacity={0.3} />
        </g>
      ))}
      {Array.from({ length: BAYS + 1 }, (_, i) => {
        const x = i * (bayW + UPRIGHT);
        return (
          <g key={`upright-${i}`}>
            <rect x={x} y={0} width={UPRIGHT} height={VIEW_H} fill={shelf} />
            <rect x={x} y={0} width={4} height={VIEW_H} fill="#fff" opacity={0.06} />
            <rect x={x + UPRIGHT - 4} y={0} width={4} height={VIEW_H} fill="#000" opacity={0.25} />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * The room behind the app: a bookcase, softly out of focus, lit by a warm lamp,
 * under a wash that keeps text on top easy to read.
 */
export const ReadingRoom = memo(function ReadingRoom({
  palette,
  isDark,
  lively,
  scene,
  interactive = false,
}: {
  palette: RoomPalette;
  isDark: boolean;
  lively: boolean;
  /** The 3D room takes clicks (a page put its own things in it). */
  interactive?: boolean;
  /** The 3D room, when it is on. The flat room stays underneath while it loads. */
  scene?: ReactNode;
}) {
  const lamp = useMemo(
    () =>
      isDark
        ? `radial-gradient(ellipse 70% 60% at 14% 6%, ${palette.lamp}55 0%, ${palette.lamp}22 35%, transparent 70%)`
        : `radial-gradient(ellipse 70% 60% at 14% 6%, ${palette.lamp}aa 0%, ${palette.lamp}33 40%, transparent 72%)`,
    [isDark, palette.lamp],
  );
  return (
    <div
      aria-hidden="true"
      className={`bj-bg-layer pointer-events-none fixed inset-0 overflow-hidden ${interactive ? "z-0" : "-z-10"}`}
      style={{ background: palette.wall }}
    >
      {/* Shelves, out of focus like a room behind the page */}
      <div
        className="absolute -inset-6"
        style={{
          filter: isDark ? "blur(3px) saturate(0.85) brightness(0.8)" : "blur(3px) saturate(0.7) brightness(1.04)",
        }}
      >
        <Bookcase palette={palette} />
      </div>
      {scene}
      {/* The page wash: text on top stays easy to read. Lighter over the 3D room so it shows through. */}
      <div className="absolute inset-0" style={{ background: palette.wash, opacity: scene ? (interactive ? 0.12 : 0.72) : 1 }} />
      {/* Warm lamp light from the top left */}
      <div
        className="absolute inset-0"
        style={{ background: lamp, mixBlendMode: isDark ? "screen" : "multiply", opacity: isDark ? 1 : 0.55 }}
      />
      {/* Darker corners */}
      <div
        className="absolute inset-0"
        style={{
          background: isDark
            ? "radial-gradient(ellipse 120% 90% at 40% 30%, transparent 45%, rgba(0,0,0,0.55) 100%)"
            : "radial-gradient(ellipse 120% 90% at 40% 30%, transparent 55%, rgba(80,60,30,0.12) 100%)",
        }}
      />
      {/* Paper grain */}
      <div
        className="absolute inset-0"
        style={{ backgroundImage: GRAIN, opacity: isDark ? 0.18 : 0.22, mixBlendMode: "overlay" }}
      />
      {lively && !scene ? (
        <div className="absolute inset-0">
          {DUST.map((mote, i) => (
            <span
              key={i}
              className="absolute rounded-full"
              style={{
                left: mote.left,
                top: mote.top,
                width: mote.size,
                height: mote.size,
                background: palette.lamp,
                opacity: isDark ? 0.5 : 0.35,
                animation: `bj-dust ${mote.duration} ease-in-out ${mote.delay} infinite`,
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
});
