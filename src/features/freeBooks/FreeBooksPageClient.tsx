"use client";

import { useAction, useConvexAuth, useQuery } from "convex/react";
import { BookOpen, BookPlus, Check, CircleAlert, Loader2, Search } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { LoginButton } from "@/features/auth/ui/LoginButton";
import { searchFromBrowser, type FreeBook, type FreeBookPage } from "@/features/freeBooks/gutendex";
import { shelfFinder } from "@/features/freeBooks/onShelf";
import { userErrorMessage } from "@/lib/errorMessage";
import { api } from "../../../convex/_generated/api";

const LANGUAGES: Array<[string, string]> = [
  ["", "Any language"],
  ["en", "English"],
  ["fr", "French"],
  ["de", "German"],
  ["es", "Spanish"],
  ["it", "Italian"],
  ["pt", "Portuguese"],
  ["nl", "Dutch"],
  ["fi", "Finnish"],
];

type Status = { kind: "idle" | "loading" } | { kind: "error"; message: string };

/** The Add to shelf window: the book stays "adding" until the server has stored its file. */
type Adding =
  | { kind: "adding"; book: FreeBook }
  | { kind: "added"; book: FreeBook; bookId: string }
  | { kind: "error"; book: FreeBook; message: string };

/** Free public-domain classics from Project Gutenberg, put on the shelf in one tap. */
export default function FreeBooksPageClient() {
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const addFreeBook = useAction(api.freeBooksAction.addFreeBookServer);
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [language, setLanguage] = useState("");
  const [books, setBooks] = useState<FreeBook[]>([]);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [adding, setAdding] = useState<Adding | null>(null);
  const shelf = useQuery(api.freeBookFiles.listShelfForFreeBooksServer, isAuthenticated ? {} : "skip");
  const onShelf = useMemo(() => shelfFinder(shelf ?? []), [shelf]);

  const load = useCallback(async (q: string, lang: string, page: number) => {
    setStatus({ kind: "loading" });
    try {
      const params = new URLSearchParams({ page: String(page) });
      if (q) params.set("q", q);
      if (lang) params.set("lang", lang);
      let body: FreeBookPage;
      try {
        const response = await fetch(`/api/free-books/search?${params}`);
        if (!response.ok) throw new Error(`search ${response.status}`);
        body = (await response.json()) as FreeBookPage;
      } catch {
        // The site couldn't reach the catalogs; ask them from the browser instead.
        body = await searchFromBrowser(q, lang, page);
      }
      setBooks((current) => (page === 1 ? body.books : [...current, ...body.books]));
      setNextPage(body.nextPage);
      setStatus({ kind: "idle" });
    } catch (error) {
      setStatus({ kind: "error", message: error instanceof Error ? error.message : "Something went wrong." });
    }
  }, []);

  useEffect(() => {
    void load(submitted, language, 1);
  }, [load, submitted, language]);

  function search(event: FormEvent) {
    event.preventDefault();
    setSubmitted(query.trim());
  }

  async function addToShelf(book: FreeBook) {
    setAdding({ kind: "adding", book });
    // Already on the shelf without a file: its own title, author and cover stay, and the file joins it.
    const mine = onShelf(book);
    try {
      // Resolves only once the book's file is stored on the server.
      const { bookId } = await addFreeBook({
        gutenbergId: book.id,
        title: mine?.title ?? book.title,
        authorName: mine ? mine.authorName : book.authors[0],
        coverUrl: mine?.coverUrl ?? book.coverUrl ?? undefined,
      });
      setAdding({ kind: "added", book, bookId });
    } catch (error) {
      setAdding({ kind: "error", book, message: userErrorMessage(error, "The book couldn't be added. Try again in a moment.") });
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden text-foreground">
      <main className="relative z-10 mx-auto w-full max-w-5xl space-y-6 px-4 py-10 sm:px-6 sm:py-14">
        <Link
          href="/dashboard"
          className="inline-flex text-sm text-slate-600 underline underline-offset-4 hover:text-slate-800 dark:text-white/70 dark:hover:text-white"
        >
          &larr; Back to my shelves
        </Link>

        <section className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
              Free books
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
              Classics that are free to read, from Project Gutenberg. Tap Add to shelf and the book goes on your
              shelves with its file, ready to read here or to start a session with. Nothing to download or upload.
            </p>
          </div>
          <form onSubmit={search} className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search by title or author"
                aria-label="Search free books"
                className="pl-9"
                maxLength={100}
              />
            </div>
            <select
              value={language}
              onChange={(event) => setLanguage(event.target.value)}
              aria-label="Language"
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            >
              {LANGUAGES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <Button type="submit">Search</Button>
          </form>
          {!authLoading && !isAuthenticated ? (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
              <span>Sign in to put books on your shelves.</span>
              <LoginButton />
            </div>
          ) : null}
        </section>

        <section aria-live="polite" className="space-y-4">
          {status.kind === "error" ? (
            <p className="rounded-lg border border-border bg-card p-4 text-sm text-red-700 dark:text-red-400">{status.message}</p>
          ) : null}
          {status.kind === "idle" && books.length === 0 ? (
            <p className="rounded-lg border border-border bg-card p-4 text-sm text-muted-foreground">
              No free books matched. Try another title or author.
            </p>
          ) : null}
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {books.map((book) => {
              const mine = onShelf(book);
              const isAdding = adding?.kind === "adding" && adding.book.id === book.id;
              return (
                <li key={book.id} className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm">
                  <div className="aspect-[2/3] bg-muted">
                    {book.coverUrl ? (
                      // Covers come straight from Gutenberg; they are small and public domain.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={book.coverUrl}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                        onError={(event) => {
                          event.currentTarget.style.visibility = "hidden";
                        }}
                      />
                    ) : (
                      <div className="flex size-full items-center justify-center p-3 text-center font-display text-sm text-muted-foreground">
                        {book.title}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-1 p-3">
                    <p className="line-clamp-2 text-sm font-medium text-slate-900 dark:text-white" title={book.title}>
                      {book.title}
                    </p>
                    <p className="line-clamp-1 text-xs text-muted-foreground">{book.authors.join(", ") || "Unknown author"}</p>
                    <div className="mt-auto flex flex-col gap-2 pt-1">
                      {mine ? (
                        <p className="flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          <Check className="size-3.5" aria-hidden="true" /> On your shelf
                        </p>
                      ) : null}
                      {mine?.hasFile && !isAdding ? (
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/read?book=${encodeURIComponent(mine.id)}`} aria-label={`Read ${book.title}`}>
                            <BookOpen className="mr-1.5 size-4" aria-hidden="true" /> Read
                          </Link>
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          // Until the shelf is known, a book that is already there could be added again.
                          disabled={!isAuthenticated || shelf === undefined || adding?.kind === "adding"}
                          onClick={() => void addToShelf(book)}
                        >
                          {isAdding ? (
                            <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <BookPlus className="mr-1.5 size-4" aria-hidden="true" />
                          )}
                          {isAdding ? "Adding..." : mine ? "Add its file" : "Add to shelf"}
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {status.kind === "loading" ? (
            <p className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading books...
            </p>
          ) : nextPage ? (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => void load(submitted, language, nextPage)}>
                Show more
              </Button>
            </div>
          ) : null}
        </section>

        <p className="rounded-xl border border-border bg-card p-4 text-xs leading-5 text-muted-foreground">
          Books and covers come from{" "}
          <a href="https://www.gutenberg.org" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            Project Gutenberg
          </a>
          , found through the Gutendex and Open Library catalogs. They are in the public domain in the United States; if you live
          elsewhere, check the copyright laws where you are before reading. BookJourney isn&apos;t connected with
          Project Gutenberg, and these books are free here and everywhere.
        </p>
      </main>
      <AddingDialog adding={adding} onClose={() => setAdding(null)} onRetry={(book) => void addToShelf(book)} />
    </div>
  );
}

function AddingDialog({
  adding,
  onClose,
  onRetry,
}: {
  adding: Adding | null;
  onClose: () => void;
  onRetry: (book: FreeBook) => void;
}) {
  const busy = adding?.kind === "adding";
  return (
    <Dialog
      open={adding !== null}
      onOpenChange={(open) => {
        // While the file is being stored the window stays, so the result isn't missed.
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        showCloseButton={!busy}
        onEscapeKeyDown={(event) => busy && event.preventDefault()}
        onPointerDownOutside={(event) => busy && event.preventDefault()}
        className="sm:max-w-md"
      >
        {adding ? (
          <>
            <DialogHeader className="items-center text-center sm:text-center">
              <div className="mb-2 flex size-12 items-center justify-center rounded-full bg-muted" aria-hidden="true">
                {adding.kind === "adding" ? (
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                ) : adding.kind === "added" ? (
                  <Check className="size-6 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <CircleAlert className="size-6 text-red-600 dark:text-red-400" />
                )}
              </div>
              <DialogTitle>
                {adding.kind === "adding"
                  ? "Adding to your shelf"
                  : adding.kind === "added"
                    ? "On your shelf"
                    : "The book wasn't added"}
              </DialogTitle>
              <DialogDescription aria-live="polite">
                {adding.kind === "adding"
                  ? `Getting “${adding.book.title}” from Project Gutenberg and saving it to your shelf. Larger books can take a little while.`
                  : adding.kind === "added"
                    ? `“${adding.book.title}” is saved, so it opens after a refresh and on any device you sign in on.`
                    : adding.message}
              </DialogDescription>
            </DialogHeader>
            {adding.kind === "added" ? (
              <DialogFooter className="sm:justify-center">
                <Button variant="outline" onClick={onClose}>
                  Keep browsing
                </Button>
                <Button asChild>
                  <Link href={`/read?book=${encodeURIComponent(adding.bookId)}`}>Read now</Link>
                </Button>
              </DialogFooter>
            ) : adding.kind === "error" ? (
              <DialogFooter className="sm:justify-center">
                <Button variant="outline" onClick={onClose}>
                  Close
                </Button>
                <Button onClick={() => onRetry(adding.book)}>Try again</Button>
              </DialogFooter>
            ) : null}
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
