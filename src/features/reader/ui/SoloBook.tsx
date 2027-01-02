"use client";

import { Crown, LayoutDashboard, SkipForward } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { SidebarSplitter, useSidebarSize } from "@/features/sessions/ui/SidebarSplitter";
import { cn } from "@/lib/utils";
import { loadLastBook } from "../lib/readerStorage";
import { bookId } from "../lib/roomBook";
import { BookReader, type BookReaderHandle, type BookReaderProps, type OpenedBook } from "./BookReader";
import { HostPreviewSidebar } from "./HostPreviewSidebar";
import { PresentQueuePanel } from "./PresentQueuePanel";
import { PartItems, PickHint, TurnBar } from "./TurnBar";
import { TurnFocusView } from "./TurnFocusView";
import { useHostPreview } from "./useHostPreview";

/** The host view is part of the address, so a link can open it and a reload keeps it. */
function useHostView() {
  const hostView = useSearchParams().get("view") === "host";
  const setHostView = useCallback((on: boolean) => {
    const url = new URL(window.location.href);
    if (on) url.searchParams.set("view", "host");
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
  }, []);
  return [hostView, setHostView] as const;
}

/**
 * A book read alone, with a switch that shows it as the host of a session sees it: the turn
 * bar, the highlighted part and the sidebar, with made-up readers. No session is started.
 */
export function SoloBook({
  readerRef,
  onBookChange,
  reopensLastBook = false,
  ...props
}: BookReaderProps & {
  /** Host view opens the last book by itself when no other book was asked for. */
  reopensLastBook?: boolean;
}) {
  const [hostView, setHostView] = useHostView();
  const ownRef = useRef<BookReaderHandle | null>(null);
  const reader = readerRef ?? ownRef;
  const [opened, setOpened] = useState<OpenedBook | null>(null);
  const changeBook = useCallback(
    (book: OpenedBook | null) => {
      setOpened(book);
      onBookChange?.(book);
    },
    [onBookChange],
  );

  const reopensRef = useRef(reopensLastBook && hostView);
  useEffect(() => {
    if (!reopensRef.current) return;
    reopensRef.current = false;
    void loadLastBook().then((last) => {
      // A file opened in the meantime stays open.
      if (last && !reader.current?.getOpenBook()) reader.current?.openBook(last);
    });
  }, [reader]);

  const preview = useHostPreview({
    on: hostView,
    reader,
    bookKey: opened ? bookId(opened) : null,
    isPdf: opened?.format === "pdf",
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const { gridRef, gridStyle, splitter } = useSidebarSize(sidebarOpen, setSidebarOpen);
  const showsPart = hostView && preview.partFullScreen;
  // An open book has the whole window; the page's own heading steps aside.
  const readsAlone = opened !== null && !hostView;
  const fillsScreen = hostView || readsAlone;

  return (
    <>
      {hostView ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-primary/40 bg-card px-3 py-1.5 text-sm">
          <Crown className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="min-w-0 flex-1 basis-64">
            <span className="font-semibold">Host view.</span> This is what a session looks like to its host. The
            readers are made up, and nobody else sees this page.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => setHostView(false)}>
            Back to reading
          </Button>
        </div>
      ) : null}
      {/* The book keeps its place in the page either way, so switching never closes it. */}
      <div
        ref={gridRef}
        style={hostView ? gridStyle : undefined}
        data-host-view={hostView ? "" : undefined}
        data-book-open={readsAlone ? "" : undefined}
        className={cn(
          "min-w-0",
          readsAlone && "min-h-0 flex-1",
          hostView &&
            "relative grid gap-2 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1fr)_var(--sidebar)] lg:grid-rows-[minmax(0,1fr)]",
        )}
      >
        <div className={cn("min-w-0", hostView && "h-[82dvh] min-h-0 lg:h-auto", readsAlone && "h-full min-h-0")}>
          <BookReader
            {...props}
            emptyTitle={props.emptyTitle ?? (hostView ? "Open a book to see it in host view" : undefined)}
            alone={!hostView}
            fill={fillsScreen}
            readerRef={reader}
            onBookChange={changeBook}
            menuItems={
              <>
                <DropdownMenuItem onSelect={() => setHostView(true)}>
                  <Crown aria-hidden="true" />
                  Host view
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/dashboard">
                    <LayoutDashboard aria-hidden="true" />
                    Dashboard
                  </Link>
                </DropdownMenuItem>
              </>
            }
            toolbarAction={
              <Button
                type="button"
                size="sm"
                variant="secondary"
                aria-pressed
                title="See what a session's host sees, without starting one"
                onClick={() => setHostView(false)}
              >
                <Crown aria-hidden="true" />
                Host view
              </Button>
            }
            {...(hostView
              ? {
                  ...preview.readerProps,
                  saveWordHint: "Words can be saved in a real session.",
                  sidePanel: <PresentQueuePanel queue={preview.queue} />,
                  sidePanelCount: Math.max(0, preview.queue.length - 1),
                  pageOverlay: preview.picking ? (
                    <PickHint isPdf={preview.isPdf} onCancel={preview.cancelPick} />
                  ) : null,
                  sessionBar: (
                    <TurnBar
                      reader={preview.queue[0] ? { name: preview.queue[0].name, isViewer: false } : null}
                      next={preview.queue[1] ? { name: preview.queue[1].name, isViewer: false } : null}
                      partLabel={preview.partLabel}
                      onGoToPart={preview.goToPart}
                      pick={{ picking: preview.picking, disabled: false, onToggle: preview.togglePick }}
                      onShowPart={preview.showPart}
                      action={{
                        label: "Next reader",
                        icon: <SkipForward aria-hidden="true" />,
                        busy: false,
                        disabled: preview.queue.length === 0,
                        onClick: preview.nextReader,
                      }}
                      settings={{
                        open: settingsOpen,
                        onOpenChange: setSettingsOpen,
                        items: (
                          <PartItems
                            isPdf={preview.isPdf}
                            size={preview.partSize}
                            blur={preview.blur}
                            onSize={preview.setPartSize}
                            onBlur={preview.setBlur}
                          />
                        ),
                      }}
                    />
                  ),
                }
              : null)}
          />
        </div>
        {hostView ? (
          <>
            <SidebarSplitter {...splitter} />
            <HostPreviewSidebar preview={preview} open={sidebarOpen} onOpenChange={setSidebarOpen} />
          </>
        ) : null}
      </div>
      {showsPart ? (
        <TurnFocusView
          paragraphs={preview.partText}
          partLabel={preview.isPdf ? preview.partLabel : null}
          wordCount={preview.wordCount}
          requiredMs={0}
          remainingMs={0}
          reader={preview.queue[0] ? { name: preview.queue[0].name, isViewer: false } : null}
          nextReaderName={preview.queue[1]?.name ?? null}
          viewerIsNext={false}
          stayOpen={preview.partStaysOpen}
          busy={false}
          moveOn={{ label: "Next reader", busy: false, disabled: false, onClick: preview.nextReader }}
          reducedMotion={preview.reducedMotion}
          language={preview.language}
          saveWordHint="Words can be saved in a real session."
          onStayOpenChange={preview.setPartStaysOpen}
          onDone={preview.nextReader}
          onClose={preview.closePart}
        />
      ) : null}
    </>
  );
}
