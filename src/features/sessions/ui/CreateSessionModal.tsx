"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { Check, Copy, DoorOpen, Loader2, Plus, Radio, Shuffle } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import { cn } from "@/lib/utils";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const NOISE_SVG = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='300' height='300' filter='url(%23n)'/%3E%3C/svg%3E")`;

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

export function CreateSessionModal() {
  const router = useRouter();
  const createSession = useMutation(api.sessions.createSessionServer);
  const importBook = useAction(api.bookImport.importBookFromUrl);
  const createRoom = useMutation(api.rooms.createRoomServer);

  const [open, setOpen] = useState(false);
  const rooms = useQuery(api.rooms.listMyRoomsServer, open ? {} : "skip");
  const [roomChoice, setRoomChoice] = useState<Id<"rooms"> | "new" | null>(null);
  const [newRoomName, setNewRoomName] = useState("");
  const [bookTitle, setBookTitle] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [title, setTitle] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [sessionAccessType, setSessionAccessType] =
    useState<SessionAccessType>("passcode");
  const [sessionPasscode, setSessionPasscode] = useState(() =>
    buildRandomPasscode(),
  );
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
  const passcodeAnimationTimerRef = useRef<number | null>(null);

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
        if (result.author) setAuthorName(result.author);
        if (result.coverUrl) setImportedCoverUrl(result.coverUrl);
        if (result.synopsis) setSynopsis(result.synopsis);
        setImportUrl("");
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
        sessionPasscode:
          sessionAccessType === "passcode"
            ? normalizeOptional(sessionPasscode)
            : undefined,
      });

      setOpen(false);
      setBookTitle("");
      setAuthorName("");
      setTitle("");
      setSynopsis("");
      setSessionAccessType("passcode");
      setSessionPasscode(buildRandomPasscode());
      setPasscodeCopyState("idle");
      setImportUrl("");
      setImportError(null);
      setImportSuccess(null);
      setImportedCoverUrl(undefined);
      setRoomChoice(null);
      setNewRoomName("");
      router.push(buildSessionPathFromSessionId(createdSessionId as string));
    } catch (error) {
      const raw = error instanceof Error ? error.message : "";
      const match = raw.match(/Uncaught Error: (.+?)(?:\n|$)/);
      setErrorMessage(match?.[1] ?? (raw || "Failed to create session."));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          className="w-full sm:w-auto transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_28px_-16px_rgba(79,70,229,0.75)]"
        >
          Create session
        </Button>
      </DialogTrigger>

      <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-[60rem] w-full max-w-6xl flex-col gap-0 overflow-hidden border-white/30 bg-white/90 p-0 shadow-2xl backdrop-blur-2xl sm:max-w-6xl dark:border-white/12 dark:bg-[#0d1222]/92">
        {/* Glass noise texture — clipped to dialog bounds */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
          <div
            aria-hidden="true"
            className="absolute"
            style={{
              inset: "-150%",
              width: "400%",
              height: "400%",
              opacity: 0.05,
              backgroundImage: NOISE_SVG,
              backgroundRepeat: "repeat",
              backgroundSize: "200px 200px",
            }}
          />
        </div>

        {/* Top accent line */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px rounded-t-[inherit] bg-linear-to-r from-white/60 via-white/30 to-transparent dark:from-white/20 dark:via-white/10 dark:to-transparent" />

        <DialogHeader className="relative border-b border-black/8 px-6 py-4 dark:border-white/10">
          <DialogTitle className="text-xl">Create session</DialogTitle>
          <DialogDescription>
            Pick the book and the reading room, then start a live session for your group.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="relative flex min-h-0 flex-1 flex-col">
          <div className="grid min-h-0 flex-1 gap-6 overflow-y-auto px-6 py-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {/* Book */}
          <section aria-labelledby="create-session-book" className="flex flex-col gap-3">
            <h3 id="create-session-book" className="text-sm font-semibold uppercase tracking-widest text-slate-600 dark:text-white/70">
              The book
            </h3>
            {/* Quick import */}
            <div className="space-y-2 rounded-xl border border-black/8 bg-black/3 p-3 dark:border-white/10 dark:bg-white/4">
              <p className="text-xs font-semibold uppercase tracking-widest text-slate-600 dark:text-white/70">
                Import from link
              </p>
              <div className="flex gap-2">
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
                  placeholder="goodreads.com/book/... · openlibrary.org/works/..."
                  className="flex-1 text-xs"
                  disabled={isImporting}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!importUrl.trim() || isImporting}
                  onClick={() => void handleImport()}
                  className="shrink-0"
                >
                  {isImporting ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    "Import"
                  )}
                </Button>
              </div>
              {importError && (
                <p className="text-xs text-red-500">{importError}</p>
              )}
              {importSuccess && (
                <p className="text-xs text-emerald-600 dark:text-emerald-400">
                  {importSuccess}
                </p>
              )}
            </div>

            {/* Divider */}
            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-black/8 dark:border-white/8" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-white/95 px-2.5 text-xs uppercase tracking-widest text-slate-600 dark:bg-[#0d1222] dark:text-white/70">
                  or enter manually
                </span>
              </div>
            </div>

            <div className="flex gap-4">
              {importedCoverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={importedCoverUrl}
                  referrerPolicy="no-referrer"
                  alt=""
                  className="h-36 w-24 shrink-0 rounded-md object-cover shadow-md"
                />
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col gap-3">
            <Input
              value={bookTitle}
              onChange={(event) => setBookTitle(event.target.value)}
              placeholder="Book title"
              aria-label="Book title"
              required
            />
            <Input
              value={authorName}
              onChange={(event) => setAuthorName(event.target.value)}
              placeholder="Author name (optional)"
            />
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Session title (optional)"
            />
              </div>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">Synopsis (optional)</p>
              <Textarea
                value={synopsis}
                onChange={(event) => setSynopsis(event.target.value)}
                placeholder="Add a short synopsis..."
                rows={6}
              />
            </div>
          </section>

          {/* Room and access */}
          <div className="flex flex-col gap-5">
            <section aria-labelledby="create-session-room" className="flex flex-col gap-2.5">
              <h3 id="create-session-room" className="text-sm font-semibold uppercase tracking-widest text-slate-600 dark:text-white/70">
                Reading room
              </h3>
              <p className="text-xs text-muted-foreground">
                A room can hold one live session at a time. Pick a free one or make a new one.
              </p>
              <div role="radiogroup" aria-label="Reading room" className="flex flex-col gap-1.5">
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
                        "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                        selected
                          ? "border-primary bg-primary/10"
                          : "border-black/10 hover:bg-black/4 dark:border-white/10 dark:hover:bg-white/5",
                        busyRoom && "cursor-not-allowed opacity-60",
                      )}
                    >
                      {busyRoom ? (
                        <Radio className="size-4 shrink-0 text-emerald-500" aria-hidden="true" />
                      ) : (
                        <DoorOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{room.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {busyRoom ? `Live now: ${room.liveSessionTitle ?? "a session"}` : "Free"}
                        </span>
                      </span>
                      {selected ? <Check className="size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
                    </button>
                  );
                })}
                <div
                  className={cn(
                    "rounded-xl border px-3 py-2.5",
                    roomChoice === "new"
                      ? "border-primary bg-primary/10"
                      : "border-dashed border-black/15 dark:border-white/15",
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

            <section aria-labelledby="create-session-access" className="flex flex-col gap-2.5">
            <h3 id="create-session-access" className="text-sm font-semibold uppercase tracking-widest text-slate-600 dark:text-white/70">
              Who can join
            </h3>
            <div className="space-y-1.5">
              <Select
                value={sessionAccessType}
                onValueChange={(value) =>
                  setSessionAccessType(value as SessionAccessType)
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="passcode">Passcode (default)</SelectItem>
                  <SelectItem value="public">Public</SelectItem>
                  <SelectItem value="private">Private (host approval)</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {sessionAccessType === "public"
                  ? "Anyone with the link can enter and preview."
                  : sessionAccessType === "passcode"
                    ? "A random passcode protects the session by default."
                    : "Members send a request. Host approval is required before join."}
              </p>
            </div>

            {sessionAccessType === "passcode" ? (
              <div className="space-y-2 rounded-xl border border-black/8 bg-black/3 p-3 dark:border-white/10 dark:bg-white/5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-foreground">
                    Session passcode
                  </p>
                </div>
                <Input value={sessionPasscode} readOnly className="font-mono tracking-[0.28em]" />
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleGeneratePasscode}
                    disabled={isGeneratingPasscode || isSubmitting}
                    className="gap-1.5"
                  >
                    <Shuffle
                      className={`size-3.5 ${isGeneratingPasscode ? "animate-spin" : ""}`}
                    />
                    {isGeneratingPasscode ? "Generating..." : "Regenerate"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void handleCopyPasscode();
                    }}
                    disabled={isSubmitting}
                    className="gap-1.5"
                  >
                    <Copy className="size-3.5" />
                    Copy passcode
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  This code is generated automatically and required before joining the session.
                  {passcodeCopyState === "copied" ? " Copied." : ""}
                  {passcodeCopyState === "error" ? " Copy failed." : ""}
                </p>
              </div>
            ) : null}
            </section>
          </div>
          </div>

          {/* Error + footer always visible */}
          <DialogFooter className="items-center gap-2 border-t border-black/8 bg-white/60 px-6 py-3 dark:border-white/10 dark:bg-white/3">
            {errorMessage ? (
              <p role="alert" className="mr-auto text-sm text-red-500">
                {errorMessage}
              </p>
            ) : null}
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={isSubmitting}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={isDisabled}>
              {isSubmitting ? "Creating..." : "Create session"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
