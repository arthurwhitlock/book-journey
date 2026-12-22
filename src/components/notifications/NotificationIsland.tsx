"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon } from "lucide-react";
import { toast, useSonner, type ToastT } from "sonner";

import { useFullscreenElement } from "@/hooks/useFullscreenElement";
import { findPlace } from "./islandPlace";
import { holdMs, idsToDrop } from "./islandTiming";

/**
 * Every notification of the site, one at a time, in a small pill at the top
 * center. The pill drops in, opens to the size of the message, closes again
 * and leaves. While messages wait, it stays open and changes its words.
 * Where buttons reach the middle of the top edge, it opens right under them.
 *
 * Pages keep calling sonner's `toast(...)`; this draws in place of sonner's own
 * `<Toaster>`. It shows a title, a description and one `action` button.
 * `toast.custom` and `cancel` are not drawn, nothing uses them.
 */

/** hidden: above the screen. seed: the small closed pill. open: the size of the message. */
type Phase = "hidden" | "seed" | "open";

/** How long each step takes on screen; the same lengths are in globals.css (.bj-island). */
const DROP_MS = 130;
const CLOSE_MS = 240;
const LEAVE_MS = 200;

const ICONS: Partial<Record<NonNullable<ToastT["type"]>, ReactNode>> = {
  success: <CircleCheckIcon className="size-4 text-[oklch(0.8_0.14_150)]" />,
  info: <InfoIcon className="size-4 text-[oklch(0.8_0.09_240)]" />,
  warning: <TriangleAlertIcon className="size-4 text-[oklch(0.83_0.14_80)]" />,
  error: <OctagonXIcon className="size-4 text-[oklch(0.75_0.15_25)]" />,
  loading: <Loader2Icon className="size-4 animate-spin" />,
};

const drawn = (part: ToastT["title"]) => (typeof part === "function" ? part() : part);

export function NotificationIsland() {
  const { toasts } = useSonner();
  // In full screen only that element is drawn, so the island moves into it.
  const fullscreenElement = useFullscreenElement();
  const current = toasts.at(-1) ?? null;
  const othersWaiting = toasts.length > 1;

  const [shown, setShown] = useState<ToastT | null>(null);
  const [phase, setPhase] = useState<Phase>("hidden");
  const [resting, setResting] = useState(false);
  const [away, setAway] = useState(false);
  const [top, setTop] = useState<number | null>(null);

  // The oldest message opens the pill; with none left it closes, then leaves.
  useEffect(() => {
    const timers = current
      ? [
          setTimeout(() => {
            setShown(current);
            setPhase((now) => (now === "hidden" ? "seed" : "open"));
          }, 0),
          setTimeout(() => setPhase("open"), DROP_MS),
        ]
      : [
          setTimeout(() => setPhase((now) => (now === "hidden" ? now : "seed")), 0),
          setTimeout(() => setPhase("hidden"), CLOSE_MS),
          setTimeout(() => {
            setShown(null);
            setResting(false);
          }, CLOSE_MS + LEAVE_MS),
        ];
    return () => timers.forEach(clearTimeout);
  }, [current]);

  useEffect(() => {
    for (const id of idsToDrop([...toasts].reverse())) toast.dismiss(id);
  }, [toasts]);

  useEffect(() => {
    const look = () => setAway(document.hidden);
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);

  // The time on screen counts only while someone can read it and isn't pointing at it.
  const seen = useRef<{ toast: ToastT | null; ms: number }>({ toast: null, ms: 0 });
  useEffect(() => {
    if (!current || resting || away) return;
    if (seen.current.toast !== current) seen.current = { toast: current, ms: 0 };
    const text = [current.title, current.description].filter((part) => typeof part === "string").join(" ");
    const hold = holdMs(text, othersWaiting, current.type === "loading" ? Infinity : current.duration);
    if (hold === Infinity) return;
    const from = performance.now();
    const timer = setTimeout(() => toast.dismiss(current.id), Math.max(0, hold - seen.current.ms));
    return () => {
      clearTimeout(timer);
      seen.current.ms += performance.now() - from;
    };
  }, [current, othersWaiting, resting, away]);

  const island = (
    <section
      aria-label="Notifications"
      aria-live="polite"
      aria-relevant="additions text"
      className="bj-island"
      data-phase={phase}
      style={top === null ? undefined : ({ "--island-top": `${top}px` } as React.CSSProperties)}
    >
      <Pill toast={shown} onRest={setResting} onPlace={setTop} />
    </section>
  );
  return fullscreenElement ? createPortal(island, fullscreenElement) : island;
}

function Pill({
  toast: message,
  onRest,
  onPlace,
}: {
  toast: ToastT | null;
  onRest: (resting: boolean) => void;
  onPlace: (top: number) => void;
}) {
  const pill = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  // The pill grows to whatever its words need, so the words are measured, not guessed.
  useEffect(() => {
    const node = content.current;
    if (!node) return;
    const observer = new ResizeObserver(() => {
      const next = { width: node.offsetWidth, height: node.offsetHeight };
      setSize(next);
      const island = node.closest(".bj-island");
      // Empty means it is leaving; it goes from where it was.
      if (island && next.height > 0) onPlace(findPlace(island, next));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [onPlace]);

  // Dialogs and menus close when the page is pressed outside them; pressing the pill shouldn't count.
  useEffect(() => {
    const node = pill.current;
    if (!node) return;
    const keep = (event: Event) => event.stopPropagation();
    node.addEventListener("pointerdown", keep);
    return () => node.removeEventListener("pointerdown", keep);
  }, []);

  const action = message?.action;
  const icon = message ? message.icon ?? (message.type ? ICONS[message.type] : null) : null;
  return (
    <div
      ref={pill}
      className="bj-island-pill"
      style={size ? ({ "--island-w": `${size.width}px`, "--island-h": `${size.height}px` } as React.CSSProperties) : undefined}
      onPointerEnter={(event) => event.pointerType === "mouse" && onRest(true)}
      onPointerLeave={() => onRest(false)}
      onFocus={() => onRest(true)}
      onBlur={() => onRest(false)}
      // A press leaves the focus where the reader had it.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div ref={content} className="bj-island-content">
        {message ? (
          <div key={message.id} className="bj-island-words">
            {icon ? <span className="mt-px shrink-0" aria-hidden="true">{icon}</span> : null}
            <div className="min-w-0">
              <p className="font-medium">{drawn(message.title)}</p>
              {message.description ? <p className="mt-0.5 opacity-75">{drawn(message.description)}</p> : null}
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              className="bj-island-dismiss"
              onClick={() => toast.dismiss(message.id)}
            />
            {action && typeof action === "object" && "onClick" in action ? (
              <button
                type="button"
                className="relative -my-1 shrink-0 rounded-full bg-white/15 px-3 py-1 text-xs font-medium hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-current"
                onClick={(event) => {
                  action.onClick(event);
                  if (!event.defaultPrevented) toast.dismiss(message.id);
                }}
              >
                {action.label}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
