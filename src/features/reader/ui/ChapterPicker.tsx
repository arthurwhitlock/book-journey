"use client";

import { type ReactNode, useRef, useState } from "react";
import { Check, ChevronDown, ChevronsLeft, ChevronsRight, ListTree } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { chapterName, chapterScore, isBareNumber, stepChapter } from "../lib/chapters";
import type { ReaderChapter } from "./types";

/** Lists longer than this get a search box. */
const SEARCH_FROM = 8;

const itemValue = (index: number) => `chapter-${index}`;

/**
 * The chapter on screen, the ones beside it, and the whole list. The list opens at the
 * current chapter and can be searched by name or number.
 */
export function ChapterPicker({
  chapters,
  currentIndex,
  presenting,
  compact = false,
  onPick,
}: {
  chapters: ReaderChapter[];
  /** -1 before the first chapter. */
  currentIndex: number;
  presenting: boolean;
  /** On a phone, leave the buttons for one chapter further to the list, so the name fits. */
  compact?: boolean;
  onPick: (index: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const commandRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  const current = chapters[currentIndex];
  const previous = stepChapter(chapters, currentIndex, -1);
  const next = stepChapter(chapters, currentIndex, 1);
  const searchable = chapters.length > SEARCH_FROM;
  // Filtered here: cmdk's own filter leaves the list out of order once the search is cleared.
  const shown = chapters
    .map((chapter, index) => ({ chapter, index, score: chapterScore(chapter.label, index + 1, search) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);
  const place = current ? `${currentIndex + 1} of ${chapters.length}` : null;

  const openAtCurrent = (event: Event) => {
    event.preventDefault();
    // On a touch screen the keyboard would cover the list, so the box waits for a tap.
    const typing = inputRef.current && !window.matchMedia("(pointer: coarse)").matches;
    (typing ? inputRef.current : commandRef.current)?.focus({ preventScroll: true });
    // After the list has moved its own selection into view, put it in the middle.
    window.requestAnimationFrame(() => {
      const list = listRef.current;
      const active = activeRef.current;
      if (!list || !active) return;
      const offset = active.getBoundingClientRect().top - list.getBoundingClientRect().top;
      list.scrollTop += offset - (list.clientHeight - active.offsetHeight) / 2;
    });
  };

  const stepButton = (index: number, name: string, icon: ReactNode) => (
    <Button
      type="button"
      size={presenting ? "icon" : "icon-sm"}
      variant="ghost"
      aria-label={name}
      title={index >= 0 ? `${name}: ${chapters[index]!.label}` : name}
      disabled={index < 0}
      onClick={() => onPick(index)}
      className={cn(presenting && "text-inherit hover:bg-white/10", compact && "max-md:hidden")}
    >
      {icon}
    </Button>
  );

  return (
    <div
      role="group"
      aria-label="Chapters"
      className={cn(
        "flex min-w-0 items-center rounded-md border",
        presenting ? "border-white/25" : "border-border",
      )}
    >
      {stepButton(previous, "Previous chapter", <ChevronsLeft aria-hidden="true" />)}
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) setSearch("");
        }}
      >
        <PopoverTrigger asChild>
          <Button
            type="button"
            size={presenting ? "default" : "sm"}
            variant="ghost"
            title={current ? `${chapterName(current.label)} (${place} in the contents)` : "Choose a chapter"}
            className={cn(
              "min-w-0 shrink justify-start",
              presenting
                ? "max-w-[20rem] text-inherit hover:bg-white/10"
                : "max-w-[10rem] @lg:max-w-[12rem] @5xl:max-w-[18rem]",
            )}
          >
            <ListTree aria-hidden="true" className={presenting ? undefined : "hidden @lg:block"} />
            <span className="sr-only">Chapter: </span>
            <span className="truncate">{current ? chapterName(current.label) : "Chapters"}</span>
            {/* Next to a chapter that is only a number, its place in the list reads as another number. */}
            {place && !isBareNumber(current!.label) ? (
              <span
                className={cn(
                  "shrink-0 text-xs font-normal tabular-nums opacity-75",
                  !presenting && "hidden @lg:inline",
                )}
              >
                {place}
              </span>
            ) : null}
            <ChevronDown aria-hidden="true" className={cn("transition-transform", open && "rotate-180")} />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={8}
          aria-label="Chapters"
          // The reader leaves the keys pressed in here to the list.
          data-own-keys=""
          className="w-[min(24rem,calc(100vw-1rem))] overflow-hidden p-0"
          onOpenAutoFocus={openAtCurrent}
        >
          <Command
            ref={commandRef}
            label="Chapters"
            defaultValue={currentIndex >= 0 ? itemValue(currentIndex) : undefined}
            shouldFilter={false}
            className="outline-none"
          >
            {searchable ? (
              <CommandInput
                ref={inputRef}
                value={search}
                onValueChange={setSearch}
                placeholder="Search by name or number"
                // The list clips what sticks out, so the focus ring is drawn inside the box.
                className="h-8 px-1.5 py-1 outline-offset-[-3px]!"
              />
            ) : null}
            <CommandList ref={listRef} className="max-h-[min(26rem,60vh)] p-1">
              {shown.length === 0 ? (
                <p role="status" className="py-6 text-center text-sm text-muted-foreground">
                  No chapter matches that.
                </p>
              ) : null}
              {shown.map(({ chapter, index }) => {
                const active = index === currentIndex;
                return (
                  <CommandItem
                    key={`${chapter.href}-${index}`}
                    ref={active ? activeRef : undefined}
                    value={itemValue(index)}
                    aria-current={active ? "true" : undefined}
                    onSelect={() => {
                      setOpen(false);
                      onPick(index);
                    }}
                    className={cn("min-h-9 cursor-pointer items-start gap-2.5", active && "bg-primary/15 font-semibold")}
                  >
                    <span className="w-6 shrink-0 text-right text-xs leading-5 tabular-nums text-muted-foreground">
                      {index + 1}
                    </span>
                    <span
                      className="min-w-0 flex-1 break-words leading-5"
                      style={search.trim() ? undefined : { paddingLeft: `${Math.min(chapter.depth, 4) * 0.85}rem` }}
                    >
                      {chapter.label}
                    </span>
                    {active ? (
                      <>
                        <Check className="mt-0.5 size-4" aria-hidden="true" />
                        <span className="sr-only">(on screen now)</span>
                      </>
                    ) : null}
                  </CommandItem>
                );
              })}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {stepButton(next, "Next chapter", <ChevronsRight aria-hidden="true" />)}
    </div>
  );
}
