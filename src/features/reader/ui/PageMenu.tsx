"use client";

import { ChevronUp, Minus, Plus } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ReaderStatus } from "./types";

/**
 * The page on screen and how many were read today, under a book read alone. It opens to go to
 * a page, and to put the count right.
 */
export function PageMenu({
  status,
  isPdf,
  read,
  goesToAura,
  onChangeRead,
  onGoToPage,
}: {
  status: ReaderStatus;
  isPdf: boolean;
  read: number;
  /** The book is on a shelf and its reader connected Aura. */
  goesToAura: boolean;
  onChangeRead: (by: number) => void;
  onGoToPage: (page: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState("");
  const inputId = useId();
  const readId = useId();
  const label = status.pageLabel ?? status.label;

  if (!status.pageCount) {
    return <p className="max-w-full truncate px-2 py-1 text-xs font-semibold">{label || "Loading…"}</p>;
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setPage(status.page ? String(status.page) : "");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          title="Go to a page, or correct today's count"
          className="h-7 max-w-full gap-1.5 px-2 text-xs tabular-nums"
        >
          <span className="truncate font-semibold">{label}</span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0 font-normal">
            {read} read<span className="max-sm:sr-only"> today</span>
          </span>
          <ChevronUp aria-hidden="true" className={open ? "rotate-180 transition-transform" : "transition-transform"} />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="center" collisionPadding={8} className="w-72 space-y-3 p-3" data-own-keys="">
        <form
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const number = Number(page);
            if (!page || !Number.isFinite(number)) return;
            onGoToPage(number);
            setOpen(false);
          }}
        >
          <label htmlFor={inputId} className="flex-1 text-sm font-medium">
            Go to page
          </label>
          <input
            id={inputId}
            inputMode="numeric"
            autoComplete="off"
            value={page}
            onFocus={(event) => event.target.select()}
            onChange={(event) => setPage(event.target.value.replace(/[^0-9]/g, ""))}
            className="h-9 w-16 rounded-md border border-input bg-background px-2 text-center text-sm tabular-nums"
          />
          <Button type="submit" size="sm" className="h-9">
            Go
          </Button>
        </form>
        <div className="space-y-1.5 border-t border-border pt-3">
          <div role="group" aria-labelledby={readId} className="flex items-center gap-2">
            <p id={readId} className="flex-1 text-sm font-medium">
              Pages read today
            </p>
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              aria-label="One page less"
              disabled={read === 0}
              onClick={() => onChangeRead(-1)}
            >
              <Minus aria-hidden="true" />
            </Button>
            <span className="w-8 text-center text-sm font-semibold tabular-nums" aria-live="polite">
              {read}
            </span>
            <Button type="button" size="icon-sm" variant="outline" aria-label="One page more" onClick={() => onChangeRead(1)}>
              <Plus aria-hidden="true" />
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            A page counts once a day, after it was on screen long enough to read. Skipped pages don&apos;t count.{" "}
            {goesToAura ? "The number also fills in your to-do in Aura that has this book." : "Kept on this device only."}
          </p>
          {isPdf ? null : (
            <p className="text-xs text-muted-foreground">
              {status.printedPages
                ? "These are the page numbers of the printed book."
                : "This book has no page numbers of its own, so a page here is about 290 words. Text size doesn't change it."}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
