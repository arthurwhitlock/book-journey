"use client";

import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

import { READER_THEME_COLORS } from "../lib/readerStorage";
import { buildRoomEpub, type RoomEpubPages } from "../lib/roomPages";
import { EpubView } from "./EpubView";
import type { ReaderChapter, ReaderStatus, ReaderViewHandle, ReaderViewProps } from "./types";

/** A view that hasn't moved for this long after it opened stands on the right page. */
const SETTLED_MS = 350;
/** Pictures arrive one by one while the host's device sends them; draw them a few at a time. */
const PICTURES_MS = 1500;

type Sheet = { id: number; pages: RoomEpubPages; data: ArrayBuffer };
type Told = { status?: ReaderStatus; chapters?: ReaderChapter[]; text?: [string[] | null, string?] };
type Aim = Pick<ReaderViewProps, "focus" | "jumpToken">;

const piecesKey = (pages: RoomEpubPages) => `${pages.roomBookId}:${pages.pieces.map((piece) => piece.index).join(",")}`;
const picturesKey = (pages: RoomEpubPages) => pages.pictures.map(({ number, url }) => (url ? number : "-")).join(",");

function holds(pages: RoomEpubPages, focus: Aim["focus"]) {
  if (!focus) return true;
  return pages.pieces.some(
    ({ section, block, count }) => section === focus.section && block <= focus.start && focus.start < block + count,
  );
}

/**
 * The room's EPUB, of which only the pages around the part are here. When the room has read
 * on, other pages come: they open behind the ones on screen and take their place once they
 * stand on the part, so nobody sees the book open again.
 */
export function RoomEpubView({
  roomPages,
  controlRef,
  onStatus,
  onChapters,
  onFocusText,
  onError,
  focus,
  jumpToken,
  ...props
}: ReaderViewProps) {
  const pages = roomPages?.pages.format === "epub" ? roomPages.pages : null;
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [shownId, setShownId] = useState<number | null>(null);
  const nextIdRef = useRef(1);
  const builtRef = useRef("");
  // What the effects and the sheets' callbacks need, as it was last drawn.
  const shownRef = useRef(shownId);
  const latestRef = useRef(roomPages);
  const tellRef = useRef({ onStatus, onChapters, onFocusText });
  const onErrorRef = useRef(onError);
  useEffect(() => {
    shownRef.current = shownId;
    latestRef.current = roomPages;
    tellRef.current = { onStatus, onChapters, onFocusText };
    onErrorRef.current = onError;
  });

  const pieces = pages ? piecesKey(pages) : "";
  const pictures = pages ? picturesKey(pages) : "";
  useEffect(() => {
    if (!pieces) return;
    let cancelled = false;
    const build = async () => {
      const room = latestRef.current;
      if (room?.pages.format !== "epub") return;
      const data = await buildRoomEpub(room, room.pages);
      if (cancelled) return;
      builtRef.current = pieces;
      const sheet: Sheet = { id: nextIdRef.current, pages: room.pages, data };
      nextIdRef.current += 1;
      // The one on screen stays until the new one is ready; one that never got there goes.
      setSheets((current) => [...current.filter(({ id }) => id === shownRef.current), sheet]);
    };
    const timer = window.setTimeout(
      () => void build().catch(() => onErrorRef.current("The room's pages couldn't be opened. Reload to try again.")),
      builtRef.current === pieces ? PICTURES_MS : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pieces, pictures]);

  const show = useCallback((id: number, told: Told) => {
    if (shownRef.current !== null && id < shownRef.current) return;
    setShownId(id);
    setSheets((current) => current.filter((sheet) => sheet.id >= id));
    const tell = tellRef.current;
    if (told.status) tell.onStatus(told.status);
    if (told.chapters) tell.onChapters?.(told.chapters);
    if (told.text) tell.onFocusText?.(...told.text);
  }, []);

  // The part's text of the pages on screen is the old part's until the new pages are there.
  const shownSheet = sheets.find(({ id }) => id === shownId);
  const showsPart = !shownSheet || holds(shownSheet.pages, focus);
  useEffect(() => {
    if (!showsPart) tellRef.current.onFocusText?.(null);
  }, [showsPart]);

  const colors = READER_THEME_COLORS[props.theme];
  return (
    <div className="relative size-full overflow-hidden" style={{ background: colors.background }}>
      {shownId === null ? (
        <p
          className="pointer-events-none absolute inset-0 flex items-center justify-center text-base"
          style={{ color: colors.foreground }}
        >
          Opening the room&apos;s book…
        </p>
      ) : null}
      {sheets.map((sheet) => (
        <RoomSheet
          key={sheet.id}
          {...props}
          data={sheet.data}
          roomPages={roomPages}
          focus={focus}
          jumpToken={jumpToken}
          holdsPart={holds(sheet.pages, focus)}
          shown={sheet.id === shownId}
          controlRef={controlRef}
          tellRef={tellRef}
          onError={(message) => {
            if (shownId === null) onError(message);
          }}
          onSettled={(told) => show(sheet.id, told)}
        />
      ))}
    </div>
  );
}

/** One set of pages. Until it is shown it keeps what it has to say to itself. */
function RoomSheet({
  shown,
  holdsPart,
  controlRef,
  tellRef,
  onSettled,
  focus,
  jumpToken,
  ...props
}: Omit<ReaderViewProps, "onStatus" | "onChapters" | "onFocusText"> & {
  shown: boolean;
  /** False when the room has moved on to a part that these pages don't have. */
  holdsPart: boolean;
  tellRef: RefObject<Pick<ReaderViewProps, "onStatus" | "onChapters" | "onFocusText">>;
  onSettled: (told: Told) => void;
}) {
  const ownRef = useRef<ReaderViewHandle | null>(null);
  const toldRef = useRef<Told>({});
  const shownRef = useRef(shown);
  useEffect(() => {
    shownRef.current = shown;
  }, [shown]);
  const onSettledRef = useRef(onSettled);
  useEffect(() => {
    onSettledRef.current = onSettled;
  }, [onSettled]);

  const timerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);
  const handleStatus = useCallback(
    (status: ReaderStatus) => {
      toldRef.current.status = status;
      if (shownRef.current) {
        tellRef.current.onStatus(status);
        return;
      }
      window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => onSettledRef.current(toldRef.current), SETTLED_MS);
    },
    [tellRef],
  );
  const handleChapters = useCallback(
    (chapters: ReaderChapter[]) => {
      toldRef.current.chapters = chapters;
      if (shownRef.current) tellRef.current.onChapters?.(chapters);
    },
    [tellRef],
  );
  const handleText = useCallback(
    (paragraphs: string[] | null, language?: string) => {
      toldRef.current.text = [paragraphs, language];
      if (shownRef.current) tellRef.current.onFocusText?.(paragraphs, language);
    },
    [tellRef],
  );

  // Pages without the new part stay where they are until the ones that have it are ready.
  const [aim, setAim] = useState<Aim>({ focus, jumpToken });
  if (holdsPart && (aim.focus !== focus || aim.jumpToken !== jumpToken)) setAim({ focus, jumpToken });

  return (
    <div className="absolute inset-0" aria-hidden={!shown} inert={!shown} style={{ opacity: shown ? 1 : 0 }}>
      <EpubView
        {...props}
        {...aim}
        controlRef={shown ? controlRef : ownRef}
        onStatus={handleStatus}
        onChapters={handleChapters}
        onFocusText={handleText}
      />
    </div>
  );
}
