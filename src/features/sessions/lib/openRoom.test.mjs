import assert from "node:assert/strict";
import { test } from "node:test";

import { openRoom, STARTER_BOOKS } from "./openRoom.ts";

const alice = STARTER_BOOKS[0];

function fakeServer({ rooms = [], addFreeBook } = {}) {
  const calls = [];
  return {
    calls,
    addFreeBook: addFreeBook ?? (async (book) => (calls.push(["book", book.gutenbergId]), { bookId: "b1" })),
    listRooms: async () => rooms,
    createRoom: async (name) => (calls.push(["room", name]), "new-room"),
    createSession: async (session) => (calls.push(["session", session]), "s1"),
  };
}

test("a first visitor gets the book, a room and a session, in that order", async () => {
  const server = fakeServer();
  const opened = await openRoom({ book: alice, access: "public" }, server);
  assert.deepEqual(opened, { sessionId: "s1", bookId: "b1" });
  assert.deepEqual(server.calls.map(([what]) => what), ["book", "room", "session"]);
  assert.equal(server.calls[1][1], "Reading room");
  assert.equal(server.calls[2][1].roomId, "new-room");
  assert.equal(server.calls[2][1].bookTitle, alice.title);
});

test("a room that isn't in use is used again", async () => {
  const server = fakeServer({ rooms: [{ _id: "busy", liveSessionId: "x" }, { _id: "empty", liveSessionId: null }] });
  await openRoom({ book: alice, access: "public" }, server);
  assert.deepEqual(server.calls.map(([what]) => what), ["book", "session"]);
  assert.equal(server.calls[1][1].roomId, "empty");
});

test("with every room in use, the new one gets the next number", async () => {
  const server = fakeServer({ rooms: [{ _id: "a", liveSessionId: "x" }, { _id: "b", liveSessionId: "y" }] });
  await openRoom({ book: alice, access: "public" }, server);
  assert.deepEqual(server.calls[1], ["room", "Reading room 3"]);
});

test("the host's own book needs only its title", async () => {
  const server = fakeServer();
  const opened = await openRoom({ book: { title: "  My novel " }, access: "private" }, server);
  assert.equal(opened.bookId, undefined);
  const session = server.calls.at(-1)[1];
  assert.equal(session.bookTitle, "My novel");
  assert.equal(session.authorName, undefined);
  assert.equal(session.accessType, "private");
});

test("a passcode goes along only when the room asks for one", async () => {
  const server = fakeServer();
  await openRoom({ book: alice, access: "passcode", passcode: "ABC234" }, server);
  await openRoom({ book: alice, access: "public", passcode: "ABC234" }, server);
  const sessions = server.calls.filter(([what]) => what === "session").map(([, session]) => session.sessionPasscode);
  assert.deepEqual(sessions, ["ABC234", undefined]);
});

test("no room or session is made when the book's file can't be fetched", async () => {
  const server = fakeServer({ addFreeBook: async () => { throw new Error("offline"); } });
  await assert.rejects(openRoom({ book: alice, access: "public" }, server), /offline/);
  assert.deepEqual(server.calls, []);
});

test("every starter book has its own number and a cover", () => {
  assert.equal(new Set(STARTER_BOOKS.map((book) => book.gutenbergId)).size, STARTER_BOOKS.length);
  for (const book of STARTER_BOOKS) assert.ok(book.cloth >= 0 && book.cloth <= 5, book.title);
});
