"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Search, Undo2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { lookUpWord, type WordSense } from "../lib/dictionary";
import { wordFrom } from "../lib/wordSelection";
import type { FoundPlace, SelectedWord } from "./types";
import type { BookSearchState } from "./useBookSearch";
import { HIDES_WHEN_IDLE } from "./useIdleControls";

/** Longer than the wait before the book is searched: this one asks a dictionary on the web. */
const LOOKUP_PAUSE_MS = 600;

const placeValue = (index: number) => `place-${index}`;

type ListedPlace = { place: FoundPlace; index: number };

/** The places that aren't in `near`, in reading order, a group for each chapter or page. */
function groupPlaces(places: readonly FoundPlace[], near: readonly number[]) {
  const groups: { where: string; items: ListedPlace[] }[] = [];
  places.forEach((place, index) => {
    if (near.includes(index)) return;
    const last = groups.at(-1);
    if (last?.where === place.where) last.items.push({ place, index });
    else groups.push({ where: place.where, items: [{ place, index }] });
  });
  return groups;
}

const samePlace = (a: FoundPlace, b: FoundPlace) =>
  a.section === b.section && a.block === b.block && a.nth === b.nth;

/** Such as "On this page" or "About 3 pages back". */
function farText(away: number, estimated: boolean) {
  if (away === 0) return "On this page";
  const pages = Math.abs(away);
  const count = `${pages.toLocaleString("en")} ${pages === 1 ? "page" : "pages"} ${away < 0 ? "back" : "ahead"}`;
  return estimated ? `About ${count}` : count;
}

/** What the typed word means in general. The meaning at one place comes from clicking it there. */
function TypedMeaning({
  word,
  language,
  onOpenCard,
}: {
  word: string;
  language: string | undefined;
  onOpenCard: (selection: SelectedWord) => void;
}) {
  const [answer, setAnswer] = useState<{ word: string; sense: WordSense | null } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void lookUpWord(word, language)
        .catch(() => null)
        .then((lookup) => {
          if (!cancelled) setAnswer({ word, sense: lookup?.senses[0] ?? null });
        });
    }, LOOKUP_PAUSE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [word, language]);

  const sense = answer?.word === word ? answer.sense : undefined;
  return (
    <section aria-label="Meaning" className="border-b border-border px-3 py-2.5 text-sm">
      <div className="flex items-baseline gap-2">
        <h3 className="min-w-0 truncate font-semibold">{word}</h3>
        {sense?.partOfSpeech ? (
          <span className="shrink-0 text-xs text-muted-foreground">{sense.partOfSpeech.toLowerCase()}</span>
        ) : null}
        {sense ? (
          <Button
            type="button"
            size="sm"
            variant="link"
            className="ml-auto h-auto shrink-0 p-0 text-xs"
            onClick={() => onOpenCard({ word, context: "", language })}
          >
            All meanings
          </Button>
        ) : null}
      </div>
      <p aria-live="polite" className={cn("mt-0.5 line-clamp-3", !sense && "text-muted-foreground")}>
        {sense === undefined ? "Looking it up…" : (sense?.definition ?? "No meaning found for this.")}
      </p>
    </section>
  );
}

/** Finds a word: what it means, and every place in the book that has it. */
export function BookSearch({
  search,
  presenting,
  labelled = false,
  inRoom = false,
  getLanguage,
  onOpenCard,
}: {
  search: BookSearchState;
  presenting: boolean;
  /** Say in words what the button does, where it isn't in a row of tools. */
  labelled?: boolean;
  /** Only the pages around the room's part are here, so only they are searched. */
  inRoom?: boolean;
  /** The book's language, when its file names one. */
  getLanguage: () => string | undefined;
  onOpenCard: (selection: SelectedWord) => void;
}) {
  const { open, setOpen, typed, setTyped, words, result, shown, show } = search;
  const [language, setLanguage] = useState<string | undefined>();
  const word = words ? wordFrom(words) : null;
  const found = result?.found;
  const shownPlace = shown && shown.words === words ? shown.found.places[shown.index] : undefined;
  const current = shownPlace ? (found?.places.findIndex((place) => samePlace(place, shownPlace)) ?? -1) : -1;
  // The list starts at its first row, so the place on screen goes there.
  const near =
    current >= 0 && found?.places[current]?.away === 0
      ? [current, ...found.near.filter((index) => index !== current)].slice(0, Math.max(1, found.near.length))
      : (found?.near ?? []);

  const row = ({ place, index }: ListedPlace, far?: string) => (
    <CommandItem
      key={index}
      value={placeValue(index)}
      aria-current={index === current ? "true" : undefined}
      onSelect={() => show(words!, found!, index)}
      className={cn("cursor-pointer leading-5", index === current && "bg-primary/15")}
    >
      <span className="min-w-0 flex-1">
        {far ? (
          <span className="flex gap-1.5 text-xs text-muted-foreground">
            <span className="shrink-0 font-semibold text-foreground">{far}</span>
            {place.where ? <span className="truncate">{place.where}</span> : null}
          </span>
        ) : null}
        <span className="line-clamp-2 break-words">
          {place.before}
          <mark className="bj-found">{place.match}</mark>
          {place.after}
        </span>
      </span>
    </CommandItem>
  );

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setLanguage(getLanguage());
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          size={presenting ? "default" : "sm"}
          variant="ghost"
          aria-label="Find a word"
          title="Find a word: its meaning, and where it is in the book"
          className={presenting ? "text-inherit hover:bg-white/10" : undefined}
        >
          <Search aria-hidden="true" />
          <span className={presenting || labelled ? undefined : "hidden @4xl:inline"}>{labelled ? "Find a word" : "Find"}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label="Find a word"
        // The reader leaves the keys pressed in here to the list.
        data-own-keys=""
        className="w-[min(26rem,calc(100vw-1rem))] overflow-hidden p-0"
      >
        <Command label="Find a word" shouldFilter={false} className="outline-none">
          <CommandInput
            value={typed}
            onValueChange={setTyped}
            placeholder="Type a word from the book"
            maxLength={80}
            // The list clips what sticks out, so the focus ring is drawn inside the box.
            className="h-8 px-1.5 py-1 outline-offset-[-3px]!"
          />
          {word ? <TypedMeaning word={word} language={language} onOpenCard={onOpenCard} /> : null}
          <p role="status" className="px-3 pt-2.5 pb-1 text-xs font-medium text-muted-foreground">
            {!words
              ? "Shows what a word means and where the book has it, starting near this page."
              : !result
                ? "Searching the book…"
                : !found
                  ? "The book couldn't be searched. Try again."
                  : found.total === 0
                    ? `“${words}” isn't ${inRoom ? "on the pages the room is at" : "in this book"}.`
                    : `${found.total.toLocaleString("en")} ${found.total === 1 ? "place" : "places"} ${inRoom ? "on the pages the room is at" : "in the book"}${
                        found.total > found.places.length ? `, the ${found.places.length} around this page are listed` : ""
                      }`}
          </p>
          <CommandList className="max-h-[min(22rem,45vh)] pb-1">
            {found && near.length > 0 ? (
              <CommandGroup heading="Closest to this page">
                {near.map((index) =>
                  row({ place: found.places[index]!, index }, farText(found.places[index]!.away, found.estimated)),
                )}
              </CommandGroup>
            ) : null}
            {groupPlaces(found?.places ?? [], near).map(({ where, items }) => (
              <CommandGroup key={items[0]!.index} heading={where || undefined}>
                {items.map((item) => row(item))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Stands where the book's name was while the reader is at a found place. */
export function FoundBar({
  search,
  presenting,
  onLeave,
}: {
  search: BookSearchState;
  presenting: boolean;
  onLeave: () => void;
}) {
  const { shown, show } = search;
  const leave = (goBack: boolean) => {
    search.leave(goBack);
    onLeave();
  };
  if (!shown) return null;
  const { words, found, index } = shown;
  const size = presenting ? "icon" : "icon-sm";
  const look = presenting ? "text-inherit hover:bg-white/10" : undefined;
  return (
    <div role="group" aria-label="Places found" className="flex min-w-0 flex-1 items-center gap-1">
      <p
        role="status"
        className={cn("flex min-w-0 gap-1.5 pl-1", presenting ? "text-xl" : "text-sm text-foreground")}
      >
        <span className="truncate font-semibold">“{words}”</span>
        <span className="shrink-0 tabular-nums opacity-75">
          {(found.first + index + 1).toLocaleString("en")} of {found.total.toLocaleString("en")}
        </span>
      </p>
      <div className={cn("flex shrink-0 items-center gap-0.5", presenting && HIDES_WHEN_IDLE)}>
        <Button
          type="button"
          size={size}
          variant="ghost"
          aria-label="Previous place"
          title="Previous place"
          disabled={index === 0}
          onClick={() => show(words, found, index - 1)}
          className={look}
        >
          <ChevronUp aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size={size}
          variant="ghost"
          aria-label="Next place"
          title="Next place"
          disabled={index >= found.places.length - 1}
          onClick={() => show(words, found, index + 1)}
          className={look}
        >
          <ChevronDown aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size={presenting ? "default" : "sm"}
          variant={presenting ? "secondary" : "outline"}
          title="Go back to the page you were on"
          onClick={() => leave(true)}
        >
          <Undo2 aria-hidden="true" />
          Back to my page
        </Button>
        <Button
          type="button"
          size={size}
          variant="ghost"
          aria-label="Stay on this page"
          title="Stay on this page"
          onClick={() => leave(false)}
          className={look}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
