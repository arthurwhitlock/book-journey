"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Check, Copy, DoorOpen, Globe, KeyRound, Link2, Loader2, Plus, Radio, ShieldCheck, Shuffle } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import {
  bookSeedKey,
  collectPastBooks,
  collectPickableBooks,
  type BookSeed,
} from "@/features/sessions/lib/bookSeed";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { SESSION_IDLE_TEXT } from "../../../../convex/lib/idleTime";
import { userErrorMessage } from "@/lib/errorMessage";

const CLOTH_COLORS = ["#6b2d26", "#2f4a3a", "#28374f", "#7a5a2a", "#4f2f45", "#3d3a33"];

/** A cloth-bound cover for books without a picture: the title, the author and two gold rules. */
function ClothCover({ title, author }: { title: string; author: string }) {
  const color = useMemo(() => {
    let hash = 0;
    for (const char of title) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return CLOTH_COLORS[hash % CLOTH_COLORS.length]!;
  }, [title]);
  return (
    <div
      className="flex size-full flex-col items-center justify-between rounded-[3px] px-4 py-6 text-center"
      style={{
        background: `linear-gradient(90deg, rgba(0,0,0,0.28) 0, rgba(255,255,255,0.06) 6%, rgba(0,0,0,0) 12%), ${color}`,
        color: "#f1e3c4",
      }}
    >
      <span className="h-px w-2/3 bg-[#d8b56a]/70" />
      <span className="space-y-2">
        <span className="line-clamp-4 block font-display text-xl leading-tight">
          {title || "Your book"}
        </span>
        {author ? (
          <span className="block text-xs uppercase tracking-[0.18em] opacity-80">{author}</span>
        ) : null}
      </span>
      <span className="h-px w-2/3 bg-[#d8b56a]/70" />
    </div>
  );
}

// Public comes first and is the default: a session listed under Live now should
// let people in. A passcode is a choice the host makes, not a surprise for readers.
const ACCESS_CHOICES = [
  { value: "public", label: "Public", hint: "Anyone can join, no code needed.", icon: Globe },
  { value: "passcode", label: "Passcode", hint: "Readers enter a code you share.", icon: KeyRound },
  { value: "private", label: "Approval", hint: "You let each reader in.", icon: ShieldCheck },
] as const;

function StepTitle({ id, step, children }: { id: string; step: number; children: ReactNode }) {
  return (
    <h3 id={id} className="flex items-baseline gap-2.5 font-display text-lg font-medium text-foreground">
      <span className="text-sm tabular-nums text-muted-foreground">{step}.</span>
      {children}
    </h3>
  );
}

function normalizeOptional(value: string) {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

type SessionAccessType = "public" | "passcode" | "private";
const PASSCODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function buildRandomPasscode(length = 6) {
  let result = "";
  for (let index = 0; index < length; index += 1) {
    const randomIndex = Math.floor(Math.random() * PASSCODE_CHARS.length);
    result += PASSCODE_CHARS[randomIndex];
  }
  return result;
}

export function CreateSessionModal({
  open: openProp,
  onOpenChange,
  hideTrigger = false,
  initialBook,
  fromEvent = null,
}: {
  /** Control the dialog from outside (the 3D shelf's blank notebook opens it). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
  /** Book details to fill in when the dialog opens, such as from a past book cover. */
  initialBook?: BookSeed | null;
  /** The viewer's Discord event this session is for: its name and description fill the session's. */
  fromEvent?: { id: Id<"discordEvents">; name: string; description: string | null } | null;
} = {}) {
  const router = useRouter();
  const createSession = useMutation(api.sessions.createSessionServer);
  const importBook = useAction(api.bookImport.importBookFromUrl);
  const createRoom = useMutation(api.rooms.createRoomServer);
  const pastBookSelectId = useId();

  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setOwnOpen(next);
    onOpenChange?.(next);
  };
  const rooms = useQuery(api.rooms.listMyRoomsServer, open ? {} : "skip");
  const hostedSessions = useQuery(api.sessions.listMySessionsServer, open ? {} : "skip");
  const joinedSessions = useQuery(api.sessions.listJoinedSessionsServer, open ? {} : "skip");
  const shelfBooks = useQuery(api.books.listMyBooksServer, open ? {} : "skip");
  // Books added to My Books come first, then the books of past sessions not on the shelf.
  const pastBooks = useMemo(
    () => collectPickableBooks(shelfBooks, collectPastBooks(hostedSessions, joinedSessions)),
    [hostedSessions, joinedSessions, shelfBooks],
  );
  const [roomChoice, setRoomChoice] = useState<Id<"rooms"> | "new" | null>(null);
  const [newRoomName, setNewRoomName] = useState("");
  const [bookTitle, setBookTitle] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [title, setTitle] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [sessionAccessType, setSessionAccessType] =
    useState<SessionAccessType>("public");
  const [sessionPasscode, setSessionPasscode] = useState("");
  const [isGeneratingPasscode, setIsGeneratingPasscode] = useState(false);
  const [passcodeCopyState, setPasscodeCopyState] = useState<
    "idle" | "copied" | "error"
  >("idle");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [importUrl, setImportUrl] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [importedCoverUrl, setImportedCoverUrl] = useState<string | undefined>(undefined);
  const [pastBookChoice, setPastBookChoice] = useState("");
  const appliedSeedRef = useRef<string | null>(null);
  // True while the form holds another book's details rather than typed ones.
  const hasImportedBookRef = useRef(false);
  const passcodeAnimationTimerRef = useRef<number | null>(null);

  function fillBook(book: BookSeed) {
    hasImportedBookRef.current = true;
    setBookTitle(book.bookTitle);
    setAuthorName(book.authorName ?? "");
    setSynopsis(book.synopsis ?? "");
    setImportedCoverUrl(book.bookCoverUrl);
    setImportUrl("");
    setImportError(null);
    setImportSuccess(`Details filled in from “${book.bookTitle}”.`);
  }

  function clearBook() {
    hasImportedBookRef.current = false;
    setBookTitle("");
    setAuthorName("");
    setSynopsis("");
    setImportedCoverUrl(undefined);
    setImportUrl("");
    setImportError(null);
    setImportSuccess(null);
    setPastBookChoice("");
  }

  // A book cover on the shelf can open this dialog with its book already filled in.
  useEffect(() => {
    if (!open) {
      // The blank notebook starts blank again after a book's cover filled the form.
      if (appliedSeedRef.current) clearBook();
      appliedSeedRef.current = null;
      return;
    }
    if (!initialBook) return;
    const seedKey = bookSeedKey(initialBook);
    if (!seedKey || appliedSeedRef.current === seedKey) return;
    appliedSeedRef.current = seedKey;
    setPastBookChoice("");
    fillBook(initialBook);
  }, [open, initialBook]);

  // Opened for a Discord event: the session takes the event's name and description.
  const appliedEventRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      appliedEventRef.current = null;
      return;
    }
    if (!fromEvent || appliedEventRef.current === fromEvent.id) return;
    appliedEventRef.current = fromEvent.id;
    setTitle(fromEvent.name);
    if (fromEvent.description) setSynopsis(fromEvent.description);
  }, [open, fromEvent]);

  const freeRooms = useMemo(() => (rooms ?? []).filter((room) => !room.liveSessionId), [rooms]);

  // Pick a free room by default; with none, offer a new one.
  useEffect(() => {
    if (!open || rooms === undefined || roomChoice !== null) return;
    if (freeRooms[0]) {
      setRoomChoice(freeRooms[0]._id);
    } else {
      setRoomChoice("new");
      setNewRoomName(rooms.length === 0 ? "Reading room" : `Reading room ${rooms.length + 1}`);
    }
  }, [open, rooms, freeRooms, roomChoice]);

  const isDisabled = useMemo(
    () =>
      isSubmitting ||
      bookTitle.trim().length === 0 ||
      roomChoice === null ||
      (roomChoice === "new" && newRoomName.trim().length === 0) ||
      (sessionAccessType === "passcode" && sessionPasscode.trim().length === 0),
    [bookTitle, isSubmitting, newRoomName, roomChoice, sessionAccessType, sessionPasscode],
  );

  useEffect(() => {
    if (sessionAccessType !== "passcode") {
      setSessionPasscode("");
      setPasscodeCopyState("idle");
      return;
    }

    if (!sessionPasscode) {
      setSessionPasscode(buildRandomPasscode());
    }
  }, [sessionAccessType, sessionPasscode]);

  useEffect(() => {
    return () => {
      if (passcodeAnimationTimerRef.current !== null) {
        window.clearInterval(passcodeAnimationTimerRef.current);
      }
    };
  }, []);

  function handleGeneratePasscode() {
    if (isGeneratingPasscode) {
      return;
    }

    setIsGeneratingPasscode(true);
    let ticks = 0;

    if (passcodeAnimationTimerRef.current !== null) {
      window.clearInterval(passcodeAnimationTimerRef.current);
    }

    passcodeAnimationTimerRef.current = window.setInterval(() => {
      ticks += 1;
      setSessionPasscode(buildRandomPasscode());

      if (ticks >= 12) {
        if (passcodeAnimationTimerRef.current !== null) {
          window.clearInterval(passcodeAnimationTimerRef.current);
          passcodeAnimationTimerRef.current = null;
        }
        setSessionPasscode(buildRandomPasscode());
        setIsGeneratingPasscode(false);
      }
    }, 45);
  }

  async function handleCopyPasscode() {
    if (!sessionPasscode) {
      return;
    }

    try {
      await navigator.clipboard.writeText(sessionPasscode);
      setPasscodeCopyState("copied");
    } catch {
      setPasscodeCopyState("error");
    } finally {
      window.setTimeout(() => setPasscodeCopyState("idle"), 2_000);
    }
  }

  async function handleImport() {
    const url = importUrl.trim();
    if (!url) return;
    setIsImporting(true);
    setImportError(null);
    setImportSuccess(null);
    try {
      const result = await importBook({ url });
      if (result) {
        setBookTitle(result.title);
        // Details typed by hand stay when the link has none; another book's details don't.
        const hadImportedBook = hasImportedBookRef.current;
        hasImportedBookRef.current = true;
        if (result.author || hadImportedBook) setAuthorName(result.author ?? "");
        if (result.coverUrl || hadImportedBook) setImportedCoverUrl(result.coverUrl);
        if (result.synopsis || hadImportedBook) setSynopsis(result.synopsis ?? "");
        setImportUrl("");
        setPastBookChoice("");
        setImportSuccess(
          result.synopsis ? "Book info and synopsis imported!" : "Book info imported!",
        );
      } else {
        setImportError(
          "Couldn't find book info from this link. Try a Goodreads, OpenLibrary, or Google Books URL.",
        );
      }
    } catch {
      setImportError("Import failed. Fill in the details manually.");
    } finally {
      setIsImporting(false);
    }
  }

  function handlePastBookSelect(key: string) {
    setPastBookChoice(key);
    const book = pastBooks.find((item) => item.key === key);
    if (book) fillBook(book);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const normalizedBookTitle = bookTitle.trim();

    if (!normalizedBookTitle) {
      setErrorMessage("Book title is required.");
      return;
    }

    try {
      setIsSubmitting(true);

      let roomId: Id<"rooms"> | undefined;
      if (roomChoice === "new") {
        roomId = await createRoom({ name: newRoomName.trim() });
        // If the session fails below, keep using this room instead of making another.
        setRoomChoice(roomId);
      } else if (roomChoice) {
        roomId = roomChoice;
      }

      const createdSessionId = await createSession({
        roomId,
        bookTitle: normalizedBookTitle,
        authorName: normalizeOptional(authorName),
        bookCoverUrl: importedCoverUrl,
        title: normalizeOptional(title),
        synopsis: normalizeOptional(synopsis),
        accessType: sessionAccessType,
        discordEventId: fromEvent?.id,
        sessionPasscode:
          sessionAccessType === "passcode"
            ? normalizeOptional(sessionPasscode)
            : undefined,
      });

      setOpen(false);
      clearBook();
      setTitle("");
      setSessionAccessType("public");
      setSessionPasscode("");
      setPasscodeCopyState("idle");
      setRoomChoice(null);
      setNewRoomName("");
      router.push(buildSessionPathFromSessionId(createdSessionId as string));
    } catch (error) {
      const raw = userErrorMessage(error, "");
      const match = raw.match(/Uncaught Error: (.+?)(?:\n|$)/);
      setErrorMessage(match?.[1] ?? (raw || "Failed to create session."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {hideTrigger ? null : (
        <DialogTrigger asChild>
          <Button
            type="button"
            className="w-full sm:w-auto"
          >
            <Plus className="size-4" aria-hidden="true" />
            New session
          </Button>
        </DialogTrigger>
      )}

      <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-[56rem] w-full max-w-5xl flex-col gap-0 overflow-hidden border-border bg-background p-0 shadow-2xl sm:max-w-5xl">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 md:grid-cols-[17rem_minmax(0,1fr)]">
            {/* The book as it will look in the room */}
            <aside className="hidden flex-col gap-5 border-r border-border bg-muted/60 p-6 md:flex">
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">New session</p>
                <p aria-hidden="true" className="mt-2 font-display text-2xl font-medium leading-tight">
                  {title.trim() || bookTitle.trim() || "Start a reading"}
                </p>
              </div>
              <div className="mx-auto aspect-[2/3] w-44 shrink-0 shadow-[0_18px_30px_-16px_rgba(40,25,10,0.6)]">
                {importedCoverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={importedCoverUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="size-full rounded-[3px] object-cover"
                  />
                ) : (
                  <ClothCover title={bookTitle.trim()} author={authorName.trim()} />
                )}
              </div>
              {synopsis.trim() ? (
                <p className="line-clamp-6 text-sm leading-6 text-muted-foreground">{synopsis.trim()}</p>
              ) : (
                <p className="text-sm leading-6 text-muted-foreground">
                  Paste a book link to fill in the title, author and cover, or type them yourself.
                </p>
              )}
            </aside>

            <div className="flex min-h-0 flex-col">
              <DialogHeader className="border-b border-border px-6 py-4 md:sr-only">
                <DialogTitle className="font-display text-xl font-medium">Create session</DialogTitle>
              </DialogHeader>
              <DialogDescription className="sr-only">
                Pick the book and the reading room, then start a live session for your group.
              </DialogDescription>

              <div className="min-h-0 flex-1 space-y-8 overflow-y-auto px-6 py-6">
                {fromEvent ? (
                  <p className="rounded-lg border border-border bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
                    For your Discord event <span className="font-medium text-foreground">{fromEvent.name}</span>. Pick the
                    book, and when the session starts, everyone who marked the event Interested gets a mention.
                  </p>
                ) : null}
                {/* 1. The book */}
                <section aria-labelledby="create-session-book" className="space-y-3">
                  <StepTitle id="create-session-book" step={1}>The book</StepTitle>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Link2 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                      <Input
                        value={importUrl}
                        onChange={(e) => {
                          setImportUrl(e.target.value);
                          setImportError(null);
                          setImportSuccess(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleImport();
                          }
                        }}
                        placeholder="Paste a book link (Goodreads, Open Library, a store page)"
                        aria-label="Book link"
                        className="pl-9"
                        disabled={isImporting}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={!importUrl.trim() || isImporting}
                      onClick={() => void handleImport()}
                      className="shrink-0"
                    >
                      {isImporting ? <Loader2 className="size-4 animate-spin" /> : "Fill in"}
                    </Button>
                  </div>
                  {importError ? <p className="text-xs text-destructive">{importError}</p> : null}
                  {importSuccess ? (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">{importSuccess}</p>
                  ) : null}

                  {pastBooks.length > 0 ? (
                    <div className="space-y-1.5 [&_[data-slot=native-select-wrapper]]:w-full">
                      <label htmlFor={pastBookSelectId} className="block text-xs font-medium text-muted-foreground">
                        Or pick one of your books
                      </label>
                      <NativeSelect
                        id={pastBookSelectId}
                        value={pastBookChoice}
                        onChange={(event) => handlePastBookSelect(event.target.value)}
                        disabled={isImporting || isSubmitting}
                      >
                        <option value="">Choose a book…</option>
                        {pastBooks.some((book) => book.onShelf) ? (
                          <optgroup label="My Books">
                            {pastBooks
                              .filter((book) => book.onShelf)
                              .map((book) => (
                                <option key={book.key} value={book.key}>
                                  {book.bookTitle}
                                  {book.authorName ? ` by ${book.authorName}` : ""}
                                </option>
                              ))}
                          </optgroup>
                        ) : null}
                        {pastBooks.some((book) => !book.onShelf) ? (
                          <optgroup label="From past sessions">
                            {pastBooks
                              .filter((book) => !book.onShelf)
                              .map((book) => (
                                <option key={book.key} value={book.key}>
                                  {book.bookTitle}
                                  {book.authorName ? ` by ${book.authorName}` : ""}
                                </option>
                              ))}
                          </optgroup>
                        ) : null}
                      </NativeSelect>
                    </div>
                  ) : null}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1.5 sm:col-span-2">
                      <span className="text-xs font-medium text-muted-foreground">Book title</span>
                      <Input
                        value={bookTitle}
                        onChange={(event) => setBookTitle(event.target.value)}
                        placeholder="The title on the cover"
                        required
                      />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-xs font-medium text-muted-foreground">Author (optional)</span>
                      <Input value={authorName} onChange={(event) => setAuthorName(event.target.value)} />
                    </label>
                    <label className="space-y-1.5">
                      <span className="text-xs font-medium text-muted-foreground">Session name (optional)</span>
                      <Input
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        placeholder="Chapter 3 night"
                      />
                    </label>
                    <label className="space-y-1.5 sm:col-span-2">
                      <span className="text-xs font-medium text-muted-foreground">Synopsis (optional)</span>
                      <Textarea
                        value={synopsis}
                        onChange={(event) => setSynopsis(event.target.value)}
                        placeholder="A few lines about the book"
                        rows={4}
                      />
                    </label>
                  </div>
                </section>

                {/* 2. The room */}
                <section aria-labelledby="create-session-room" className="space-y-3">
                  <StepTitle id="create-session-room" step={2}>Reading room</StepTitle>
                  <p className="text-xs text-muted-foreground">
                    A room holds one live session at a time.
                  </p>
                  <div role="radiogroup" aria-labelledby="create-session-room" className="grid gap-2 sm:grid-cols-2">
                    {rooms === undefined ? (
                      <p className="text-xs text-muted-foreground">Loading your rooms…</p>
                    ) : null}
                    {(rooms ?? []).map((room) => {
                      const busyRoom = Boolean(room.liveSessionId);
                      const selected = roomChoice === room._id;
                      return (
                        <button
                          key={room._id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={busyRoom || isSubmitting}
                          onClick={() => setRoomChoice(room._id)}
                          className={cn(
                            "flex items-center gap-3 rounded-md border px-3 py-2.5 text-left transition-colors",
                            selected ? "border-primary bg-primary/8" : "border-border hover:bg-muted",
                            busyRoom && "cursor-not-allowed opacity-60",
                          )}
                        >
                          {busyRoom ? (
                            <Radio className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <DoorOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{room.name}</span>
                            <span className="mt-1 block truncate text-xs text-muted-foreground">
                              {busyRoom ? `Live now: ${room.liveSessionTitle ?? "a session"}` : "Free"}
                            </span>
                          </span>
                          {selected ? <Check className="size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
                        </button>
                      );
                    })}
                    <div
                      className={cn(
                        "rounded-md border px-3 py-2.5",
                        roomChoice === "new" ? "border-primary bg-primary/8" : "border-dashed border-border",
                      )}
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={roomChoice === "new"}
                        disabled={isSubmitting}
                        onClick={() => {
                          setRoomChoice("new");
                          if (!newRoomName) {
                            setNewRoomName(`Reading room ${(rooms?.length ?? 0) + 1}`);
                          }
                        }}
                        className="flex w-full items-center gap-3 text-left text-sm font-medium"
                      >
                        <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        New room
                      </button>
                      {roomChoice === "new" ? (
                        <Input
                          value={newRoomName}
                          onChange={(event) => setNewRoomName(event.target.value)}
                          placeholder="Room name"
                          aria-label="New room name"
                          maxLength={60}
                          className="mt-2"
                        />
                      ) : null}
                    </div>
                  </div>
                </section>

                {/* 3. Access */}
                <section aria-labelledby="create-session-access" className="space-y-3">
                  <StepTitle id="create-session-access" step={3}>Who can join</StepTitle>
                  <div role="radiogroup" aria-labelledby="create-session-access" className="grid gap-2 sm:grid-cols-3">
                    {ACCESS_CHOICES.map((choice) => {
                      const Icon = choice.icon;
                      const selected = sessionAccessType === choice.value;
                      return (
                        <button
                          key={choice.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          disabled={isSubmitting}
                          onClick={() => setSessionAccessType(choice.value)}
                          className={cn(
                            "flex flex-col items-start gap-1 rounded-md border px-3 py-2.5 text-left transition-colors",
                            selected ? "border-primary bg-primary/8" : "border-border hover:bg-muted",
                          )}
                        >
                          <span className="flex items-center gap-2 text-sm font-medium">
                            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                            {choice.label}
                          </span>
                          <span className="text-xs text-muted-foreground">{choice.hint}</span>
                        </button>
                      );
                    })}
                  </div>

                  {sessionAccessType === "passcode" ? (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <Input
                        value={sessionPasscode}
                        readOnly
                        aria-label="Session passcode"
                        className="font-mono tracking-[0.28em] sm:max-w-48"
                      />
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleGeneratePasscode}
                          disabled={isGeneratingPasscode || isSubmitting}
                        >
                          <Shuffle className={`size-3.5 ${isGeneratingPasscode ? "animate-spin" : ""}`} />
                          {isGeneratingPasscode ? "New code..." : "New code"}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            void handleCopyPasscode();
                          }}
                          disabled={isSubmitting}
                        >
                          <Copy className="size-3.5" />
                          {passcodeCopyState === "copied" ? "Copied" : "Copy"}
                        </Button>
                      </div>
                      {passcodeCopyState === "error" ? (
                        <p className="text-xs text-destructive">Copy failed.</p>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              </div>

              <DialogFooter className="items-center gap-2 border-t border-border bg-muted/40 px-6 py-3">
                {errorMessage ? (
                  <p role="alert" className="mr-auto text-sm text-destructive">
                    {errorMessage}
                  </p>
                ) : (
                  <p className="sm:mr-auto text-xs text-muted-foreground">
                    Ends by itself after {SESSION_IDLE_TEXT} with nobody in it.
                  </p>
                )}
                <DialogClose asChild>
                  <Button type="button" variant="ghost" disabled={isSubmitting}>
                    Cancel
                  </Button>
                </DialogClose>
                <Button type="submit" disabled={isDisabled}>
                  {isSubmitting ? "Starting..." : "Start session"}
                </Button>
              </DialogFooter>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
