"use client";

import { type CSSProperties, type KeyboardEvent, type PointerEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { cn } from "@/lib/utils";

/** Remembers on this device how wide the sidebar is, open and closed. */
const SIZE_KEY = "bj-session-sidebar-size";

type Sizes = { open: number; rail: number };

const DEFAULTS: Sizes = { open: 380, rail: 76 };
const LIMITS = { rail: [72, 200], open: [280, 900] } as const;
/** Dragged narrower than this the sidebar closes to its slim column; wider, it opens. */
const OPENS_AT = 240;
/** The book always keeps this much room. */
const BOOK_MIN = 380;
const GAP = 8;
const STEP = 16;

const clamp = (value: number, [low, high]: readonly [number, number]) => Math.min(high, Math.max(low, Math.round(value)));

function readSizes(): Sizes {
  try {
    const kept = JSON.parse(localStorage.getItem(SIZE_KEY) ?? "null") as Partial<Sizes> | null;
    return {
      open: typeof kept?.open === "number" ? clamp(kept.open, LIMITS.open) : DEFAULTS.open,
      rail: typeof kept?.rail === "number" ? clamp(kept.rail, LIMITS.rail) : DEFAULTS.rail,
    };
  } catch {
    return DEFAULTS;
  }
}

let sizesNow: Sizes | null = null;
const watchers = new Set<() => void>();

const currentSizes = () => (sizesNow ??= readSizes());
const serverSizes = () => DEFAULTS;

function watchSizes(onChange: () => void) {
  watchers.add(onChange);
  return () => void watchers.delete(onChange);
}

function changeSizes(change: Partial<Sizes>, { keep }: { keep: boolean }) {
  sizesNow = { ...currentSizes(), ...change };
  if (keep) {
    try {
      localStorage.setItem(SIZE_KEY, JSON.stringify(sizesNow));
    } catch {
      // Private windows can refuse storage; the size then lasts until the page closes.
    }
  }
  watchers.forEach((watcher) => watcher());
}

/** The CSS width: never so wide that the book has no room, also after the window shrinks. */
const cssWidth = (width: number) => `min(${width}px, 100% - ${BOOK_MIN + GAP}px)`;

/**
 * How wide the sidebar is. Put `gridRef` and `gridStyle` on the grid that holds the book and
 * the sidebar, and use `var(--sidebar)` as the sidebar's column.
 */
export function useSidebarSize(isOpen: boolean, onOpenChange: (open: boolean) => void) {
  const gridRef = useRef<HTMLDivElement>(null);
  const sizes = useSyncExternalStore(watchSizes, currentSizes, serverSizes);
  const mode = isOpen ? "open" : "rail";

  /** Shows a width. The page around the book is large, so it only renders again when the sidebar opens or closes. */
  const show = useCallback(
    (wanted: number): Partial<Sizes> => {
      const opens = wanted >= OPENS_AT;
      const width = clamp(wanted, opens ? LIMITS.open : LIMITS.rail);
      const size = opens ? { open: width } : { rail: width };
      if (opens !== isOpen) {
        changeSizes(size, { keep: false });
        onOpenChange(opens);
      }
      gridRef.current?.style.setProperty("--sidebar", cssWidth(width));
      return size;
    },
    [isOpen, onOpenChange],
  );

  const keep = useCallback((size: Partial<Sizes>) => changeSizes(size, { keep: true }), []);

  const reset = useCallback(() => {
    gridRef.current?.style.setProperty("--sidebar", cssWidth(DEFAULTS[mode]));
    keep({ [mode]: DEFAULTS[mode] });
  }, [keep, mode]);

  return {
    gridRef,
    gridStyle: { "--sidebar": cssWidth(sizes[mode]) } as CSSProperties,
    splitter: { gridRef, width: sizes[mode], isOpen, show, keep, reset },
  };
}

/** The handle between the book and the sidebar: drag it, or use the arrow keys, to share the width. */
export function SidebarSplitter({ gridRef, width, isOpen, show, keep, reset }: ReturnType<typeof useSidebarSize>["splitter"]) {
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ grab: number; size: Partial<Sizes> | null } | null>(null);

  // The book is a frame of its own, and the cursor would change back over it.
  useEffect(() => {
    if (!dragging) return;
    document.documentElement.classList.add("bj-resizing");
    return () => document.documentElement.classList.remove("bj-resizing");
  }, [dragging]);

  const widthAt = (event: PointerEvent) => {
    const grid = gridRef.current?.getBoundingClientRect();
    if (!grid) return width;
    return Math.min(grid.right - event.clientX - (drag.current?.grab ?? 0), grid.width - BOOK_MIN - GAP);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    // Where on the handle it was taken, so it doesn't jump to the pointer.
    drag.current = { grab: event.currentTarget.getBoundingClientRect().right - event.clientX, size: null };
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) drag.current.size = show(widthAt(event));
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    // The last stretch of a quick drag can arrive only with the release.
    if (drag.current?.size && event.type === "pointerup") drag.current.size = show(widthAt(event));
    if (drag.current?.size) keep(drag.current.size);
    drag.current = null;
    setDragging(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? STEP * 4 : STEP;
    const change = event.key === "ArrowLeft" ? step : event.key === "ArrowRight" ? -step : 0;
    if (!change) return;
    // The arrow keys turn the book's pages everywhere else.
    event.preventDefault();
    event.stopPropagation();
    let next = width + change;
    // Between the slim column and the open sidebar there is nothing to stop at.
    if (isOpen && next < LIMITS.open[0]) next = LIMITS.rail[1];
    else if (!isOpen && next > LIMITS.rail[1]) next = LIMITS.open[0];
    const room = (gridRef.current?.clientWidth ?? Infinity) - BOOK_MIN - GAP;
    keep(show(Math.min(next, room)));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the session sidebar"
      aria-valuenow={width}
      aria-valuemin={LIMITS.rail[0]}
      aria-valuemax={LIMITS.open[1]}
      tabIndex={0}
      title="Drag to make the book or the sidebar wider. Double-click for the usual size."
      // The browser's own text dragging would take the pointer away half way.
      onMouseDown={(event) => {
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
      className="group/splitter absolute inset-y-0 right-(--sidebar) z-20 hidden w-2 cursor-col-resize touch-none items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring lg:flex"
    >
      {/* A wider place to grab than the narrow gap it sits in. */}
      <span aria-hidden className="absolute inset-y-0 -left-1 -right-1" />
      <span
        aria-hidden
        className={cn(
          "h-14 w-1 rounded-full bg-foreground/35 transition-[height,background-color] duration-150 group-hover/splitter:h-24 group-hover/splitter:bg-primary",
          dragging && "h-24 bg-primary",
        )}
      />
    </div>
  );
}
