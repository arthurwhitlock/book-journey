"use client";

import { useMutation, useQuery } from "convex/react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Globe2,
  Grid3X3,
  LockKeyhole,
  MoreVertical,
  Pencil,
  type LucideIcon,
  Rows3,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import { hexToRgba, useThemeGlow } from "@/hooks/useThemeGlow";
import { cn } from "@/lib/utils";
import { bookSeedFromSession, type BookSeed } from "../lib/bookSeed";
import {
  countLabel,
  deletionLabel,
  listSessions,
  readSortMode,
  readStatusFilter,
  sessionByline,
  sessionTitle,
  SORT_MODES,
  STATUS_FILTERS,
  summarizeSessions,
  type SessionsSortMode,
  type SessionStatusFilter,
} from "../lib/sessionListing";
import type { SessionListItem } from "../types";
import { BookMenuItems } from "./BookMenuItems";
import { CreateSessionModal } from "./CreateSessionModal";
import { api } from "../../../../convex/_generated/api";
import { userErrorMessage } from "@/lib/errorMessage";

type SessionsViewMode = "compact" | "grid";

function formatRelativeTimeLabel(timestamp: number, now: number) {
  const diff = Math.max(0, now - timestamp);
  const minutes = Math.floor(diff / (1000 * 60));

  if (minutes < 1) {
    return "Just now";
  }

  if (minutes < 60) {
    return `${minutes}m ago`;
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return `${hours}h ago`;
  }

  const days = Math.floor(hours / 24);

  if (days < 7) {
    return `${days}d ago`;
  }

  const weeks = Math.floor(days / 7);

  if (weeks < 5) {
    return `${weeks}w ago`;
  }

  const months = Math.floor(days / 30);

  if (months < 12) {
    return `${months}mo ago`;
  }

  return `${Math.floor(days / 365)}y ago`;
}

function resolveAccessMeta(accessType: SessionListItem["accessType"]) {
  switch (accessType) {
    case "private":
      return { label: "Private", icon: ShieldCheck };
    case "passcode":
      return { label: "Passcode", icon: LockKeyhole };
    case "public":
    default:
      return { label: "Public", icon: Globe2 };
  }
}

type ViewToggleButtonProps = {
  mode: SessionsViewMode;
  activeMode: SessionsViewMode;
  onSelect: (mode: SessionsViewMode) => void;
  icon: LucideIcon;
  label: string;
};

function ViewToggleButton({
  mode,
  activeMode,
  onSelect,
  icon: Icon,
  label,
}: ViewToggleButtonProps) {
  const isActive = mode === activeMode;

  return (
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      aria-pressed={isActive}
      aria-label={label}
      title={label}
      onClick={() => onSelect(mode)}
      className={cn(
        "size-7",
        isActive ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
    </Button>
  );
}

type SessionsFilterMenuProps = {
  status: SessionStatusFilter;
  onStatusChange: (status: SessionStatusFilter) => void;
  sort: SessionsSortMode;
  onSortChange: (sort: SessionsSortMode) => void;
  counts: Record<SessionStatusFilter, number>;
};

/** Filter and sort in one place. The button always says what is chosen. */
function SessionsFilterMenu({
  status,
  onStatusChange,
  sort,
  onSortChange,
  counts,
}: SessionsFilterMenuProps) {
  const statusLabel = STATUS_FILTERS.find((option) => option.value === status)?.label;
  const sortLabel = SORT_MODES.find((option) => option.value === sort)?.label;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={`Filter and sort. Showing: ${statusLabel}. Sorted by: ${sortLabel}`}
        >
          <SlidersHorizontal className="size-4" aria-hidden="true" />
          <span className="hidden sm:inline">
            {status === "all" ? sortLabel : `${statusLabel}, ${sortLabel}`}
          </span>
          {status !== "all" ? (
            <span className="size-1.5 rounded-full bg-primary sm:hidden" aria-hidden="true" />
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Show</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={status}
          onValueChange={(value) => onStatusChange(readStatusFilter(value))}
        >
          {STATUS_FILTERS.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
              <DropdownMenuShortcut className="tracking-normal">
                {counts[option.value]}
              </DropdownMenuShortcut>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={sort}
          onValueChange={(value) => onSortChange(readSortMode(value))}
        >
          {SORT_MODES.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ActiveBadge({ className }: { className?: string }) {
  const { orb } = useThemeGlow();

  return (
    <Badge
      className={cn("border border-border bg-card/95 text-xs text-foreground", className)}
    >
      <span
        className="size-1.5 rounded-full"
        style={{ backgroundColor: hexToRgba(orb, 0.85) }}
      />
      Active
    </Badge>
  );
}

function SessionCover({
  coverUrl,
  className,
}: {
  coverUrl?: string;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex items-center justify-center bg-muted bg-cover bg-center text-muted-foreground/60",
        className
      )}
      style={
        coverUrl ? { backgroundImage: `url(${JSON.stringify(coverUrl)})` } : undefined
      }
    >
      {coverUrl ? null : <BookOpen className="size-1/4 min-w-4" />}
    </div>
  );
}

type EditSessionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: SessionListItem;
};

function EditSessionDialog({
  open,
  onOpenChange,
  session,
}: EditSessionDialogProps) {
  const updateSession = useMutation(api.sessions.updateSessionServer);
  const [bookTitle, setBookTitle] = useState(session.bookTitle);
  const [authorName, setAuthorName] = useState(session.authorName ?? "");
  const [title, setTitle] = useState(session.title ?? "");
  const [bookCoverUrl, setBookCoverUrl] = useState(session.bookCoverUrl ?? "");
  const [synopsis, setSynopsis] = useState(session.synopsis ?? "");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    setBookTitle(session.bookTitle);
    setAuthorName(session.authorName ?? "");
    setTitle(session.title ?? "");
    setBookCoverUrl(session.bookCoverUrl ?? "");
    setSynopsis(session.synopsis ?? "");
  }, [open, session]);

  const normalizedBookTitle = bookTitle.trim();
  const normalizedAuthorName = authorName.trim();
  const normalizedTitle = title.trim();
  const normalizedBookCoverUrl = bookCoverUrl.trim();
  const normalizedSynopsis = synopsis.trim();

  const hasChanges =
    normalizedBookTitle !== session.bookTitle.trim() ||
    normalizedAuthorName !== (session.authorName ?? "").trim() ||
    normalizedTitle !== (session.title ?? "").trim() ||
    normalizedBookCoverUrl !== (session.bookCoverUrl ?? "").trim() ||
    normalizedSynopsis !== (session.synopsis ?? "").trim();

  async function handleSave() {
    if (!normalizedBookTitle) {
      toast.error("Book title cannot be empty.");
      return;
    }

    setIsSaving(true);
    try {
      await updateSession({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        sessionId: session._id as any,
        bookTitle: normalizedBookTitle,
        authorName: normalizedAuthorName || undefined,
        title: normalizedTitle || undefined,
        bookCoverUrl: normalizedBookCoverUrl || undefined,
        synopsis: normalizedSynopsis || undefined,
      });
      toast.success("Session updated");
      onOpenChange(false);
    } catch (error) {
      toast.error(
        userErrorMessage(error, "Failed to update session.")
      );
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit session</DialogTitle>
          <DialogDescription>
            Update the card-facing book identity. Room details still live inside
            the session.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-1 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <label className="text-sm font-medium text-foreground">
              Book title
            </label>
            <Input
              value={bookTitle}
              onChange={(event) => setBookTitle(event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">
              Session title
            </label>
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Optional display title"
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-foreground">
              Author
            </label>
            <Input
              value={authorName}
              onChange={(event) => setAuthorName(event.target.value)}
              placeholder="Optional"
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <label className="text-sm font-medium text-foreground">
              Book cover URL
            </label>
            <Input
              value={bookCoverUrl}
              onChange={(event) => setBookCoverUrl(event.target.value)}
              placeholder="https://..."
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <label className="text-sm font-medium text-foreground">
              Synopsis
            </label>
            <Textarea
              value={synopsis}
              onChange={(event) => setSynopsis(event.target.value)}
              placeholder="Optional session note"
              rows={4}
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => {
              void handleSave();
            }}
            disabled={isSaving || !hasChanges}
          >
            {isSaving ? "Saving..." : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const SESSIONS_GRID_CLASS = "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4";
const SESSIONS_ROWS_CLASS =
  "divide-y divide-border overflow-hidden rounded-md border border-border bg-card/75";

function renderLoadingSkeleton(viewMode: SessionsViewMode) {
  if (viewMode === "compact") {
    return (
      <div className={SESSIONS_ROWS_CLASS}>
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={`sessions-skeleton-${index}`} className="flex items-center gap-3 px-3 py-2.5">
            <Skeleton className="aspect-[3/4] w-10 shrink-0 rounded-sm" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={SESSIONS_GRID_CLASS}>
      {Array.from({ length: 4 }).map((_, index) => (
        <div key={`sessions-skeleton-${index}`} className="space-y-2">
          <Skeleton className="aspect-[4/5] w-full rounded-md" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

type SessionCardProps = {
  session: SessionListItem;
  viewMode: SessionsViewMode;
  now: number;
  index: number;
  onNewSession: () => void;
};

function SessionCard({ session, viewMode, now, index, onNewSession }: SessionCardProps) {
  const deleteSession = useMutation(api.sessions.deleteSessionServer);
  const { itemShadow } = useThemeGlow();
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  async function handleDelete() {
    setIsDeleting(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await deleteSession({ sessionId: session._id as any });
      setIsDeleteOpen(false);
      toast.success("Session deleted");
    } catch (error) {
      toast.error(
        userErrorMessage(error, "Failed to delete session.")
      );
    } finally {
      setIsDeleting(false);
    }
  }

  const title = sessionTitle(session);
  const byline = sessionByline(session);
  const isActive = session.status === "active";
  const accessMeta = resolveAccessMeta(session.accessType);
  const AccessIcon = accessMeta.icon;
  const readers = countLabel(session.participantCount ?? 0, "reader");
  const queued = session.activeQueueCount ? `${session.activeQueueCount} in queue` : null;
  const timing = isActive
    ? `Started ${formatRelativeTimeLabel(session.createdAt, now)}`
    : `Ended ${formatRelativeTimeLabel(session.endedAt ?? session.createdAt, now)}`;
  const deletion = isActive ? null : deletionLabel(session.endedAt, now);

  const access = (
    <span title={accessMeta.label} className="relative z-10 mt-px shrink-0">
      <AccessIcon className="size-3.5" aria-hidden="true" />
      <span className="sr-only">{accessMeta.label}</span>
    </span>
  );

  // The title's link covers the whole card; only the menu sits above it.
  const titleLink = (
    <Link
      href={buildSessionPathFromSessionId(session._id)}
      className="after:absolute after:inset-0 after:rounded-md focus-visible:outline-none! focus-visible:after:outline-3 focus-visible:after:-outline-offset-3 focus-visible:after:outline-[var(--focus)]"
    >
      {title}
    </Link>
  );

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className={cn(
            "z-10 shrink-0 rounded-full text-muted-foreground hover:text-foreground",
            viewMode === "grid"
              ? "absolute right-2 top-2 bg-card/90 text-foreground hover:bg-card"
              : "relative"
          )}
          aria-label={`Options for ${title}`}
        >
          <MoreVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <BookMenuItems sessionId={session._id} onNewSession={onNewSession} />
        <DropdownMenuSeparator />
        {isActive ? (
          <>
            <DropdownMenuItem onSelect={() => setIsEditOpen(true)}>
              <Pencil className="size-4" />
              Edit details
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => setIsDeleteOpen(true)}
        >
          <Trash2 className="size-4" />
          Delete session
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <li className={viewMode === "grid" ? "min-w-0" : undefined}>
      {viewMode === "compact" ? (
        <div className="relative flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50">
          <SessionCover
            coverUrl={session.bookCoverUrl}
            className="aspect-[3/4] w-10 shrink-0 rounded-sm border border-border"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-foreground">{titleLink}</p>
            {byline ? (
              <p className="mt-1 truncate text-xs text-muted-foreground">{byline}</p>
            ) : null}
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              {access}
              <span className="truncate">
                {[readers, queued].filter(Boolean).join(" · ")}
              </span>
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
            {isActive ? <ActiveBadge /> : null}
            {/* Phones keep the title readable; the start or end time needs a wider row. */}
            <span className="hidden sm:inline">{timing}</span>
            {deletion ? <span>{deletion}</span> : null}
          </div>
          {menu}
        </div>
      ) : (
        <Card
          className="relative isolate h-full gap-0 overflow-hidden bg-card/90 py-0 transition-all duration-250 hover:-translate-y-0.5 hover:bg-card animate-in fade-in slide-in-from-bottom-1"
          style={{
            animationDelay: `${Math.min(index * 45, 180)}ms`,
            boxShadow: itemShadow,
          }}
        >
          <SessionCover
            coverUrl={session.bookCoverUrl}
            className={cn("aspect-[4/5] w-full", isActive ? "" : "opacity-75")}
          />
          {isActive ? <ActiveBadge className="absolute left-2 top-2" /> : null}
          {menu}
          <CardContent className="flex flex-1 flex-col gap-1.5 p-3.5">
            <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
              {titleLink}
            </p>
            {byline ? (
              <p className="truncate text-xs text-muted-foreground">{byline}</p>
            ) : null}
            <div className="mt-auto space-y-1 pt-2.5 text-xs text-muted-foreground">
              <p className="flex items-start gap-1.5">
                {access}
                <span>{[readers, queued].filter(Boolean).join(" · ")}</span>
              </p>
              <p>{timing}</p>
              {deletion ? <p>{deletion}</p> : null}
            </div>
          </CardContent>
        </Card>
      )}

      <EditSessionDialog
        open={isEditOpen}
        onOpenChange={setIsEditOpen}
        session={session}
      />

      <AlertDialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this session?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{title}&quot; and all its data
              (queue, words, participants) will be permanently deleted. This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isDeleting}
              onClick={() => {
                void handleDelete();
              }}
            >
              {isDeleting ? "Deleting..." : "Delete session"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

export function MySessionsList() {
  const sessions = useQuery(api.sessions.listMySessionsServer);

  const [createOpen, setCreateOpen] = useState(false);
  const [createBook, setCreateBook] = useState<BookSeed | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [searchQuery, setSearchQuery] = useState("");
  const [viewMode, setViewMode] = useState<SessionsViewMode>(() => {
    if (typeof window === "undefined") return "grid";
    const stored = window.localStorage.getItem("sessions-view-mode");
    return stored === "compact" ? "compact" : "grid";
  });
  const [statusFilter, setStatusFilter] = useState<SessionStatusFilter>(() =>
    typeof window === "undefined"
      ? "all"
      : readStatusFilter(window.localStorage.getItem("sessions-status-filter"))
  );
  const [sortMode, setSortMode] = useState<SessionsSortMode>(() =>
    readSortMode(
      typeof window === "undefined"
        ? null
        : window.localStorage.getItem("sessions-sort-mode")
    )
  );

  function handleViewModeChange(mode: SessionsViewMode) {
    setViewMode(mode);
    window.localStorage.setItem("sessions-view-mode", mode);
  }

  function handleStatusFilterChange(mode: SessionStatusFilter) {
    setStatusFilter(mode);
    window.localStorage.setItem("sessions-status-filter", mode);
  }

  function handleSortModeChange(mode: SessionsSortMode) {
    setSortMode(mode);
    window.localStorage.setItem("sessions-sort-mode", mode);
  }

  function clearFilters() {
    setSearchQuery("");
    handleStatusFilterChange("all");
  }

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 60_000);

    return () => {
      window.clearInterval(interval);
    };
  }, []);

  const normalizedSessions = useMemo(() => sessions ?? [], [sessions]);
  const totals = useMemo(() => summarizeSessions(normalizedSessions), [normalizedSessions]);
  const filteredSessions = useMemo(
    () =>
      listSessions(normalizedSessions, {
        search: searchQuery,
        status: statusFilter,
        sort: sortMode,
      }),
    [normalizedSessions, searchQuery, sortMode, statusFilter]
  );
  const shown = useMemo(() => summarizeSessions(filteredSessions), [filteredSessions]);
  const isFiltered = searchQuery.trim().length > 0 || statusFilter !== "all";

  if (sessions === undefined) {
    return renderLoadingSkeleton(viewMode);
  }

  if (normalizedSessions.length === 0) {
    return (
      <Card className="border-border bg-card/75 py-8">
        <CardContent className="relative flex min-h-44 flex-col items-center justify-center gap-2.5 px-4 text-center">
          <span className="inline-flex size-10 items-center justify-center rounded-full border border-border bg-muted/70 text-foreground">
            <Sparkles className="size-5" />
          </span>
          <p className="text-base font-semibold text-foreground">
            No sessions yet
          </p>
          <p className="max-w-sm text-sm text-muted-foreground">
            Create your first session and start reading live with your group.
          </p>
          <div className="pt-1">
            <CreateSessionModal />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Title, author, code"
              aria-label="Search your sessions by title, author or invite code"
              className="text-ellipsis pl-9"
            />
          </div>
          <SessionsFilterMenu
            status={statusFilter}
            onStatusChange={handleStatusFilterChange}
            sort={sortMode}
            onSortChange={handleSortModeChange}
            counts={{ all: totals.total, active: totals.active, ended: totals.ended }}
          />
          <div
            role="group"
            aria-label="View"
            className="flex h-9 shrink-0 items-center gap-0.5 rounded-md border border-border px-1"
          >
            <ViewToggleButton
              mode="grid"
              activeMode={viewMode}
              onSelect={handleViewModeChange}
              icon={Grid3X3}
              label="Grid"
            />
            <ViewToggleButton
              mode="compact"
              activeMode={viewMode}
              onSelect={handleViewModeChange}
              icon={Rows3}
              label="Compact"
            />
          </div>
        </div>

        <div className="flex min-h-6 items-center gap-2 px-1 text-xs text-muted-foreground">
          <p>
            {[
              isFiltered
                ? `${shown.total} of ${countLabel(totals.total, "session")}`
                : countLabel(totals.total, "session"),
              statusFilter === "all" ? `${shown.active} active` : null,
              countLabel(shown.readers, "reader"),
              `${shown.queued} in queue`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {isFiltered ? (
            <Button type="button" size="xs" variant="ghost" onClick={clearFilters}>
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      {filteredSessions.length === 0 ? (
        <Card className="border-border bg-card/75 py-4">
          <CardContent className="px-4 text-sm text-muted-foreground">
            {searchQuery.trim().length > 0 ? (
              <>
                No sessions match{" "}
                <span className="font-medium text-foreground">
                  &quot;{searchQuery}&quot;
                </span>
                .
              </>
            ) : (
              <>No sessions match the current filters.</>
            )}
          </CardContent>
        </Card>
      ) : null}

      <ul
        className={cn(
          viewMode === "grid" ? SESSIONS_GRID_CLASS : SESSIONS_ROWS_CLASS,
          filteredSessions.length === 0 && "hidden"
        )}
      >
        {filteredSessions.map((session, index) => (
          <SessionCard
            key={session._id}
            session={session}
            viewMode={viewMode}
            now={now}
            index={index}
            onNewSession={() => {
              setCreateBook(bookSeedFromSession(session));
              setCreateOpen(true);
            }}
          />
        ))}
      </ul>

      <CreateSessionModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        hideTrigger
        initialBook={createBook}
      />
    </div>
  );
}
