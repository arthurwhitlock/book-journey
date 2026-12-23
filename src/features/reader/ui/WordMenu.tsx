"use client";

import { BookmarkPlus, BookOpenText, Check, Copy, Snail, Square, Volume2, X } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

import { copyText } from "@/lib/copyText";
import { cn } from "@/lib/utils";
import type { WordLookup } from "../lib/dictionary";
import type { ScreenRect } from "./types";
import type { SaveWordState } from "./useSaveWord";
import type { WordSoundsState } from "./useWordSounds";
import { SenseOrigin } from "./SenseOrigin";
import { AccentPicker } from "./WordSounds";

/** Space between the word and the menu, and between the menu and the reader's edge. */
const GAP = 8;

type WordMenuProps = {
  word: string;
  rect: ScreenRect;
  lookup: WordLookup | null;
  sounds: WordSoundsState;
  /** Left out where words can't be saved at all, as when reading alone. */
  saving?: SaveWordState;
  /** Why the word can't be saved right now, such as not having joined. */
  saveHint?: string;
  onOpenCard: () => void;
  onClose: () => void;
  reducedMotion: boolean;
};

function MenuButton({
  icon,
  children,
  className,
  ...props
}: { icon: ReactNode } & React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "flex min-h-10 w-full items-center gap-2.5 rounded-sm px-2.5 text-left text-sm outline-none transition-colors",
        "hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent",
        "[&_svg]:size-4 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {icon}
      {children}
    </button>
  );
}

/**
 * The small menu beside a clicked word: what it means in its sentence,
 * how it sounds, and saving it. The whole meaning opens in the word card.
 */
export function WordMenu({
  word,
  rect,
  lookup,
  sounds,
  saving,
  saveHint,
  onOpenCard,
  onClose,
  reducedMotion,
}: WordMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);

  // Under the word when there is room, above it otherwise, and always inside the reader.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const holder = menu?.offsetParent;
    if (!menu || !holder) return;
    const place = () => {
      const box = holder.getBoundingClientRect();
      const width = menu.offsetWidth;
      const height = menu.offsetHeight;
      const left = rect.left + rect.width / 2 - width / 2 - box.left;
      const below = rect.top + rect.height - box.top + GAP;
      const above = rect.top - box.top - GAP - height;
      const lowest = box.height - height - GAP;
      const top = below <= lowest ? below : above >= GAP ? above : lowest;
      menu.style.left = `${Math.max(GAP, Math.min(left, box.width - width - GAP))}px`;
      menu.style.top = `${Math.max(GAP, top)}px`;
    };
    place();
    // The meaning arrives a moment later and makes the menu taller.
    const observer = new ResizeObserver(place);
    observer.observe(menu);
    observer.observe(holder);
    return () => observer.disconnect();
  }, [rect]);

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", onPointer, true);
    return () => document.removeEventListener("pointerdown", onPointer, true);
  }, [onClose]);

  const sense = lookup?.senses[0];
  const saved = saving?.status === "saved";

  return (
    <div
      ref={menuRef}
      role="dialog"
      aria-modal="false"
      aria-label={`Actions for ${word}`}
      className={cn(
        "absolute left-2 top-2 z-30 flex max-h-[calc(100%-1rem)] w-[min(19rem,calc(100%-1rem))] flex-col overflow-y-auto rounded-md border border-border bg-popover p-1.5 text-popover-foreground shadow-xl",
        !reducedMotion && "animate-in fade-in-0 zoom-in-95 duration-150",
      )}
      // Keeps the word selected in the book while a button is pressed.
      onMouseDown={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="flex items-start gap-2 px-2.5 pb-2 pt-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">
            {word}
            {sounds.ipa ? (
              <span className="ml-2 font-serif text-sm font-normal text-muted-foreground">{sounds.ipa}</span>
            ) : null}
          </p>
          <div className="mt-0.5 text-sm leading-snug" aria-live="polite">
            {sense ? <SenseOrigin sense={sense} /> : null}
            <p className={cn("line-clamp-4", !sense && "text-muted-foreground")}>
              {lookup === null ? "Looking it up…" : sense ? sense.definition : "No meaning found for this word."}
            </p>
            {sense?.explains ? (
              <p className="mt-1 line-clamp-3 text-muted-foreground">
                <span className="font-medium text-foreground">{sense.explains.word}:</span> {sense.explains.definition}
              </p>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="-mr-1 grid size-7 shrink-0 place-items-center rounded-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="border-t border-border pt-1.5">
        {saving ? (
          <MenuButton
            icon={saved ? <Check aria-hidden="true" /> : <BookmarkPlus aria-hidden="true" />}
            className={cn("font-medium", saved && "text-emerald-600 dark:text-emerald-400")}
            onClick={saving.save}
            disabled={saved || saving.busy}
          >
            {saved ? "Saved" : saving.busy ? "Saving…" : "Save word"}
          </MenuButton>
        ) : saveHint ? (
          <p className="px-2.5 py-2 text-xs text-muted-foreground">{saveHint}</p>
        ) : null}
        {sounds.canSay ? (
          <div className="flex items-center gap-1">
            <MenuButton
              icon={
                sounds.playing === "say" ? (
                  <Square aria-hidden="true" className="fill-current" />
                ) : (
                  <Volume2 aria-hidden="true" />
                )
              }
              aria-pressed={sounds.playing === "say"}
              onClick={sounds.sayIt}
            >
              Hear it
            </MenuButton>
            <MenuButton
              icon={
                sounds.playing === "slow" ? (
                  <Square aria-hidden="true" className="fill-current" />
                ) : (
                  <Snail aria-hidden="true" />
                )
              }
              aria-pressed={sounds.playing === "slow"}
              onClick={sounds.saySlowly}
            >
              Slowly
            </MenuButton>
            <AccentPicker sounds={sounds} className="shrink-0" />
          </div>
        ) : null}
        <MenuButton icon={<BookOpenText aria-hidden="true" />} onClick={onOpenCard}>
          All meanings
        </MenuButton>
        <MenuButton
          icon={copied === "yes" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          onClick={() => void copyText(word).then((done) => setCopied(done ? "yes" : "no"))}
        >
          {copied === "yes" ? "Copied" : copied === "no" ? "This browser blocks copying" : "Copy"}
        </MenuButton>
      </div>

      {saving?.message ? (
        <p role="alert" className="px-2.5 pb-1.5 pt-1 text-xs text-destructive">
          {saving.message}
        </p>
      ) : null}
      {sounds.problem ? (
        <p role="alert" className="px-2.5 pb-1.5 pt-1 text-xs text-destructive">
          {sounds.problem}
        </p>
      ) : sounds.note ? (
        <p role="status" className="px-2.5 pb-1.5 pt-1 text-xs text-muted-foreground">
          {sounds.note}
        </p>
      ) : null}
    </div>
  );
}
