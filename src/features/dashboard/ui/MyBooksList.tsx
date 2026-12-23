"use client";

import { BookOpen, ChevronDown, ChevronUp, Copy, FileUp, Library, Lock, MoreVertical, Pencil, Plus, Trash2, Users } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import type { BookSeed } from "@/features/sessions/lib/bookSeed";
import { CreateSessionModal } from "@/features/sessions/ui/CreateSessionModal";
import { useThemeGlow } from "@/hooks/useThemeGlow";
import { cn } from "@/lib/utils";
import { seedOf, useMyBooks } from "../hooks/useMyBooks";
import { describeSession, fileNoteOf, liveHeadingOf, sessionActionLabel, sharedRoomOf, type MyBook } from "../lib/myBooks";
import { splitShelves } from "../lib/shelfLayout";
import { AddBookDialog } from "./AddBookDialog";
import { EditBookForm } from "./SessionNotebook";

/** Books a section shows before "Show all", on phones and on wider screens. */
const FIRST_ON_PHONE = 3;
const FIRST_SHOWN = 6;

/** The saved cover, with a sharper copy on top of it when /api/cover finds one. */
function coverLayers(coverUrl: string) {
  const saved = `url(${JSON.stringify(coverUrl)})`;
  if (!/^https?:\/\//i.test(coverUrl)) return saved;
  return `url("/api/cover?best=1&url=${encodeURIComponent(coverUrl)}"), ${saved}`;
}

type RowActions = {
  hasFile: (book: MyBook) => boolean;
  onRead: (book: MyBook) => void;
  onPickFile: (book: MyBook) => void;
  onStartSession: (book: MyBook) => void;
  onInvite: (sessionId: string) => void;
  onEdit: (book: MyBook) => void;
  onDelete: (book: MyBook) => void;
};

function BookRow({ book, className, actions }: { book: MyBook; className?: string; actions: RowActions }) {
  const { itemShadow } = useThemeGlow();
  const hasFile = actions.hasFile(book);
  const canRead = hasFile || Boolean(sharedRoomOf(book));
  const live = book.sessions.filter((s) => s.live);
  const liveHeading = liveHeadingOf(book);
  const fileNote = fileNoteOf(book, hasFile);

  return (
    <li
      className={cn("flex min-w-0 gap-3 rounded-md border border-border bg-card/75 p-3", className)}
      style={{ boxShadow: itemShadow }}
    >
      <div
        aria-hidden="true"
        className="flex h-24 w-16 shrink-0 items-center justify-center rounded-sm border border-border bg-muted bg-cover bg-center text-muted-foreground"
        style={book.coverUrl ? { backgroundImage: coverLayers(book.coverUrl) } : undefined}
      >
        {book.coverUrl ? null : <BookOpen className="size-4" />}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-foreground" title={book.title}>
              {book.title}
            </p>
            {book.authorName ? <p className="mt-1 truncate text-xs text-muted-foreground">by {book.authorName}</p> : null}
            {fileNote ? <p className="mt-1 truncate text-xs text-muted-foreground">{fileNote}</p> : null}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="-mt-1 -mr-1 shrink-0 rounded-full text-muted-foreground hover:text-foreground"
                aria-label={`Options for ${book.title}`}
              >
                <MoreVertical className="size-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={() => actions.onEdit(book)}>
                <Pencil className="size-4" aria-hidden="true" />
                Edit this book
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => actions.onDelete(book)}>
                <Trash2 className="size-4" aria-hidden="true" />
                Delete this book
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {canRead ? (
            <Button type="button" size="xs" className="h-7" onClick={() => actions.onRead(book)}>
              <BookOpen aria-hidden="true" />
              Read by myself
            </Button>
          ) : (
            <Button type="button" size="xs" variant="outline" className="h-7" onClick={() => actions.onPickFile(book)}>
              <FileUp aria-hidden="true" />
              Add its file
            </Button>
          )}
          <Button type="button" size="xs" variant="outline" className="h-7" onClick={() => actions.onStartSession(book)}>
            <Users aria-hidden="true" />
            Start a session
          </Button>
        </div>

        {live.length ? (
          <div className="mt-3 border-t border-border pt-3">
            <p className="text-xs font-medium text-foreground">{liveHeading}</p>
            <ul>
              {live.map((session) => (
                <li key={session.id} className="mt-1 flex items-center gap-1.5">
                  <span className="flex min-w-0 flex-1 items-center gap-1 text-xs text-muted-foreground">
                    {session.needsPasscode ? <Lock className="size-3 shrink-0" aria-label="Needs a passcode" /> : null}
                    <span className="truncate" title={describeSession(session)}>
                      {describeSession(session)}
                    </span>
                  </span>
                  {session.role !== "open" ? (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => actions.onInvite(session.id)}
                      aria-label={`Copy the invite link to ${session.title}`}
                      title="Copy invite link"
                    >
                      <Copy aria-hidden="true" />
                    </Button>
                  ) : null}
                  <Button asChild size="xs" variant="secondary" className="h-7">
                    <Link href={buildSessionPathFromSessionId(session.id)} aria-label={`${sessionActionLabel(session)} ${session.title}`}>
                      {sessionActionLabel(session)}
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function BooksSection({ title, books, emptyText, actions }: { title: string; books: MyBook[]; emptyText: string; actions: RowActions }) {
  const [all, setAll] = useState(false);
  return (
    <section aria-label={title}>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
        {title}
        <Badge variant="secondary" className="rounded-sm px-1.5 py-0 text-xs tabular-nums">
          {books.length}
        </Badge>
      </h3>
      {books.length ? (
        <ul className="grid items-start gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {books.map((book, index) =>
            all || index < FIRST_SHOWN ? (
              <BookRow
                key={book.key}
                book={book}
                className={!all && index >= FIRST_ON_PHONE ? "max-md:hidden" : undefined}
                actions={actions}
              />
            ) : null,
          )}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      )}
      {books.length > FIRST_ON_PHONE ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-expanded={all}
          onClick={() => setAll((prev) => !prev)}
          className={cn("mt-2 text-muted-foreground hover:text-foreground", books.length <= FIRST_SHOWN && "md:hidden")}
        >
          {all ? <ChevronUp className="size-4" aria-hidden="true" /> : <ChevronDown className="size-4" aria-hidden="true" />}
          {all ? "Show fewer" : `Show all ${books.length}`}
        </Button>
      ) : null}
    </section>
  );
}

/**
 * The two bookcases of Shelf view as a list: My Books, then More books, with the same
 * books in the same order and the same things to do with each. Phones and browsers
 * without the 3D room only have this one.
 */
export function MyBooksList({ isGuest }: { isGuest: boolean | undefined }) {
  const { cardShadow } = useThemeGlow();
  const { myBooks, loading, markLocalFile, hasFile, readAlone, addFile, saveDetails, deleteBook, copyInvite } = useMyBooks();
  const shelves = useMemo(() => splitShelves(myBooks), [myBooks]);

  const [addOpen, setAddOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createBook, setCreateBook] = useState<BookSeed | null>(null);
  /** The book being edited or deleted, by key, so the dialogs follow its changes. */
  const [askedKey, setAskedKey] = useState<string | null>(null);
  const [asking, setAsking] = useState<"edit" | "delete" | null>(null);
  const asked = askedKey === null ? null : (myBooks.find((book) => book.key === askedKey) ?? null);
  const ask = (what: "edit" | "delete", book: MyBook) => {
    setAskedKey(book.key);
    setAsking(what);
  };
  const stopAsking = () => setAsking(null);

  const fileInput = useRef<HTMLInputElement>(null);
  /** The book the file picker is open for. */
  const fileFor = useRef<MyBook | null>(null);
  const pickFile = (book: MyBook) => {
    fileFor.current = book;
    fileInput.current?.click();
  };

  const actions: RowActions = {
    hasFile,
    onRead: readAlone,
    onPickFile: pickFile,
    onStartSession: (book) => {
      setCreateBook(seedOf(book));
      setCreateOpen(true);
    },
    onInvite: copyInvite,
    onEdit: (book) => ask("edit", book),
    onDelete: (book) => ask("delete", book),
  };

  return (
    <Card
      data-tour="books"
      className="animate-in fade-in slide-in-from-bottom-3 [animation-delay:60ms] animation-duration-[500ms] fill-mode-[both] border border-border bg-card/90 lg:col-span-12"
      style={{ boxShadow: cardShadow }}
    >
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="font-display text-xl font-medium">Books</CardTitle>
          <CardDescription className="mt-1.5">Everything on your shelves, newest first.</CardDescription>
        </div>
        <div className="flex flex-wrap gap-2" data-tour="add-book">
          <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" aria-hidden="true" />
            Add a book
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/books">
              <Library className="size-4" aria-hidden="true" />
              Free books
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {isGuest ? <p className="text-xs text-muted-foreground">Guest shelves are cleared when you sign out.</p> : null}
        {loading ? (
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Loading your books">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-[102px] w-full rounded-md" />
            ))}
          </div>
        ) : (
          <>
            <BooksSection
              title="My Books"
              books={shelves.mine}
              emptyText="Your shelves are empty. Add a book to start."
              actions={actions}
            />
            <BooksSection
              title="More books"
              books={shelves.more}
              emptyText="Nothing here yet. When the My Books shelves are full, the rest of your books go here."
              actions={actions}
            />
          </>
        )}
      </CardContent>

      <input
        ref={fileInput}
        type="file"
        accept=".epub,.pdf,application/epub+zip,application/pdf"
        className="hidden"
        onChange={(event) => {
          const picked = event.target.files?.[0];
          event.target.value = "";
          if (picked && fileFor.current) void addFile(fileFor.current, picked);
        }}
      />

      <AddBookDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onAdded={(id, fileKept) => {
          if (fileKept) markLocalFile(id);
        }}
      />
      <CreateSessionModal open={createOpen} onOpenChange={setCreateOpen} hideTrigger initialBook={createBook} />

      <Dialog open={asking === "edit" && asked !== null} onOpenChange={(open) => (open ? undefined : stopAsking())}>
        <DialogContent className="bj-paper max-h-[90dvh] max-w-lg overflow-y-auto rounded-(--bj-sheet) border-0">
          <DialogTitle className="font-display text-2xl font-medium text-[var(--paper-ink)]">Edit this book</DialogTitle>
          <DialogDescription className="sr-only">Change its title, author, cover, text or file.</DialogDescription>
          {asked ? (
            <EditBookForm
              key={asked.key}
              book={asked}
              hasFile={hasFile(asked)}
              onPickFile={() => pickFile(asked)}
              onCancel={stopAsking}
              onSave={async (details) => {
                const saved = (await saveDetails(asked, details)) !== null;
                if (saved) stopAsking();
                return saved;
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <AlertDialog open={asking === "delete" && asked !== null} onOpenChange={(open) => (open ? undefined : stopAsking())}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this book?</AlertDialogTitle>
            <AlertDialogDescription>
              {asked
                ? `“${asked.title}” leaves My Books. ${
                    asked.file || hasFile(asked)
                      ? "Its file on this device is deleted too. Sessions you had with it stay."
                      : "Sessions you had with it stay."
                  }`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (asked) deleteBook(asked);
              }}
            >
              Delete the book
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
