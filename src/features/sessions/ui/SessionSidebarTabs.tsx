"use client";

import { PanelRightClose } from "lucide-react";

import { Button } from "@/components/ui/button";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SIDEBAR_SHORTCUT_HINT } from "./SessionSidebarRail";

/** The open sidebar's frame. */
export const SIDEBAR_FRAME =
  "@container/panel flex min-h-0 flex-col overflow-hidden rounded-md border border-border bg-card/92 shadow-sm backdrop-blur-sm animate-in fade-in slide-in-from-right-3 duration-300";

/** Four tabs and the close button share the sidebar's narrowest width. */
const TAB = "flex-1 px-1 text-xs @min-[21rem]/panel:px-2 @min-[21rem]/panel:text-sm";

/** The top of the open sidebar: its tabs and the button that closes it. */
export function SessionSidebarTabs({
  activeQueueCount,
  sidebarId,
  hint = ` (${SIDEBAR_SHORTCUT_HINT})`,
  onClose,
}: {
  activeQueueCount: number;
  sidebarId: string;
  /** The keys that close it, where they work. */
  hint?: string;
  onClose: () => void;
}) {
  return (
    <div className="m-2 mb-0 flex shrink-0 items-center gap-1">
      <TabsList className="w-auto min-w-0 flex-1 rounded-md bg-muted p-1">
        <TabsTrigger value="queue" className={TAB}>
          Queue
          {activeQueueCount > 0 ? (
            <span className="ml-1 hidden rounded-sm bg-primary/15 px-1.5 text-[11px] tabular-nums @min-[21rem]/panel:inline">
              {activeQueueCount}
            </span>
          ) : null}
        </TabsTrigger>
        <TabsTrigger value="words" className={TAB} data-tour="session-words">
          Words
        </TabsTrigger>
        <TabsTrigger value="people" className={TAB}>
          People
        </TabsTrigger>
        <TabsTrigger value="session" className={TAB}>
          Session
        </TabsTrigger>
      </TabsList>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={onClose}
        aria-label={`Close the session sidebar${hint}`}
        aria-controls={sidebarId}
        aria-expanded
        title={`Close the sidebar${hint}`}
        className="shrink-0 text-muted-foreground hover:text-foreground"
      >
        <PanelRightClose className="size-4" />
      </Button>
    </div>
  );
}
