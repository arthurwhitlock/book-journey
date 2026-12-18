"use client";

import { BookOpen, Check, Copy, DoorOpen, FileUp, Lock, NotebookPen, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { BookSession, MyBook } from "../lib/myBooks";

type NotebookProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The book in your hands, or null when you only look at the shelves. */
  book: MyBook | null;
  /** Its file is on this device, or a room you are in shares one. */
  canRead: boolean;
  liveSessions: BookSession[];
  loading: boolean;
  onEnter: (sessionId: string) => void;
  onInvite: (sessionId: string) => void;
  onStartSession: (book: MyBook | null) => void;
  onReadAlone: (book: MyBook) => void;
  onAddFile: (book: MyBook, file: File) => void;
  /** Asks to delete the book: the notebook shows a confirmation first. */
  deleteAsked: boolean;
  onAskDelete: (book: MyBook) => void;
  onCancelDelete: () => void;
  onDelete: (book: MyBook) => void;
  /** Edits the book's details: the notebook shows a small form in place of the buttons. */
  editAsked: boolean;
  onAskEdit: (book: MyBook) => void;
  onCancelEdit: () => void;
  /** Saves the edit; resolves true when it was saved. */
  onSaveEdit: (book: MyBook, details: BookDetails) => Promise<boolean>;
  onAddBook: () => void;
};

export type BookDetails = { title: string; authorName: string; coverUrl: string; synopsis: string };

function PaperButton({
  children,
  primary,
  danger,
  className,
  ...props
}: ComponentProps<"button"> & { primary?: boolean; danger?: boolean }) {
  return (
    <button
      type="button"
      data-primary={primary ? "true" : undefined}
      data-danger={danger ? "true" : undefined}
      className={cn("bj-paper-button inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-sm", className)}
      {...props}
    >
      {children}
    </button>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mt-5 mb-1.5 text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-[var(--paper-soft)]">
      {children}
    </h3>
  );
}

function describe(session: BookSession) {
  if (!session.live) return "Ended";
  const parts: string[] = [];
  if (session.role === "host") parts.push("You host it");
  else if (session.hostName) parts.push(`Hosted by ${session.hostName}`);
  if (session.readingNow) parts.push(`${session.readingNow} is reading`);
  else if (session.readers !== undefined) parts.push(`${session.readers} ${session.readers === 1 ? "reader" : "readers"}`);
  if (session.waiting) parts.push(`${session.waiting} in line`);
  // Said in words, so a code asked for on joining is no surprise.
  if (session.needsPasscode && session.role === "open") parts.push("Needs the host's code");
  return parts.join(" · ");
}

function SessionRow({
  session,
  showBook,
  onEnter,
  onInvite,
}: {
  session: BookSession;
  showBook: boolean;
  onEnter: (id: string) => void;
  onInvite: (id: string) => void;
}) {
  const label = session.role === "open" ? "Join" : session.live ? "Enter" : "Open";
  return (
    <li className="flex items-center gap-2 border-b border-[rgba(43,31,20,0.12)] py-2 last:border-b-0">
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-2 shrink-0 self-start rounded-full",
          session.live ? "bg-[#b0483a]" : "bg-[rgba(43,31,20,0.25)]",
        )}
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-[1.05rem] leading-tight">
          {showBook ? session.bookTitle : session.title}
        </span>
        <span className="flex items-center gap-1 truncate text-xs text-[var(--paper-soft)]">
          {session.needsPasscode ? <Lock className="size-3 shrink-0" aria-label="Needs a passcode" /> : null}
          {describe(session)}
        </span>
      </span>
      {session.live && session.role !== "open" ? (
        <PaperButton className="px-2" onClick={() => onInvite(session.id)} aria-label={`Copy the invite link to ${session.title}`} title="Copy invite link">
          <Copy className="size-3.5" aria-hidden="true" />
        </PaperButton>
      ) : null}
      <PaperButton primary={session.live} onClick={() => onEnter(session.id)}>
        {label}
      </PaperButton>
    </li>
  );
}

function EditBookForm({
  book,
  hasFile,
  onPickFile,
  onCancel,
  onSave,
}: {
  book: MyBook;
  hasFile: boolean;
  onPickFile: () => void;
  onCancel: () => void;
  onSave: (details: BookDetails) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(book.title);
  const [authorName, setAuthorName] = useState(book.authorName ?? "");
  const [coverUrl, setCoverUrl] = useState(book.coverUrl ?? "");
  const [synopsis, setSynopsis] = useState(book.synopsis ?? "");
  const [saving, setSaving] = useState(false);
  const coverOk = !coverUrl.trim() || /^https?:\/\//i.test(coverUrl.trim());
  const canSave = Boolean(title.trim()) && coverOk && !saving;

  return (
    <form
      aria-label={`Edit ${book.title}`}
      className="bj-rise flex flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSave) return;
        setSaving(true);
        void onSave({ title, authorName, coverUrl, synopsis }).then((saved) => {
          if (!saved) setSaving(false);
        });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <label className="flex flex-col gap-1 text-xs text-[var(--paper-soft)]">
        Title
        <input className="bj-paper-field" value={title} maxLength={200} required autoFocus onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-[var(--paper-soft)]">
        Author
        <input className="bj-paper-field" value={authorName} maxLength={120} onChange={(e) => setAuthorName(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-[var(--paper-soft)]">
        Cover picture address
        <input
          className="bj-paper-field"
          value={coverUrl}
          inputMode="url"
          placeholder="https://…"
          maxLength={2000}
          aria-invalid={!coverOk || undefined}
          onChange={(e) => setCoverUrl(e.target.value)}
        />
        {!coverOk ? <span className="text-[#8f2f24]">Start it with https://</span> : null}
      </label>
      <label className="flex flex-col gap-1 text-xs text-[var(--paper-soft)]">
        What it&apos;s about
        <textarea className="bj-paper-field min-h-20 resize-y" value={synopsis} maxLength={2000} onChange={(e) => setSynopsis(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <PaperButton onClick={onPickFile}>
          <FileUp className="size-4" aria-hidden="true" />
          {hasFile ? "Change its file" : "Add its file"}
        </PaperButton>
        {book.file ? <span className="min-w-0 truncate text-xs text-[var(--paper-soft)]">{book.file.name}</span> : null}
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <PaperButton primary type="submit" disabled={!canSave}>
          <Check className="size-4" aria-hidden="true" />
          {saving ? "Saving…" : "Save changes"}
        </PaperButton>
        <PaperButton onClick={onCancel}>Cancel</PaperButton>
      </div>
    </form>
  );
}

/**
 * The notebook that slides out from the left over the room: starting, entering and
 * joining sessions, for the book in your hands or for any live session.
 */
/** How long the notebook takes to slide out; matches .bj-notebook-leave. */
const NOTEBOOK_LEAVE_MS = 220;

export function SessionNotebook({
  open,
  onOpenChange,
  book,
  canRead,
  liveSessions,
  loading,
  onEnter,
  onInvite,
  onStartSession,
  onReadAlone,
  onAddFile,
  deleteAsked,
  onAskDelete,
  onCancelDelete,
  onDelete,
  editAsked,
  onAskEdit,
  onCancelEdit,
  onSaveEdit,
  onAddBook,
}: NotebookProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const liveCount = liveSessions.length;
  const bookLive = book ? book.sessions.filter((s) => s.live) : [];
  const bookPast = book ? book.sessions.filter((s) => !s.live && s.role === "host").slice(0, 4) : [];
  const otherLive = book ? liveSessions.filter((s) => !book.sessions.some((b) => b.id === s.id)) : liveSessions;

  // On closing, the notebook stays drawn a moment longer, to slide back out.
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) {
      setShown(true);
      return;
    }
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setShown(false), still ? 0 : NOTEBOOK_LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  const leaving = !open && shown;

  if (!open && !leaving) {
    return (
      <button
        type="button"
        onClick={() => onOpenChange(true)}
        className="bj-paper bj-pop pointer-events-auto fixed top-1/2 left-0 z-20 flex -translate-y-1/2 flex-col items-center gap-2 rounded-r-[3px] px-2 py-4 text-[var(--paper-ink)]"
        aria-label={`Open the sessions notebook${liveCount ? `, ${liveCount} live` : ""}`}
      >
        <NotebookPen className="size-4" aria-hidden="true" />
        <span className="text-xs font-semibold uppercase tracking-[0.2em] [writing-mode:vertical-rl] rotate-180">
          Sessions
        </span>
        {liveCount ? (
          <span className="flex size-5 items-center justify-center rounded-full bg-[#b0483a] text-[0.65rem] font-semibold text-white tabular-nums">
            {liveCount}
          </span>
        ) : null}
      </button>
    );
  }

  return (
    <aside
      aria-label="Sessions notebook"
      data-book-avoid="left"
      aria-hidden={leaving || undefined}
      className={cn(
        "bj-paper bj-paper-margin pointer-events-auto fixed bottom-5 left-0 z-20 flex w-[var(--bj-notebook-width)] flex-col rounded-r-[4px]",
        leaving ? "bj-notebook-leave" : "bj-notebook-enter",
      )}
      style={{ top: "calc(var(--bj-room-top, 4.5rem) + 0.75rem)" }}
    >
      {/* the binding */}
      <div aria-hidden="true" className="absolute inset-y-4 left-2 flex flex-col justify-between">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className="block h-2.5 w-5 rounded-full border-2 border-[#5b4a38]/70 bg-[#d8ccb2]" />
        ))}
      </div>

      <div className="flex items-start justify-between gap-2 pt-5 pr-3 pl-14">
        <div className="min-w-0">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-[var(--paper-soft)]">
            {book ? "This book" : "Reading together"}
          </p>
          <h2 className="font-display text-2xl leading-tight tracking-tight">
            {book ? book.title : "Sessions"}
          </h2>
          {book?.authorName ? <p className="text-sm text-[var(--paper-soft)]">{book.authorName}</p> : null}
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="rounded-[2px] p-1.5 text-[var(--paper-soft)] hover:bg-[rgba(43,31,20,0.08)]"
          aria-label="Close the notebook"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-4 pb-4 pl-14">
        {book ? (
          <>
            <div className="mt-4 flex flex-wrap gap-2">
              <PaperButton primary onClick={() => onStartSession(book)}>
                <Users className="size-4" aria-hidden="true" />
                Start a session
              </PaperButton>
              {canRead ? (
                <PaperButton onClick={() => onReadAlone(book)}>
                  <BookOpen className="size-4" aria-hidden="true" />
                  Read by myself
                </PaperButton>
              ) : (
                <PaperButton onClick={() => fileInput.current?.click()}>
                  <FileUp className="size-4" aria-hidden="true" />
                  Add its file
                </PaperButton>
              )}
              <input
                ref={fileInput}
                type="file"
                accept=".epub,.pdf,application/epub+zip,application/pdf"
                className="sr-only"
                tabIndex={-1}
                onChange={(event) => {
                  const picked = event.target.files?.[0];
                  event.target.value = "";
                  if (picked) onAddFile(book, picked);
                }}
              />
            </div>
            {!canRead ? (
              <p className="mt-2 text-xs text-[var(--paper-soft)]">
                Its file isn&apos;t on this device. Add your EPUB or PDF once to read it here; it is never uploaded.
              </p>
            ) : null}

            <Heading>Live with this book</Heading>
            {bookLive.length ? (
              <ul>
                {bookLive.map((session) => (
                  <SessionRow key={session.id} session={session} showBook={false} onEnter={onEnter} onInvite={onInvite} />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--paper-soft)] italic">Nobody is reading it together right now.</p>
            )}

            {bookPast.length ? (
              <>
                <Heading>Earlier sessions</Heading>
                <ul>
                  {bookPast.map((session) => (
                    <SessionRow key={session.id} session={session} showBook={false} onEnter={onEnter} onInvite={onInvite} />
                  ))}
                </ul>
              </>
            ) : null}

            {otherLive.length ? (
              <>
                <Heading>Other live sessions</Heading>
                <ul>
                  {otherLive.slice(0, 6).map((session) => (
                    <SessionRow key={session.id} session={session} showBook onEnter={onEnter} onInvite={onInvite} />
                  ))}
                </ul>
              </>
            ) : null}

            <div className="mt-6 border-t border-[rgba(43,31,20,0.15)] pt-4">
              {deleteAsked ? (
                <div role="alertdialog" aria-label={`Delete ${book.title}`} className="flex flex-col gap-2">
                  <p className="text-sm">
                    Delete <span className="font-semibold">{book.title}</span> from My Books?
                  </p>
                  <p className="text-xs text-[var(--paper-soft)]">
                    {book.file || canRead
                      ? "Its file on this device is deleted too. Sessions you had with it stay."
                      : "Sessions you had with it stay."}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <PaperButton primary danger autoFocus onClick={() => onDelete(book)}>
                      <Trash2 className="size-4" aria-hidden="true" />
                      Delete the book
                    </PaperButton>
                    <PaperButton onClick={onCancelDelete}>Keep it</PaperButton>
                  </div>
                </div>
              ) : editAsked ? (
                <EditBookForm
                  key={book.key}
                  book={book}
                  hasFile={canRead}
                  onPickFile={() => fileInput.current?.click()}
                  onCancel={onCancelEdit}
                  onSave={(details) => onSaveEdit(book, details)}
                />
              ) : (
                <div className="flex flex-wrap gap-2">
                  <PaperButton onClick={() => onAskEdit(book)}>
                    <Pencil className="size-4" aria-hidden="true" />
                    Edit this book
                  </PaperButton>
                  <PaperButton danger onClick={() => onAskDelete(book)}>
                    <Trash2 className="size-4" aria-hidden="true" />
                    Delete this book
                  </PaperButton>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap gap-2">
              <PaperButton primary onClick={onAddBook}>
                <Plus className="size-4" aria-hidden="true" />
                Add a book
              </PaperButton>
              <PaperButton onClick={() => onStartSession(null)}>
                <Users className="size-4" aria-hidden="true" />
                Start a session
              </PaperButton>
            </div>
            <p className="mt-2 text-xs text-[var(--paper-soft)]">
              Take a book off the shelf to start a session with it or read it by yourself.
            </p>
            <Heading>Live now</Heading>
            {loading ? (
              <p className="text-sm text-[var(--paper-soft)] italic">Looking…</p>
            ) : liveSessions.length ? (
              <ul>
                {liveSessions.map((session) => (
                  <SessionRow key={session.id} session={session} showBook onEnter={onEnter} onInvite={onInvite} />
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-sm text-[var(--paper-soft)] italic">
                <DoorOpen className="size-4" aria-hidden="true" />
                No live sessions right now.
              </p>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
