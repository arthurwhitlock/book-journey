"use client";

import { useAction, useMutation } from "convex/react";
import { FileUp, Link2, Loader2 } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import Link from "next/link";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  bookKeyFor,
  detectFormat,
  MAX_BOOK_BYTES,
  saveLibraryFile,
  type StoredBook,
} from "@/features/reader/lib/readerStorage";
import { api } from "../../../../convex/_generated/api";

/** Reads the title and author an EPUB names for itself. */
async function epubDetails(data: ArrayBuffer): Promise<{ title?: string; author?: string }> {
  try {
    const ePub = (await import("epubjs")).default;
    const book = ePub(data.slice(0));
    const meta = await Promise.race([
      book.loaded.metadata,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
    ]);
    book.destroy();
    return { title: meta?.title?.trim() || undefined, author: meta?.creator?.trim() || undefined };
  } catch {
    return {};
  }
}

function titleFromFileName(name: string) {
  return name
    .replace(/\.(epub|pdf)$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Puts a book on the shelves of My Books: from your own file (kept on this device),
 * from a link to the book's page, or by its name alone.
 */
export function AddBookDialog({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded?: (bookId: string, hasFile: boolean) => void;
}) {
  const addBook = useMutation(api.books.addBookServer);
  const importBook = useAction(api.bookImport.importBookFromUrl);
  const fileInput = useRef<HTMLInputElement>(null);
  const ids = { title: useId(), author: useId(), link: useId(), cover: useId() };
  const [file, setFile] = useState<StoredBook | null>(null);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [cover, setCover] = useState("");
  const [synopsis, setSynopsis] = useState<string | undefined>();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState<"file" | "link" | "save" | null>(null);

  function reset() {
    setFile(null);
    setTitle("");
    setAuthor("");
    setCover("");
    setSynopsis(undefined);
    setLink("");
    setBusy(null);
  }

  async function pickFile(picked: File | undefined) {
    if (!picked) return;
    if (picked.size > MAX_BOOK_BYTES) {
      toast.error("That file is over 100 MB.");
      return;
    }
    setBusy("file");
    try {
      const data = await picked.arrayBuffer();
      const format = detectFormat(data, picked.name);
      if (!format) {
        toast.error("Pick an EPUB or a PDF.");
        return;
      }
      setFile({ key: bookKeyFor(picked), name: picked.name, size: picked.size, format, data });
      const details = format === "epub" ? await epubDetails(data) : {};
      setTitle((prev) => prev || details.title || titleFromFileName(picked.name));
      setAuthor((prev) => prev || details.author || "");
    } catch {
      toast.error("That file couldn't be read.");
    } finally {
      setBusy(null);
    }
  }

  async function fillFromLink() {
    const url = link.trim();
    if (!url) return;
    setBusy("link");
    try {
      const found = await importBook({ url });
      if (!found) {
        toast.error("Nothing about a book was found at that link.");
        return;
      }
      setTitle(found.title);
      setAuthor(found.author ?? "");
      setCover(found.coverUrl ?? "");
      setSynopsis(found.synopsis);
    } catch {
      toast.error("That link couldn't be read just now.");
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const name = title.trim();
    if (!name) {
      toast.error("Give the book a title.");
      return;
    }
    setBusy("save");
    try {
      const bookId = await addBook({
        title: name,
        authorName: author.trim() || undefined,
        coverUrl: cover.trim() || undefined,
        synopsis,
        file: file ? { name: file.name, size: file.size, format: file.format } : undefined,
      });
      let kept = false;
      if (file) kept = await saveLibraryFile(bookId, file);
      if (file && !kept) toast.warning("The book is on your shelf, but this browser couldn't keep its file.");
      else toast.success(`“${name}” is on your shelf`);
      onAdded?.(bookId, kept);
      reset();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : "The book couldn't be added.");
      setBusy(null);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="bj-paper bj-paper-margin max-w-lg gap-0 rounded-(--bj-sheet) border-0 p-0 sm:max-w-lg">
        <form onSubmit={submit} className="flex flex-col gap-5 py-7 pr-7 pl-16">
          <div>
            <DialogTitle className="font-display text-3xl font-medium tracking-tight text-[var(--paper-ink)]">
              Add a book
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-[var(--paper-soft)]">
              It goes on your shelves. A file you add stays on this device and is never uploaded.{" "}
              <Link href="/books" className="underline underline-offset-4">
                Or pick a free classic.
              </Link>
            </DialogDescription>
          </div>

          <div className="flex flex-col gap-2">
            <input
              ref={fileInput}
              type="file"
              accept=".epub,.pdf,application/epub+zip,application/pdf"
              className="sr-only"
              tabIndex={-1}
              onChange={(event) => {
                void pickFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <button
              type="button"
              className="bj-paper-button flex items-center gap-3 px-3 py-3 text-left"
              onClick={() => fileInput.current?.click()}
              disabled={busy !== null}
            >
              {busy === "file" ? (
                <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <FileUp className="size-5 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0">
                <span className="block font-medium">{file ? file.name : "Choose an EPUB or PDF"}</span>
                <span className="mt-1 block text-xs text-[var(--paper-soft)]">
                  {file ? `${file.format.toUpperCase()} · ${(file.size / 1048576).toFixed(1)} MB · tap to change` : "Optional. Title and author are read from an EPUB."}
                </span>
              </span>
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={ids.link} className="text-[var(--paper-soft)]">
              Or fill it in from a link
            </Label>
            <div className="flex gap-2">
              <Input
                id={ids.link}
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="Standard Ebooks, Open Library, Goodreads…"
                inputMode="url"
                className="rounded-(--bj-chip) border-[rgba(43,31,20,0.28)] bg-[rgba(255,252,244,0.6)] text-[var(--paper-ink)] placeholder:text-[var(--paper-soft)]/70"
              />
              <button
                type="button"
                className="bj-paper-button flex shrink-0 items-center gap-1.5 px-3 text-sm"
                onClick={() => void fillFromLink()}
                disabled={!link.trim() || busy !== null}
              >
                {busy === "link" ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Link2 className="size-4" aria-hidden="true" />
                )}
                Fill in
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor={ids.title} className="text-[var(--paper-soft)]">
                Title
              </Label>
              <Input
                id={ids.title}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
                maxLength={200}
                className="rounded-(--bj-chip) border-[rgba(43,31,20,0.28)] bg-[rgba(255,252,244,0.6)] font-display text-lg text-[var(--paper-ink)]"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.author} className="text-[var(--paper-soft)]">
                Author
              </Label>
              <Input
                id={ids.author}
                value={author}
                onChange={(event) => setAuthor(event.target.value)}
                maxLength={120}
                className="rounded-(--bj-chip) border-[rgba(43,31,20,0.28)] bg-[rgba(255,252,244,0.6)] text-[var(--paper-ink)]"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.cover} className="text-[var(--paper-soft)]">
                Cover image link
              </Label>
              <Input
                id={ids.cover}
                value={cover}
                onChange={(event) => setCover(event.target.value)}
                inputMode="url"
                placeholder="Optional"
                className="rounded-(--bj-chip) border-[rgba(43,31,20,0.28)] bg-[rgba(255,252,244,0.6)] text-[var(--paper-ink)] placeholder:text-[var(--paper-soft)]/70"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              className="bj-paper-button px-4 py-2 text-sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              data-primary="true"
              className="bj-paper-button flex items-center gap-2 px-4 py-2 text-sm font-medium"
              disabled={busy !== null || !title.trim()}
            >
              {busy === "save" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Put it on the shelf
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
