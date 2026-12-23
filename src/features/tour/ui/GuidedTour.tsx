"use client";

import { Dialog as DialogPrimitive } from "radix-ui";
import { X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { placeCard, unionBox, type Box } from "../lib/placeCard";

export type TourStep = {
  id: string;
  /** The `data-tour` name of what this step talks about. Left out, the card sits in the middle. */
  target?: string;
  title: string;
  body: ReactNode;
  /** A last thing to do from the card, beside its buttons. */
  action?: ReactNode;
};

type GuidedTourProps = {
  /** Read out as the name of the dialog, such as "Dashboard tour". */
  label: string;
  steps: TourStep[];
  open: boolean;
  /** Called on Done, Skip and Escape alike. */
  onClose: () => void;
};

const PAD = 8;
/** Page entrances move things for a moment; follow them this long after a step opens. */
const SETTLE_MS = 700;

function targetsOf(name: string) {
  return [...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)].filter((el) => {
    const { width, height } = el.getBoundingClientRect();
    return width > 0 && height > 0;
  });
}

/** What the step points at, a little larger than itself and kept on the screen. */
function spotOf(name: string | undefined): Box | null {
  const box = name ? unionBox(targetsOf(name).map((el) => el.getBoundingClientRect())) : null;
  if (!box) return null;
  const left = Math.max(4, box.left - PAD);
  const top = Math.max(4, box.top - PAD);
  return {
    left,
    top,
    width: Math.min(window.innerWidth - 4, box.left + box.width + PAD) - left,
    height: Math.min(window.innerHeight - 4, box.top + box.height + PAD) - top,
  };
}

const same = (a: Box | null, b: Box | null) =>
  a === b || (a && b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);

/**
 * A short walk through a page: the room dims, one thing stays lit, and a card of
 * paper beside it says what it is for. Steps whose thing isn't on the page are left out.
 */
export function GuidedTour({ label, steps, open, onClose }: GuidedTourProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogPrimitive.Portal>
        {/* Mounted afresh for each run, so a tour always starts at its first step. */}
        <TourRun label={label} steps={steps} onClose={onClose} />
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function TourRun({ label, steps, onClose }: Omit<GuidedTourProps, "open">) {
  const [index, setIndex] = useState(0);
  const [spot, setSpot] = useState<Box | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  // The page can change under the tour (the 3D room arrives, a window gets narrow).
  const [shown, setShown] = useState<TourStep[]>(steps);
  useLayoutEffect(() => {
    setShown(steps.filter((step) => !step.target || targetsOf(step.target).length > 0));
  }, [steps]);

  const at = Math.min(index, shown.length - 1);
  const step = shown[at]!;
  const last = at === shown.length - 1;
  const target = step.target;

  const measure = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    const nextSpot = spotOf(target);
    const nextPlace = placeCard(
      nextSpot,
      { width: card.offsetWidth, height: card.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    setSpot((prev) => (same(prev, nextSpot) ? prev : nextSpot));
    setPlace((prev) => (prev?.left === nextPlace.left && prev.top === nextPlace.top ? prev : nextPlace));
  }, [target]);

  useLayoutEffect(() => {
    const element = target ? targetsOf(target)[0] : null;
    if (element) {
      const { top, bottom, height } = element.getBoundingClientRect();
      if (top < 0 || bottom > window.innerHeight) {
        element.scrollIntoView({ block: height > window.innerHeight * 0.6 ? "start" : "center", behavior: "instant" });
      }
    }
    measure();
    const until = performance.now() + SETTLE_MS;
    let frame = requestAnimationFrame(function follow() {
      measure();
      if (performance.now() < until) frame = requestAnimationFrame(follow);
    });
    const observer = new ResizeObserver(measure);
    if (element) observer.observe(element);
    if (cardRef.current) observer.observe(cardRef.current);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [target, measure]);

  // Back goes away on the first step; the keyboard moves on to Next instead of landing nowhere.
  useEffect(() => {
    if (!cardRef.current?.contains(document.activeElement)) nextRef.current?.focus();
  }, [at]);

  const go = (by: 1 | -1) => {
    if (by > 0 && last) onClose();
    else setIndex(Math.max(0, at + by));
  };

  function onKeyDown(event: KeyboardEvent) {
    const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!by || (by > 0 && last)) return;
    // The shelves and the reader turn pages with the same keys.
    event.preventDefault();
    event.stopPropagation();
    go(by);
  }

  return (
    <>
      <DialogPrimitive.Overlay className="bj-tour-veil" data-lit={spot ? "true" : undefined} />
      <div
        aria-hidden="true"
        className="bj-tour-spot"
        data-lit={spot ? "true" : undefined}
        style={spot ?? { left: "50%", top: "50%", width: 0, height: 0 }}
      />
      <DialogPrimitive.Content
        ref={cardRef}
        aria-label={label}
        onKeyDown={onKeyDown}
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          nextRef.current?.focus();
        }}
        className="bj-paper bj-tour-card"
        style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : "hidden" }}
      >
        <DialogPrimitive.Close
          className="absolute top-3 right-3 rounded-(--bj-chip) p-1.5 text-[var(--paper-soft)] hover:bg-[rgba(43,31,20,0.08)] hover:text-[var(--paper-ink)]"
          aria-label="Close the tour"
        >
          <X className="size-4" aria-hidden="true" />
        </DialogPrimitive.Close>

        <div aria-live="polite" key={step.id} className="bj-tour-words">
          <DialogPrimitive.Title className="pr-8 font-display text-2xl leading-tight font-medium tracking-tight text-balance">
            {step.title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description asChild>
            <div className="mt-2 text-sm leading-6 text-[var(--paper-soft)]">{step.body}</div>
          </DialogPrimitive.Description>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <p className="mr-auto text-xs text-[var(--paper-soft)] tabular-nums">
            {at + 1} of {shown.length}
          </p>
          {at > 0 ? (
            <button type="button" className="bj-paper-button px-3 py-1.5 text-sm" onClick={() => go(-1)}>
              Back
            </button>
          ) : (
            <button type="button" className="bj-paper-button px-3 py-1.5 text-sm" onClick={onClose}>
              Skip
            </button>
          )}
          {step.action}
          <button
            ref={nextRef}
            type="button"
            data-primary={last && step.action ? undefined : "true"}
            className="bj-paper-button px-3.5 py-1.5 text-sm"
            onClick={() => go(1)}
          >
            {last ? "Done" : "Next"}
          </button>
        </div>
      </DialogPrimitive.Content>
    </>
  );
}
