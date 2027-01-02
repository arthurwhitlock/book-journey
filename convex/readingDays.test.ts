/// <reference types="vite/client" />
import { convexTest, type TestConvex } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

/*
 * The pages read on a day, which fill in a to-do in Aura.
 */

const modules = import.meta.glob("./**/*.*s");
const SECRET = "test-secret";
const TODAY = "2027-01-02";
let t: TestConvex<typeof schema>;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(`${TODAY}T12:00:00Z`) });
  vi.stubEnv("AURA_BOT_SECRET", SECRET);
  t = convexTest(schema, modules);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Someone signed in with [provider] who has one book. */
async function reader(provider: "aura" | "discord", accountId: string) {
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { name: accountId });
    const sessionId = await ctx.db.insert("authSessions", { userId, expirationTime: Date.now() + 1e9 });
    await ctx.db.insert("authAccounts", { userId, provider, providerAccountId: accountId });
    const ownerId = await ctx.db.insert("profiles", {
      authUserId: userId,
      tokenIdentifier: `test|${userId}`,
      name: accountId,
      createdAt: 1,
      updatedAt: 1,
    });
    const bookId = await ctx.db.insert("books", { ownerId, key: "emma|", title: "Emma", createdAt: 1, updatedAt: 1 });
    return { userId, sessionId, bookId };
  });
  return {
    bookId: ids.bookId as Id<"books">,
    as: t.withIdentity({ subject: `${ids.userId}|${ids.sessionId}`, tokenIdentifier: `test|${ids.userId}` }),
  };
}

async function pagesOf(auraUserId: unknown, { from = "2027-01-01", secret = SECRET } = {}) {
  const response = await t.fetch("/aura/pages", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify({ auraUserId, from }),
  });
  return { status: response.status, body: response.ok ? await response.json() : null };
}

const kept = () => t.run((ctx) => ctx.db.query("readingDays").collect());

describe("the pages Aura reads", () => {
  test("add up through a day, and a correction takes one away", async () => {
    const { as, bookId } = await reader("aura", "uid-1");
    await as.mutation(api.readingDays.addPagesServer, { bookId, day: TODAY, by: 4 });
    await as.mutation(api.readingDays.addPagesServer, { bookId, day: TODAY, by: 7 });
    await as.mutation(api.readingDays.addPagesServer, { bookId, day: TODAY, by: -1 });
    expect((await pagesOf("uid-1")).body).toEqual({
      connected: true,
      days: [{ book: bookId, day: TODAY, pages: 10 }],
    });
    expect((await pagesOf("uid-1", { from: "2027-01-03" })).body.days).toEqual([]);
  });

  test("need the secret, an account id and a date", async () => {
    expect((await pagesOf("uid-1", { secret: "wrong" })).status).toBe(401);
    expect((await pagesOf("")).status).toBe(400);
    expect((await pagesOf("uid-1", { from: "yesterday" })).status).toBe(400);
  });

  test("are only kept for someone who connected Aura", async () => {
    const { as, bookId } = await reader("discord", "d-1");
    expect(await as.query(api.readingDays.goesToAuraServer, {})).toBe(false);
    await as.mutation(api.readingDays.addPagesServer, { bookId, day: TODAY, by: 4 });
    expect(await kept()).toEqual([]);
    expect((await pagesOf("d-1")).body).toEqual({ connected: false, days: [] });
  });

  test("can't be written for another person's book, another week or as a made-up number", async () => {
    const own = await reader("aura", "uid-1");
    const other = await reader("aura", "uid-2");
    const add = (bookId: Id<"books">, day: string, by: number) =>
      own.as.mutation(api.readingDays.addPagesServer, { bookId, day, by });
    await expect(add(other.bookId, TODAY, 4)).rejects.toThrow();
    await expect(add(own.bookId, "2026-12-20", 4)).rejects.toThrow();
    await expect(add(own.bookId, TODAY, 0.5)).rejects.toThrow();
    await expect(add(own.bookId, TODAY, 1e9)).rejects.toThrow();
    expect(await kept()).toEqual([]);
  });

  test("go after a week, and with the book", async () => {
    const { as, bookId } = await reader("aura", "uid-1");
    await as.mutation(api.readingDays.addPagesServer, { bookId, day: TODAY, by: 4 });
    vi.setSystemTime(new Date("2027-01-09T12:00:00Z"));
    await t.mutation(internal.readingDays.cleanupInternal, {});
    expect(await kept()).toHaveLength(1);
    vi.setSystemTime(new Date("2027-01-10T12:00:00Z"));
    await t.mutation(internal.readingDays.cleanupInternal, {});
    expect(await kept()).toEqual([]);

    await as.mutation(api.readingDays.addPagesServer, { bookId, day: "2027-01-10", by: 2 });
    await as.mutation(api.books.removeBookServer, { title: "Emma" });
    expect(await kept()).toEqual([]);
  });
});
