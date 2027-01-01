/// <reference types="vite/client" />
import { convexTest, type TestConvex } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

/*
 * Books for the Aura app, and connecting Aura to an account that is already here.
 */

const modules = import.meta.glob("./**/*.*s");
const SECRET = "test-secret";
let t: TestConvex<typeof schema>;

beforeEach(() => {
  vi.stubEnv("AURA_BOT_SECRET", SECRET);
  vi.stubEnv("SITE_URL", "https://bookreading.space");
  t = convexTest(schema, modules);
});
afterEach(() => vi.unstubAllEnvs());

/** Someone who signs in with [provider]; without a profile until they use the site. */
async function person(provider: "aura" | "discord", accountId: string, { profile = true } = {}) {
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: accountId });
    const sessionId = await ctx.db.insert("authSessions", { userId, expirationTime: Date.now() + 1e9 });
    await ctx.db.insert("authAccounts", { userId, provider, providerAccountId: accountId });
    const profileId = profile
      ? await ctx.db.insert("profiles", {
          authUserId: userId,
          tokenIdentifier: `test|${userId}`,
          name: accountId,
          createdAt: 1,
          updatedAt: 1,
        })
      : null;
    return { userId, sessionId, profileId };
  });
  return {
    profileId: ids.profileId as Id<"profiles">,
    as: t.withIdentity({ subject: `${ids.userId}|${ids.sessionId}`, tokenIdentifier: `test|${ids.userId}` }),
  };
}

async function shelfOf(auraUserId: unknown, secret = SECRET) {
  const response = await t.fetch("/aura/shelf", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ auraUserId }),
  });
  return { status: response.status, body: response.ok ? await response.json() : null };
}

describe("the shelf Aura reads", () => {
  test("needs the secret and an account id", async () => {
    expect((await shelfOf("uid-1", "wrong")).status).toBe(401);
    expect((await shelfOf("")).status).toBe(400);
    expect((await shelfOf(7)).status).toBe(400);
  });

  test("says when nobody connected that Aura account", async () => {
    await person("discord", "uid-1");
    expect((await shelfOf("uid-1")).body).toEqual({ connected: false, books: [] });
  });

  test("is connected and empty before the first book", async () => {
    await person("aura", "uid-1", { profile: false });
    expect((await shelfOf("uid-1")).body).toEqual({ connected: true, books: [] });
  });

  test("lists the person's own books, without the ones taken off", async () => {
    const reader = await person("aura", "uid-1");
    const other = await person("aura", "uid-2");
    const dune = await reader.as.mutation(api.books.addBookServer, {
      title: "Dune",
      authorName: "Frank Herbert",
      coverUrl: "https://covers.example/dune.jpg",
    });
    await reader.as.mutation(api.books.addBookServer, { title: "Given up" });
    await reader.as.mutation(api.books.removeBookServer, { title: "Given up" });
    await other.as.mutation(api.books.addBookServer, { title: "Not mine" });
    await t.run((ctx) =>
      ctx.db.insert("sessions", {
        bookTitle: "Emma",
        authorName: "Jane Austen",
        createdBy: reader.profileId,
        createdAt: 5,
        status: "ended",
      }),
    );

    expect((await shelfOf("uid-1")).body).toEqual({
      connected: true,
      books: [
        {
          title: "Dune",
          author: "Frank Herbert",
          cover: "https://covers.example/dune.jpg",
          url: `https://bookreading.space/read?book=${dune}`,
        },
        { title: "Emma", author: "Jane Austen", url: "https://bookreading.space/dashboard" },
      ],
    });
  });
});

describe("connecting Aura to a Discord account", () => {
  async function connect(from: Awaited<ReturnType<typeof person>>, to: Awaited<ReturnType<typeof person>>) {
    const link = await from.as.mutation(api.guestLink.startGuestLink, { provider: "aura" });
    return to.as.mutation(api.guestLink.completeGuestLink, { token: link!.token });
  }

  test("keeps its books, and both sign-ins open it", async () => {
    const discord = await person("discord", "123456789012345678");
    await discord.as.mutation(api.books.addBookServer, { title: "Dune" });
    const aura = await person("aura", "uid-1", { profile: false });

    expect(await connect(discord, aura)).toEqual({ status: "linked_account", provider: "aura" });
    expect((await shelfOf("uid-1")).body.books).toHaveLength(1);
    const me = await aura.as.query(api.users.getCurrentUser, {});
    expect(me?._id).toBe(discord.profileId);
    expect(me?.signInMethods).toEqual(["aura", "discord"]);
  });

  test("replaces an Aura profile nobody used, however old", async () => {
    const discord = await person("discord", "123456789012345678");
    await discord.as.mutation(api.books.addBookServer, { title: "Dune" });
    const aura = await person("aura", "uid-1");

    expect(await connect(discord, aura)).toEqual({ status: "linked_account", provider: "aura" });
    expect(await t.run((ctx) => ctx.db.get(aura.profileId))).toBeNull();
  });

  test.each([
    ["a book", (ctx: Aura) => ctx.as.mutation(api.books.addBookServer, { title: "Emma" })],
    ["a room", (ctx: Aura) => ctx.as.mutation(api.rooms.createRoomServer, { name: "Evenings" })],
    ["a name of its own", (ctx: Aura) => ctx.as.mutation(api.users.updateProfile, { displayName: "Reader" })],
  ])("leaves both alone when the Aura profile has %s", async (_, use) => {
    const discord = await person("discord", "123456789012345678");
    await discord.as.mutation(api.books.addBookServer, { title: "Dune" });
    const aura = await person("aura", "uid-1");
    await use(aura);

    expect(await connect(discord, aura)).toEqual({ status: "aura_account_in_use" });
    expect((await discord.as.query(api.books.listMyBooksServer, {})).map((book) => book.title)).toEqual(["Dune"]);
  });

  test("the account that asked can't finish it alone", async () => {
    const discord = await person("discord", "123456789012345678");
    expect(await connect(discord, discord)).toEqual({ status: "still_guest" });
  });

  test("a Discord sign-in doesn't finish a link made for Aura", async () => {
    const discord = await person("discord", "123456789012345678");
    const another = await person("discord", "223456789012345678");
    expect(await connect(discord, another)).toEqual({ status: "still_guest" });
  });
});

test("connecting Discord works as before, also for a request made before Aura could be connected", async () => {
  const aura = await person("aura", "uid-1");
  await aura.as.mutation(api.books.addBookServer, { title: "Dune" });
  const link = await aura.as.mutation(api.guestLink.startGuestLink, {});
  await t.run(async (ctx) => {
    const request = await ctx.db.query("guestLinkRequests").first();
    await ctx.db.patch(request!._id, { provider: undefined });
  });
  const old = await person("discord", "123456789012345678");
  expect(await old.as.mutation(api.guestLink.completeGuestLink, { token: link!.token })).toEqual({
    status: "discord_account_in_use",
  });

  const again = await aura.as.mutation(api.guestLink.startGuestLink, {});
  const fresh = await person("discord", "223456789012345678", { profile: false });
  expect(await fresh.as.mutation(api.guestLink.completeGuestLink, { token: again!.token })).toEqual({
    status: "linked_account",
    provider: "discord",
  });
  expect((await shelfOf("uid-1")).body.books).toHaveLength(1);
});

type Aura = Awaited<ReturnType<typeof person>>;
