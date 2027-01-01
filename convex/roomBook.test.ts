// @vitest-environment jsdom
/// <reference types="vite/client" />
import { Blob as NodeBlob } from "node:buffer";

import { convexTest, type TestConvex } from "convex-test";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { findTextBlocks, type FocusPassage, partFrom } from "../src/features/reader/lib/passage";
import { openEpub, type RoomEpub, readEpubForRoom } from "../src/features/reader/lib/readForRoom";
import { sampleEpub } from "../src/features/reader/lib/testing/sampleEpub";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { PAGES_AHEAD, PAGES_AROUND, PIECES_AROUND } from "./lib/roomBook";
import schema from "./schema";

/*
 * Who gets what of the room's book. These go through the public functions, the way anyone
 * can call them with or without our page.
 */

const modules = import.meta.glob("./**/*.*s");
type Role = "host" | "moderator" | "reader";

let t: TestConvex<typeof schema>;
let sample: RoomEpub;
let chapters: Element[][];

beforeAll(async () => {
  // jsdom answers a list of selectors one selector after another; browsers go by the page.
  const find = Element.prototype.querySelectorAll;
  Element.prototype.querySelectorAll = function (selector: string) {
    const found = Array.from(find.call(this, selector));
    return found.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)) as unknown as NodeListOf<Element>;
  };
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
  const data = await sampleEpub();
  sample = await readEpubForRoom(await openEpub(data));
  const book = await openEpub(data);
  const files = (book.spine as unknown as { spineItems: { load: (r: unknown) => Promise<Element> }[] }).spineItems;
  chapters = [];
  for (const [index, file] of files.entries()) {
    const root = await file.load(book.load.bind(book));
    chapters.push(index === 1 ? [] : findTextBlocks(root.querySelector("body")));
  }
  // jsdom's own can't be read back.
  vi.stubGlobal("Blob", NodeBlob);
});

beforeEach(() => {
  vi.useFakeTimers();
  t = convexTest(schema, modules);
});
afterEach(() => vi.useRealTimers());

async function person(name: string) {
  const { userId, authId, profileId } = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name, isAnonymous: true });
    const authId = await ctx.db.insert("authSessions", { userId, expirationTime: Date.now() + 1e9 });
    const profileId = await ctx.db.insert("profiles", {
      authUserId: userId,
      tokenIdentifier: `test|${userId}`,
      name,
      createdAt: 1,
      updatedAt: 1,
    });
    return { userId, authId, profileId };
  });
  return { profileId, as: t.withIdentity({ subject: `${userId}|${authId}`, tokenIdentifier: `test|${userId}`, name }) };
}
type Person = Awaited<ReturnType<typeof person>>;

async function join(sessionId: Id<"sessions">, { profileId }: Person, role: Role = "reader") {
  await t.run((ctx) => ctx.db.insert("participants", { sessionId, userId: profileId, role, joinedAt: 1 }));
}

async function room() {
  const [host, guest, outsider] = [await person("Host"), await person("Guest"), await person("Outsider")];
  const sessionId = await t.run((ctx) =>
    ctx.db.insert("sessions", { bookTitle: "Sample", createdBy: host.profileId, createdAt: 1, status: "active" }),
  );
  await join(sessionId, host, "host");
  await join(sessionId, guest);
  return { host, guest, outsider, sessionId };
}

const epubArgs = () => ({
  name: "Sample",
  size: 1234,
  format: "epub" as const,
  epub: {
    sections: sample.sections,
    pictureCount: sample.pictures.length,
    css: sample.css,
    sheets: sample.sheets,
    toc: sample.toc,
    language: sample.language,
  },
});

async function shareEpub({ host, sessionId }: { host: Person; sessionId: Id<"sessions"> }) {
  const roomBookId = await host.as.mutation(api.roomBook.startRoomBookServer, { sessionId, ...epubArgs() });
  const pieces = sample.pieces.map((piece, index) => ({ index, ...piece }));
  for (let at = 0; at < pieces.length; at += 5) {
    await host.as.mutation(api.roomBook.addRoomPiecesServer, { roomBookId, pieces: pieces.slice(at, at + 5) });
  }
  await host.as.mutation(api.roomBook.finishRoomBookServer, { roomBookId });
  return roomBookId;
}

const sharePdf = ({ host, sessionId }: { host: Person; sessionId: Id<"sessions"> }, pageCount = 200) =>
  host.as.mutation(api.roomBook.startRoomBookServer, { sessionId, name: "Doc", size: 99, format: "pdf", pageCount });

async function sendPage(host: Person, roomBookId: Id<"roomBooks">, number: number, type = "image/webp") {
  const storageId = await t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob([`page ${number}`], { type }));
    // Convex notes the type of an upload; convex-test leaves it out.
    await ctx.db.patch(id as never, { contentType: type } as never);
    return id;
  });
  const text = `text of page ${number}`;
  return host.as.mutation(api.roomBook.addRoomImageServer, { roomBookId, number, storageId, width: 10, height: 20, text });
}

const passageOf = async (sessionId: Id<"sessions">) => (await t.run((ctx) => ctx.db.get(sessionId)))!.passage!;
const startAt = (host: Person, sessionId: Id<"sessions">, section: number, start: number, startWord = 0) =>
  host.as.mutation(api.reading.setPassageServer, { sessionId, section, start, startWord, end: start });

async function giveTurn(sessionId: Id<"sessions">, { profileId }: Person) {
  await t.run((ctx) =>
    ctx.db.insert("queueItems", { sessionId, userId: profileId, position: 0, status: "reading", joinedAt: 1 }),
  );
}

async function epubPages(who: Pick<Person, "as">, sessionId: Id<"sessions">) {
  const pages = await who.as.query(api.roomBook.getRoomPagesServer, { sessionId });
  if (pages?.format !== "epub") throw new Error("no pages");
  return pages;
}

/** What is left of all the books in the database and the file storage. */
const leftovers = () =>
  t.run(async (ctx) => {
    const tables = ["roomBooks", "roomBookLooks", "roomBookPieces", "roomBookImages", "roomBookWindows"] as const;
    const rows = await Promise.all(tables.map((table) => ctx.db.query(table).collect()));
    return rows.flat().length + (await ctx.db.system.query("_storage").collect()).length;
  });

describe("an EPUB in a room", () => {
  test("a guest gets the pages around the part, and no others", async () => {
    const { host, guest, sessionId } = await room();
    await shareEpub({ host, sessionId });
    const at = 7;
    const { section, block, word } = sample.pieces[at]!;
    await startAt(host, sessionId, section, block, word);

    const pages = await epubPages(guest, sessionId);
    const indexes = pages.pieces.map((piece) => piece.index);
    expect(Math.min(...indexes)).toBe(at - PIECES_AROUND);
    expect(Math.max(...indexes)).toBeLessThanOrEqual(at + PIECES_AROUND + 1);
    expect(indexes.length).toBeLessThan(sample.pieces.length / 2);

    // Nothing of the rest, in any answer a guest can ask for.
    const roomBookId = pages.roomBookId;
    const answers = JSON.stringify([
      pages,
      await guest.as.query(api.roomBook.getRoomBookLookServer, { sessionId, roomBookId }),
      await guest.as.query(api.reading.getReadingStateServer, { sessionId }),
      await guest.as.query(api.sessions.getSessionByIdServer, { sessionId }),
      await guest.as.query(api.roomBook.getRoomBookNeedsServer, { sessionId }),
      await guest.as.query(api.roomBook.getFreeBookUrlServer, { sessionId }),
      await guest.as.query(api.reading.getSharedBookUrlServer, { sessionId }),
    ]);
    sample.pieces.forEach((piece, index) => {
      const word = piece.blocks.map((entry) => entry.text).join(" ").match(/\w+-[a-h]\w*\d/)?.[0];
      if (word) expect(new RegExp(`${word}\\b`).test(answers)).toBe(indexes.includes(index));
    });
    expect(answers).not.toMatch(/storageId/);
  });

  test("nobody else gets anything", async () => {
    const { host, guest, outsider, sessionId } = await room();
    const roomBookId = await shareEpub({ host, sessionId });
    const other = await room();
    for (const who of [outsider.as, other.guest.as, other.host.as, t]) {
      expect(await who.query(api.roomBook.getRoomPagesServer, { sessionId })).toBeNull();
      expect(await who.query(api.roomBook.getRoomBookLookServer, { sessionId, roomBookId })).toBeNull();
      expect(await who.query(api.roomBook.getFreeBookUrlServer, { sessionId })).toBeNull();
    }
    // Being in one session doesn't open another one's book.
    expect(
      await other.guest.as.query(api.roomBook.getRoomBookLookServer, { sessionId: other.sessionId, roomBookId }),
    ).toBeNull();
    expect(await guest.as.query(api.roomBook.getRoomPagesServer, { sessionId })).not.toBeNull();
  });

  test("it stops for someone who leaves or is removed, and for all when the session ends", async () => {
    const { host, guest, sessionId } = await room();
    const removed = await person("Removed");
    await join(sessionId, removed);
    await shareEpub({ host, sessionId });
    const see = (who: Person) => who.as.query(api.roomBook.getRoomPagesServer, { sessionId });

    await host.as.mutation(api.sessions.kickParticipantServer, { sessionId, targetUserId: removed.profileId });
    expect(await see(removed)).toBeNull();
    expect(await see(guest)).not.toBeNull();
    await guest.as.mutation(api.sessions.leaveSessionServer, { sessionId });
    expect(await see(guest)).toBeNull();

    await join(sessionId, guest);
    await host.as.mutation(api.sessions.endSessionServer, { sessionId });
    expect(await see(guest)).toBeNull();
    expect(await see(host)).toBeNull();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await leftovers()).toBe(0);
  });

  test("a moderator without the file sees no more than a guest", async () => {
    const { host, guest, sessionId } = await room();
    const moderator = await person("Moderator");
    await join(sessionId, moderator, "moderator");
    await shareEpub({ host, sessionId });
    expect(await epubPages(moderator, sessionId)).toEqual(await epubPages(guest, sessionId));
  });

  test("only the host and moderators can send a book", async () => {
    const { host, guest, outsider, sessionId } = await room();
    const roomBookId = await host.as.mutation(api.roomBook.startRoomBookServer, { sessionId, ...epubArgs() });
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["x"], { type: "image/png" })));
    for (const who of [guest.as, outsider.as, t]) {
      await expect(who.mutation(api.roomBook.startRoomBookServer, { sessionId, ...epubArgs() })).rejects.toThrow();
      await expect(who.mutation(api.roomBook.addRoomPiecesServer, { roomBookId, pieces: [] })).rejects.toThrow();
      await expect(who.mutation(api.roomBook.finishRoomBookServer, { roomBookId })).rejects.toThrow();
      await expect(who.mutation(api.roomBook.generateRoomImageUploadUrlServer, { roomBookId })).rejects.toThrow();
      await expect(
        who.mutation(api.roomBook.addRoomImageServer, { roomBookId, number: 0, storageId, width: 1, height: 1 }),
      ).rejects.toThrow();
      await expect(who.mutation(api.reading.shareBookServer, { sessionId, book: null })).rejects.toThrow();
    }
    // Until it is all there, the room reads what it read before.
    expect(await guest.as.query(api.roomBook.getRoomPagesServer, { sessionId })).toBeNull();
  });

  test("the server finds the same parts as a device with the file, through the whole book", async () => {
    for (const partWords of [50, 130, 600]) {
      const { host, sessionId } = await room();
      await shareEpub({ host, sessionId });
      await host.as.mutation(api.reading.setReadingSettingsServer, { sessionId, passageWords: partWords });
      await giveTurn(sessionId, host);

      /** What the host's reader works out (EpubView's normalizePassage). */
      const onDevice = (place: FocusPassage): FocusPassage | null => {
        let from = place;
        while (from.section < chapters.length) {
          const part = partFrom(chapters[from.section]!, from, partWords);
          if (part) return part;
          const start = Math.max(0, from.start - chapters[from.section]!.length);
          from = { section: from.section + 1, start, end: start };
        }
        return null;
      };
      let expected = onDevice({ section: 0, start: 0, end: 0 });
      await startAt(host, sessionId, 0, 0);
      let turns = 0;
      while (expected) {
        const { section, start, end, startWord, endWord } = await passageOf(sessionId);
        expect({ section, start, end, startWord, endWord }).toEqual(expected);
        const seen = await epubPages(host, sessionId);
        const has = (block: number) =>
          seen.pieces.some((piece) => piece.section === section && piece.block <= block && block < piece.block + piece.count);
        expect(has(start) && has(end)).toBe(true);
        expected = onDevice(
          endWord
            ? { section, start: end, end, startWord: endWord }
            : { section, start: end + 1, end: end + 1 },
        );
        if (expected) await host.as.mutation(api.queue.finishMyTurnServer, { sessionId });
        turns += 1;
      }
      expect(turns).toBeGreaterThan(partWords === 600 ? 8 : 40);
    }
  });

  test("a reader moves their own part only around where their turn began", async () => {
    const { host, guest, sessionId } = await room();
    await shareEpub({ host, sessionId });
    await giveTurn(sessionId, guest);
    const places = sample.pieces.map(({ section, block, word }) => ({ section, block, word }));
    const go = (who: Person, index: number) =>
      startAt(who, sessionId, places[index]!.section, places[index]!.block, places[index]!.word);
    await go(host, 4);

    await go(guest, 5);
    await go(guest, 6);
    // Step by step is no way around it.
    await expect(go(guest, 7)).rejects.toThrow(/too far/);
    await expect(go(guest, 12)).rejects.toThrow(/too far/);
    await go(guest, 3);
    await go(host, 12);
    await go(guest, 13);

    await guest.as.mutation(api.queue.leaveQueueServer, { sessionId });
    await expect(go(guest, 12)).rejects.toThrow();
  });

  test("another book takes the one before away, and the same book keeps its place", async () => {
    const { host, guest, sessionId } = await room();
    await shareEpub({ host, sessionId });
    await startAt(host, sessionId, 2, 20);
    const before = await passageOf(sessionId);
    await shareEpub({ host, sessionId });
    expect(await passageOf(sessionId)).toEqual(before);
    expect((await epubPages(guest, sessionId)).from).toBeGreaterThan(0);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.query("roomBookPieces").collect())).toHaveLength(sample.pieces.length);

    await sharePdf({ host, sessionId });
    expect((await guest.as.query(api.roomBook.getRoomPagesServer, { sessionId }))?.format).toBe("pdf");
    await host.as.mutation(api.reading.shareBookServer, { sessionId, book: null });
    expect(await guest.as.query(api.roomBook.getRoomPagesServer, { sessionId })).toBeNull();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await leftovers()).toBe(0);
  });
});

describe("a PDF in a room", () => {
  test("a guest gets the pages around the part as pictures, and no others", async () => {
    const { host, guest, sessionId } = await room();
    const roomBookId = await sharePdf({ host, sessionId });
    await startAt(host, sessionId, 0, 50);
    for (let number = 40; number <= 60; number += 1) await sendPage(host, roomBookId, number);

    const pages = await guest.as.query(api.roomBook.getRoomPagesServer, { sessionId });
    if (pages?.format !== "pdf") throw new Error("no pages");
    expect(pages.pages.map((page) => page.number)).toEqual([48, 49, 50, 51, 52]);
    expect(pages.pages.every((page) => page.url)).toBe(true);
    await host.as.mutation(api.sessions.endSessionServer, { sessionId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await leftovers()).toBe(0);
  });

  test("the host's device is asked for the part first, then a stretch ahead; guests aren't asked", async () => {
    const { host, guest, sessionId } = await room();
    const roomBookId = await sharePdf({ host, sessionId });
    await startAt(host, sessionId, 0, 50);
    const needs = async () => (await host.as.query(api.roomBook.getRoomBookNeedsServer, { sessionId }))!.missing;
    expect((await needs()).slice(0, 5)).toEqual([50, 51, 52, 48, 49]);
    expect(await guest.as.query(api.roomBook.getRoomBookNeedsServer, { sessionId })).toBeNull();
    let sent = 0;
    for (let missing = await needs(); missing.length > 0; missing = await needs()) {
      await sendPage(host, roomBookId, missing[0]!);
      sent += 1;
    }
    expect(sent).toBe(1 + 2 * PAGES_AROUND + PAGES_AHEAD);
  });

  test("only pictures of the book's pages are taken, each once", async () => {
    const { host, sessionId } = await room();
    const roomBookId = await sharePdf({ host, sessionId }, 3);
    expect(await sendPage(host, roomBookId, 1)).toBe(true);
    expect(await sendPage(host, roomBookId, 1)).toBe(false);
    expect(await sendPage(host, roomBookId, 4)).toBe(false);
    expect(await sendPage(host, roomBookId, 2, "application/pdf")).toBe(false);
    expect(await t.run((ctx) => ctx.db.system.query("_storage").collect())).toHaveLength(1);
  });

  test("parts stay inside the book", async () => {
    const { host, sessionId } = await room();
    await sharePdf({ host, sessionId }, 5);
    await host.as.mutation(api.reading.setReadingSettingsServer, { sessionId, passageSize: 3 });
    await startAt(host, sessionId, 0, 4);
    expect(await passageOf(sessionId)).toMatchObject({ start: 4, end: 5 });
  });
});

describe("a Free book in a room", () => {
  async function shelf(owner: Person, free: boolean) {
    return await t.run(async (ctx) => {
      const storageId = await ctx.storage.store(new Blob(["public domain"], { type: "application/epub+zip" }));
      if (free) await ctx.db.insert("freeBookFiles", { gutenbergId: 84, storageId, size: 13, createdAt: 1 });
      return ctx.db.insert("books", {
        ownerId: owner.profileId,
        key: "a|b",
        title: "A",
        file: { name: "A.epub", size: 13, format: "epub" },
        fileStorageId: storageId,
        createdAt: 1,
        updatedAt: 1,
      });
    });
  }
  const book = { name: "A.epub", size: 13, format: "epub" as const };

  test("people in the room can open the stored copy, and it outlives the session", async () => {
    const { host, guest, outsider, sessionId } = await room();
    const libraryBookId = await shelf(host, true);
    expect(await host.as.mutation(api.roomBook.shareFreeBookServer, { sessionId, ...book, libraryBookId })).toBe(true);
    const link = (who: Pick<Person, "as">) => who.as.query(api.roomBook.getFreeBookUrlServer, { sessionId });
    expect(await link(guest)).toBeTruthy();
    expect(await link(outsider)).toBeNull();
    await host.as.mutation(api.sessions.endSessionServer, { sessionId });
    expect(await link(guest)).toBeNull();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.system.query("_storage").collect())).toHaveLength(1);
  });

  test("nothing else passes as one", async () => {
    const { host, guest, sessionId } = await room();
    const share = (libraryBookId: string, size = 13) =>
      host.as.mutation(api.roomBook.shareFreeBookServer, { sessionId, ...book, size, libraryBookId });
    expect(await share(await shelf(host, false))).toBe(false);
    expect(await share(await shelf(guest, true))).toBe(false);
    expect(await share(await shelf(host, true), 14)).toBe(false);
    expect(await share("nonsense")).toBe(false);
    expect(await guest.as.query(api.roomBook.getFreeBookUrlServer, { sessionId })).toBeNull();
  });
});

test("a whole file from before is no longer handed out, and goes when the book is shared again", async () => {
  const { host, guest, sessionId } = await room();
  const storageId = await t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["whole book"]));
    await ctx.db.patch(sessionId, { sharedBook: { name: "Sample", size: 1234, format: "epub", storageId: id } });
    return id;
  });
  expect(await guest.as.query(api.reading.getSharedBookUrlServer, { sessionId })).toBeNull();
  expect(await guest.as.query(api.roomBook.getRoomPagesServer, { sessionId })).toBeNull();
  await shareEpub({ host, sessionId });
  expect(await t.run((ctx) => ctx.db.system.get(storageId))).toBeNull();
});

test("an older file can't be passed off as a page, or deleted that way", async () => {
  const { host, sessionId } = await room();
  const roomBookId = await sharePdf({ host, sessionId });
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["someone's"], { type: "image/png" })));
  vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
  expect(await host.as.mutation(api.roomBook.addRoomImageServer, { roomBookId, number: 1, storageId })).toBe(false);
  expect(await t.run((ctx) => ctx.db.system.get(storageId))).not.toBeNull();
});

test("only the server itself can delete a book's pieces", () => {
  expect(internal.roomBook.deletePieces).toBeDefined();
  expect(Object.keys(api.roomBook)).not.toContain("deletePieces");
});
