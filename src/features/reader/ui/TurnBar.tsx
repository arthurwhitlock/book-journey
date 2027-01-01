"use client";

import {
  Loader2,
  LocateFixed,
  Maximize2,
  Minus,
  MousePointerClick,
  Plus,
  Settings2,
} from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { HIDES_WHEN_IDLE } from "./useIdleControls";

type TurnPerson = { name: string; isViewer: boolean };

/** The bar's one clear action, such as "Done reading" or "Next reader". */
export type TurnAction = {
  label: string;
  icon: ReactNode;
  busy: boolean;
  disabled: boolean;
  /** Can be pressed, but says why it doesn't work yet. */
  locked?: boolean;
  onClick: () => void;
};

/**
 * Whose turn it is, what they read, and the buttons for it, above the book's page. A session
 * and the host view on the Reader page both use it, so the second shows what the first does.
 */
export function TurnBar({
  reader,
  next,
  partLabel,
  onGoToPart,
  pick,
  onShowPart,
  action,
  settings,
  children,
}: {
  reader: TurnPerson | null;
  next: TurnPerson | null;
  /** How long the part is, such as "104 words". */
  partLabel: string | null;
  onGoToPart?: () => void;
  pick?: { picking: boolean; disabled: boolean; onToggle: () => void };
  /** Shows the part full screen. */
  onShowPart?: () => void;
  action: TurnAction | null;
  settings?: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    busy?: boolean;
    /** The focus stays where it went, such as in the full-screen part. */
    keepFocus?: boolean;
    items: ReactNode;
  };
  /** A line under the bar. */
  children?: ReactNode;
}) {
  const viewerIsReading = Boolean(reader?.isViewer);
  return (
    <div className="@container flex flex-col gap-1.5 px-2 py-1.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <div
          className={cn(
            "flex min-w-0 items-center gap-2.5 rounded-md border-l-4 px-3 py-1.5",
            viewerIsReading
              ? "border-[#c99700] bg-[#ffd24a] text-black"
              : "border-primary/50 bg-muted/70 text-foreground group-data-[present=true]/reader:border-[#c99700] group-data-[present=true]/reader:bg-[#ffd24a] group-data-[present=true]/reader:text-black",
          )}
          aria-live="polite"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-2 shrink-0 rounded-full",
              reader
                ? viewerIsReading
                  ? "bg-black"
                  : "bg-primary motion-safe:animate-pulse group-data-[present=true]/reader:bg-black"
                : "bg-muted-foreground/50",
            )}
          />
          <div className="min-w-0 leading-tight">
            <p
              className={cn(
                "truncate text-[11px] font-semibold uppercase tracking-wide",
                viewerIsReading ? "text-black/70" : "text-muted-foreground group-data-[present=true]/reader:text-black/70",
              )}
            >
              {reader ? (viewerIsReading ? `Your turn, ${reader.name}` : "Reading now") : "Waiting to start"}
            </p>
            <p className="truncate text-base font-bold">
              {reader ? (viewerIsReading ? "Read the highlighted part" : reader.name) : "No one is reading yet"}
            </p>
          </div>
          {partLabel ? (
            <span
              className={cn(
                "hidden shrink-0 rounded-sm px-2 py-0.5 text-xs font-medium sm:inline",
                viewerIsReading ? "bg-black/10" : "bg-background/70 group-data-[present=true]/reader:bg-black/10",
              )}
            >
              {partLabel}
            </span>
          ) : null}
        </div>

        {next ? (
          <p className="min-w-0 truncate text-xs text-muted-foreground">
            Up next:{" "}
            {/* The name also for the viewer: people watching a shared screen would read "you" as themselves. */}
            <span className="font-semibold text-foreground">{next.name}</span>
            {next.isViewer ? " (you)" : null}
          </p>
        ) : null}

        <div className={cn("ml-auto flex flex-wrap items-center justify-end gap-1", HIDES_WHEN_IDLE)}>
          {onGoToPart ? (
            <Button type="button" variant="ghost" title="Turn the book to the part being read" onClick={onGoToPart}>
              <LocateFixed aria-hidden="true" />
              Go to the part
            </Button>
          ) : null}

          {pick ? (
            <Button
              type="button"
              variant={pick.picking ? "secondary" : "ghost"}
              aria-pressed={pick.picking}
              title="Pick where reading starts"
              disabled={pick.disabled}
              onClick={pick.onToggle}
            >
              <MousePointerClick aria-hidden="true" />
              {pick.picking ? "Picking…" : "Pick start"}
            </Button>
          ) : null}

          {onShowPart ? (
            <Button
              type="button"
              variant="ghost"
              aria-label="Show the part full screen"
              title="Show the part full screen"
              onClick={onShowPart}
            >
              <Maximize2 aria-hidden="true" />
              <span className="@3xl:hidden">Full screen</span>
              <span className="hidden @3xl:inline">Show the part full screen</span>
            </Button>
          ) : null}

          {action ? (
            <Button
              type="button"
              disabled={action.disabled}
              aria-disabled={action.locked || undefined}
              title={action.locked ? "Read your whole part first" : undefined}
              className={cn("tabular-nums", action.locked && "cursor-not-allowed opacity-60")}
              onClick={action.onClick}
            >
              {action.busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : action.icon}
              {action.label}
            </Button>
          ) : null}

          {settings ? (
            <DropdownMenu open={settings.open} onOpenChange={settings.onOpenChange}>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" aria-label="Reading settings" title="Reading settings">
                  {settings.busy ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Settings2 aria-hidden="true" />
                  )}
                  <span className="hidden @3xl:inline">Settings</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-72"
                onCloseAutoFocus={(event) => {
                  if (settings.keepFocus) event.preventDefault();
                }}
              >
                {settings.items}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
      {children}
    </div>
  );
}

/** Settings a press shouldn't close, so several can be changed in one go. */
export const keepOpen = (event: Event) => event.preventDefault();

/** How long one part can be, and the step between lengths. */
export function partSizes(isPdf: boolean) {
  return isPdf ? { step: 1, min: 1, max: 20, unit: "page" } : { step: 50, min: 50, max: 600, unit: "word" };
}

/** How long each reader's part is, and whether the rest of the page is blurred. */
export function PartItems({
  isPdf,
  size,
  blur,
  disabled = false,
  onSize,
  onBlur,
}: {
  isPdf: boolean;
  /** Pages for a PDF, words for an EPUB. */
  size: number;
  blur: boolean;
  disabled?: boolean;
  onSize: (size: number) => void;
  onBlur: (on: boolean) => void;
}) {
  // One step shorter or longer for each reader's part.
  const { step, min, max, unit } = partSizes(isPdf);
  const stepText = isPdf ? "One page" : `${step} words`;
  const change = (by: number) => onSize(Math.min(max, Math.max(min, size + by)));
  return (
    <>
      <DropdownMenuLabel>
        {`${isPdf ? "" : "About "}${size} ${unit}${size === 1 ? "" : "s"} per turn`}
      </DropdownMenuLabel>
      <DropdownMenuItem
        disabled={disabled || size <= min}
        onSelect={(event) => {
          keepOpen(event);
          change(-step);
        }}
      >
        <Minus aria-hidden="true" />
        {stepText} less
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={disabled || size >= max}
        onSelect={(event) => {
          keepOpen(event);
          change(step);
        }}
      >
        <Plus aria-hidden="true" />
        {stepText} more
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem checked={blur} disabled={disabled} onSelect={keepOpen} onCheckedChange={onBlur}>
        Blur outside the part
      </DropdownMenuCheckboxItem>
    </>
  );
}

/** Over the page while someone picks where reading starts. */
export function PickHint({ isPdf, onCancel }: { isPdf: boolean; onCancel: () => void }) {
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-md border border-[#e0a800]/70 bg-[#fff4cc] py-1.5 pl-3 pr-1.5 text-sm text-[#3d2f00] shadow-md"
    >
      <MousePointerClick className="size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">
        {isPdf ? "Tap the page where reading starts" : "Tap the paragraph where reading starts"}
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-7 px-2 text-[#3d2f00] hover:bg-[#3d2f00]/10"
        onClick={onCancel}
      >
        Cancel
      </Button>
    </div>
  );
}
