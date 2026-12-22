"use client";

import { useMutation, useQuery } from "convex/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  BookMarked,
  Check,
  Copy,
  Download,
  LayoutGrid,
  LayoutList,
  Search,
  Trash2,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { copyText } from "@/lib/copyText";
import { userErrorMessage } from "@/lib/errorMessage";
import { formatTimeAgo, getInitials } from "@/lib/formatters";
import { useThemeGlow } from "@/hooks/useThemeGlow";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

type ViewMode = "list" | "grid";

type WordsListProps = {
  sessionId: Id<"sessions">;
  isParticipant: boolean;
  isSessionEnded: boolean;
  viewerUserId?: string;
  isHost: boolean;
  bookTitle?: string;
};

const LS_KEY = "words-view-mode";

function readStoredViewMode(): ViewMode {
  if (typeof window === "undefined") return "list";
  try {
    return localStorage.getItem(LS_KEY) === "grid" ? "grid" : "list";
  } catch {
    // Some browsers refuse storage; the tab then starts as a list.
    return "list";
  }
}

export function WordsList({
  sessionId,
  isParticipant,
  isSessionEnded,
  viewerUserId,
  isHost,
  bookTitle,
}: WordsListProps) {
  const { cardShadow } = useThemeGlow();
  const prefersReducedMotion = useReducedMotion();
  const words = useQuery(api.sessionWords.listWordsServer, { sessionId });
  const addWord = useMutation(api.sessionWords.addWordServer);
  const removeWord = useMutation(api.sessionWords.removeWordServer);

  const [wordInput, setWordInput] = useState("");
  const [contextInput, setContextInput] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [showContextInput, setShowContextInput] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredViewMode);
  const wordInputRef = useRef<HTMLInputElement>(null);
  const cardTransition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.34, ease: [0.22, 1, 0.36, 1] as const };

  function switchView(mode: ViewMode) {
    setViewMode(mode);
    try {
      localStorage.setItem(LS_KEY, mode);
    } catch {
      // Not remembered when storage is off.
    }
  }

  function handleCopy(id: string, word: string, context?: string) {
    const text = context ? `${word}\n"${context}"` : word;
    void copyText(text).then((copied) => {
      if (!copied) {
        toast.error("This browser blocks copying.");
        return;
      }
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    });
  }

  function handleDownload() {
    if (!words || words.length === 0) return;

    const dateStr = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "long",
      day: "numeric",
    }).format(new Date());

    const lines: string[] = [
      "BookJourney — Vocabulary List",
      bookTitle ? `Book: ${bookTitle}` : "",
      `Exported: ${dateStr}`,
      `Total: ${words.length} word${words.length !== 1 ? "s" : ""}`,
      "─".repeat(40),
      "",
    ].filter((l) => l !== "");

    words.forEach((entry, i) => {
      lines.push(`${i + 1}. ${entry.word}`);
      if (entry.context) lines.push(`   "${entry.context}"`);
      lines.push(
        `   — ${entry.userName} · ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(entry.createdAt))}`,
      );
      lines.push("");
    });

    const blob = new Blob([lines.join("\n")], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (bookTitle ?? "session")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 40);
    a.href = url;
    a.download = `bookjourney-vocab-${slug}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleRemove(wordId: Id<"sessionWords">) {
    removeWord({ wordId }).catch((error: unknown) => {
      toast.error(userErrorMessage(error, "The word couldn't be removed. Try again."));
    });
  }

  const canAdd = isParticipant && !isSessionEnded;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = wordInput.trim();
    if (!trimmed) return;
    setIsAdding(true);
    try {
      await addWord({
        sessionId,
        word: trimmed,
        context: contextInput.trim() || undefined,
      });
      setWordInput("");
      setContextInput("");
      setShowContextInput(false);
    } catch (error) {
      toast.error(userErrorMessage(error, "The word couldn't be saved. Try again."));
    } finally {
      setIsAdding(false);
      setTimeout(() => wordInputRef.current?.focus(), 0);
    }
  }

  const cardClass =
    "border-border bg-card";

  if (words === undefined) {
    return (
      <motion.div
        initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
        animate={prefersReducedMotion ? {} : { opacity: 1, y: 0 }}
        transition={cardTransition}
      >
        <Card className={cardClass} style={{ boxShadow: cardShadow }}>
          <CardHeader className="pb-3">
            <CardTitle className="inline-flex items-center gap-2 text-base">
              <BookMarked className="size-4 text-indigo-500" />
              Words
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <Skeleton className="h-10 rounded-md" />
            <Skeleton className="h-10 rounded-md" />
            <Skeleton className="h-10 rounded-md" />
          </CardContent>
        </Card>
      </motion.div>
    );
  }

  const filtered = search.trim()
    ? words.filter(
        (w) =>
          w.word.toLowerCase().includes(search.toLowerCase()) ||
          w.context?.toLowerCase().includes(search.toLowerCase()),
      )
    : words;

  return (
    <motion.div
      initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
      animate={prefersReducedMotion ? {} : { opacity: 1, y: 0 }}
      transition={cardTransition}
    >
      <Card className={cardClass} style={{ boxShadow: cardShadow }}>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="inline-flex items-center gap-2 text-base">
              <BookMarked className="size-4 text-indigo-500" />
              Words
              {words.length > 0 && (
                <span className="text-sm font-normal text-muted-foreground">
                  ({words.length})
                </span>
              )}
            </CardTitle>
            <div className="flex items-center gap-1">
              {words.length > 0 && (
                <>
                  {/* View toggle */}
                  <button
                    type="button"
                    onClick={() => switchView("list")}
                    title="List view"
                    className={`rounded-sm p-1.5 transition-colors ${viewMode === "list" ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                  >
                    <LayoutList className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => switchView("grid")}
                    title="Flashcard view"
                    className={`rounded-sm p-1.5 transition-colors ${viewMode === "grid" ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
                  >
                    <LayoutGrid className="size-3.5" />
                  </button>
                  <div className="mx-1 h-3.5 w-px bg-border" />
                  <button
                    type="button"
                    onClick={handleDownload}
                    title="Download vocabulary list"
                    className="rounded-sm p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Download className="size-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Save words or phrases from the reading.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {words.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No words saved yet. Add the first one below.
            </p>
          ) : (
            <div className="space-y-2">
              <AnimatePresence initial={false}>
                {words.length > 3 ? (
                  <motion.div
                    key="words-search"
                    className="relative"
                    initial={
                      prefersReducedMotion
                        ? false
                        : { opacity: 0, height: 0, y: -8 }
                    }
                    animate={
                      prefersReducedMotion
                        ? {}
                        : { opacity: 1, height: "auto", y: 0 }
                    }
                    exit={
                      prefersReducedMotion
                        ? {}
                        : { opacity: 0, height: 0, y: -8 }
                    }
                    transition={cardTransition}
                  >
                    <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search words..."
                      className="h-8 pl-7 text-xs"
                    />
                  </motion.div>
                ) : null}
              </AnimatePresence>

              <div className="max-h-72 overflow-y-auto pr-0.5">
                {filtered.length === 0 && search ? (
                  <p className="py-2 text-xs text-muted-foreground">
                    No words match &ldquo;{search}&rdquo;
                  </p>
                ) : viewMode === "list" ? (
                  <div className="space-y-2">
                    {filtered.map((entry) => {
                      const canDelete = isHost || entry.userId === viewerUserId;
                      return (
                        <div
                          key={entry._id}
                          className="flex items-start gap-2.5 rounded-md border border-border bg-card px-3 py-2.5"
                        >
                          <Avatar
                            size="sm"
                            className="mt-0.5 shrink-0 ring-1 ring-card"
                          >
                            <AvatarImage
                              src={entry.userImage ?? undefined}
                              alt={entry.userName}
                            />
                            <AvatarFallback>
                              {getInitials(entry.userName)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-foreground">
                              {entry.word}
                            </p>
                            {entry.context ? (
                              <p className="mt-0.5 line-clamp-2 text-xs italic text-muted-foreground">
                                &ldquo;{entry.context}&rdquo;
                              </p>
                            ) : null}
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {entry.userName} ·{" "}
                              {formatTimeAgo(entry.createdAt)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(entry._id, entry.word, entry.context)
                            }
                            className="mt-0.5 shrink-0 rounded-sm p-1 text-muted-foreground/40 transition-colors hover:bg-muted hover:text-foreground"
                          >
                            {copiedId === entry._id ? (
                              <Check className="size-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="size-3.5" />
                            )}
                          </button>
                          {canDelete ? (
                            <button
                              type="button"
                              onClick={() => {
                                handleRemove(entry._id);
                              }}
                              className="mt-0.5 shrink-0 rounded-sm p-1 text-muted-foreground/40 transition-colors hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-500/10"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  /* Grid / flashcard view */
                  <div className="grid grid-cols-3 gap-2">
                    {filtered.map((entry) => {
                      const canDelete = isHost || entry.userId === viewerUserId;
                      return (
                        <div
                          key={entry._id}
                          className="group relative flex min-h-20 flex-col justify-between rounded-md border border-border bg-card p-3"
                        >
                          <p className="line-clamp-2 break-all text-sm font-semibold leading-snug text-foreground">
                            {entry.word}
                          </p>
                          {entry.context ? (
                            <p className="mt-1 line-clamp-2 text-xs italic text-muted-foreground">
                              &ldquo;{entry.context}&rdquo;
                            </p>
                          ) : null}
                          <div className="mt-2 flex items-center justify-between gap-1">
                            <p className="truncate text-xs text-muted-foreground">
                              {entry.userName}
                            </p>
                            <div className="flex shrink-0 items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopy(
                                    entry._id,
                                    entry.word,
                                    entry.context,
                                  )
                                }
                                className="rounded-sm p-1 text-muted-foreground/40 transition-colors hover:bg-muted hover:text-foreground"
                              >
                                {copiedId === entry._id ? (
                                  <Check className="size-3 text-emerald-500" />
                                ) : (
                                  <Copy className="size-3" />
                                )}
                              </button>
                              {canDelete ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleRemove(entry._id);
                                  }}
                                  className="rounded-sm p-1 text-muted-foreground/40 transition-colors hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-500/10"
                                >
                                  <Trash2 className="size-3" />
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {canAdd ? (
            <form
              onSubmit={handleAdd}
              className="space-y-2 border-t border-border pt-3"
            >
              <div className="flex gap-2">
                <Input
                  ref={wordInputRef}
                  value={wordInput}
                  onChange={(e) => setWordInput(e.target.value)}
                  placeholder="Add a word or phrase..."
                  className="h-9 text-sm"
                  disabled={isAdding}
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={isAdding || !wordInput.trim()}
                  className="shrink-0"
                >
                  {isAdding ? "..." : "Add"}
                </Button>
              </div>
              {showContextInput ? (
                <Input
                  value={contextInput}
                  onChange={(e) => setContextInput(e.target.value)}
                  placeholder="Optional context (sentence where it appeared)"
                  className="h-9 text-xs"
                  disabled={isAdding}
                />
              ) : (
                <button
                  type="button"
                  className="text-xs text-muted-foreground underline-offset-2 hover:text-muted-foreground hover:underline"
                  onClick={() => setShowContextInput(true)}
                >
                  + Add context
                </button>
              )}
            </form>
          ) : null}

          {!canAdd && !isSessionEnded ? (
            <p className="border-t border-border pt-3 text-xs text-muted-foreground">
              Join the session to add words.
            </p>
          ) : null}
        </CardContent>
      </Card>
    </motion.div>
  );
}
