"use client";

import { useConvexAuth, useMutation } from "convex/react";
import { BookPlus, Check, Loader2, Search } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoginButton } from "@/features/auth/ui/LoginButton";
import { searchFromBrowser, type FreeBook, type FreeBookPage } from "@/features/freeBooks/gutendex";
import { MAX_BOOK_BYTES, saveLibraryFile, type StoredBook } from "@/features/reader/lib/readerStorage";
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

/** Free public-domain classics from Project Gutenberg, put on the shelf in one tap. */
export default function FreeBooksPageClient() {
  const { isAuthenticated, isLoading: authLoading } = useConvexAuth();
  const addBook = useMutation(api.books.addBookServer);
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [language, setLanguage] = useState("");
  const [books, setBooks] = useState<FreeBook[]>([]);
  const [nextPage, setNextPage] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [adding, setAdding] = useState<number | null>(null);
  const [added, setAdded] = useState<Set<number>>(() => new Set());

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
    setAdding(book.id);
    try {
      const response = await fetch(`/api/free-books/epub/${book.id}`);
      if (!response.ok) throw new Error("This book's file couldn't be fetched just now. Try again in a moment.");
      const data = await response.arrayBuffer();
      if (data.byteLength > MAX_BOOK_BYTES) throw new Error("This book is too large for the reader.");
      const name = `${book.title.slice(0, 120)}.epub`;
      const stored: StoredBook = { key: `gutenberg:${book.id}`, name, format: "epub", size: data.byteLength, data };
      const bookId = await addBook({
        title: book.title,
        authorName: book.authors[0],
        coverUrl: book.coverUrl ?? undefined,
        file: { name, size: data.byteLength, format: "epub" },
      });
      const kept = await saveLibraryFile(bookId, stored);
      if (!kept) toast.warning("The book is on your shelf, but this browser couldn't keep its file.");
      else toast.success(`“${book.title}” is on your shelf`);
      setAdded((current) => new Set(current).add(book.id));
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "The book couldn't be added.");
    } finally {
      setAdding(null);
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
              const isAdded = added.has(book.id);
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
                    <Button
                      size="sm"
                      variant={isAdded ? "outline" : "default"}
                      className="mt-auto"
                      disabled={!isAuthenticated || adding !== null || isAdded}
                      onClick={() => void addToShelf(book)}
                    >
                      {adding === book.id ? (
                        <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />
                      ) : isAdded ? (
                        <Check className="mr-1.5 size-4" aria-hidden="true" />
                      ) : (
                        <BookPlus className="mr-1.5 size-4" aria-hidden="true" />
                      )}
                      {isAdded ? "On your shelf" : adding === book.id ? "Adding..." : "Add to shelf"}
                    </Button>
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
    </div>
  );
}
