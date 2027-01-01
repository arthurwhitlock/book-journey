"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import type { PagesInfo } from "../lib/measureBook";
import { Switch } from "@/components/ui/switch";
import { MAX_COPY_PAGES } from "../lib/pageNumbers";

/**
 * Which pages the book is counted in. Most books on paper come in editions of different
 * lengths, so a reader with a copy of their own can make the numbers agree with it.
 */
export function PageNumbersSetting({
  pages,
  printedPages,
  onPrintedPages,
  copyPages,
  onCopyPages,
}: {
  pages: PagesInfo;
  /** Screens start where the printed pages do. */
  printedPages: boolean;
  onPrintedPages: (on: boolean) => void;
  copyPages: number | null;
  onCopyPages: (pages: number | null) => void;
}) {
  const inputId = useId();
  const switchId = useId();
  const [typed, setTyped] = useState(copyPages ? String(copyPages) : "");
  const wanted = Number(typed);
  const fits = Number.isInteger(wanted) && wanted > 0 && wanted <= MAX_COPY_PAGES;
  const own = pages.printed
    ? `the printed book this file was made from (${pages.printed} pages)`
    : `an estimate for a paperback (${pages.estimate} pages)`;

  return (
    <form
      className="max-w-xs space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (fits) onCopyPages(wanted);
      }}
    >
      <p className="text-sm">{copyPages ? `Counted like your copy (${copyPages} pages).` : `Counted from ${own}.`}</p>
      {pages.printed && !copyPages ? (
        <div className="flex items-center justify-between gap-4">
          <label htmlFor={switchId} className="text-sm">
            One printed page at a time
          </label>
          <Switch id={switchId} checked={printedPages} onCheckedChange={onPrintedPages} />
        </div>
      ) : null}
      <div className="flex items-center gap-2">
        <label htmlFor={inputId} className="text-sm">
          My copy has
        </label>
        <input
          id={inputId}
          inputMode="numeric"
          value={typed}
          placeholder={String(pages.printed ?? pages.estimate)}
          onChange={(event) => setTyped(event.target.value.replace(/\D/g, "").slice(0, 4))}
          className="h-8 w-16 rounded-md border border-input bg-background px-2 text-center text-sm tabular-nums"
        />
        <span className="text-sm">pages</span>
        <Button type="submit" size="sm" variant="outline" disabled={!fits || wanted === copyPages}>
          Use
        </Button>
      </div>
      {copyPages ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="-ml-2"
          onClick={() => {
            setTyped("");
            onCopyPages(null);
          }}
        >
          Go back to {pages.printed ? `${pages.printed} pages` : "the estimate"}
        </Button>
      ) : null}
    </form>
  );
}
