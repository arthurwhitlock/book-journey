import { convexTest } from "./convexTest";
import schema from "../../../convex/schema";

// The real server functions, over a database that lives in this tab.
const modules = {
  "./_generated/api.js": () => import("../../../convex/_generated/api.js"),
  "./reading.ts": () => import("../../../convex/reading"),
  "./roomBook.ts": () => import("../../../convex/roomBook"),
  "./queue.ts": () => import("../../../convex/queue"),
  "./sessionWords.ts": () => import("../../../convex/sessionWords"),
  "./books.ts": () => import("../../../convex/books"),
};

type Any = any;
export type Who = "host" | "guest";

let tail: Promise<unknown> = Promise.resolve();
function inLine<T>(work: () => Promise<T>): Promise<T> {
  const next = tail.then(work, work);
  tail = next.catch(() => {});
  return next;
}

export async function startBackend() {
  (globalThis as Any).roomCheckTimeout = (work: () => Promise<void>, ms: number) =>
    setTimeout(() => void inLine(async () => work()).then(() => changed()), ms);
  const t: Any = (convexTest as Any)(schema, modules);
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((listener) => listener());
  const files = new Map<string, string>();
  const seen: Record<Who, Set<string>> = { host: new Set(), guest: new Set() };
  const calls: Record<Who, Set<string>> = { host: new Set(), guest: new Set() };

  const person = async (name: string) =>
    t.run(async (ctx: Any) => {
      const userId = await ctx.db.insert("users", { name, isAnonymous: true });
      const authId = await ctx.db.insert("authSessions", { userId, expirationTime: Date.now() + 1e9 });
      const profileId = await ctx.db.insert("profiles", {
        authUserId: userId, tokenIdentifier: `test|${userId}`, name, createdAt: 1, updatedAt: 1,
      });
      return { userId, authId, profileId };
    });
  const people: Record<Who, Any> = { host: await person("Host Hale"), guest: await person("Guest Gale") };
  const sessionId = await t.run(async (ctx: Any) => {
    const id = await ctx.db.insert("sessions", {
      bookTitle: "Room test", createdBy: people.host.profileId, createdAt: Date.now(), status: "active",
    });
    await ctx.db.insert("participants", { sessionId: id, userId: people.host.profileId, role: "host", joinedAt: 1 });
    await ctx.db.insert("participants", { sessionId: id, userId: people.guest.profileId, role: "reader", joinedAt: 2 });
    return id;
  });
  const as = (who: Who) =>
    t.withIdentity({
      subject: `${people[who].userId}|${people[who].authId}`, tokenIdentifier: `test|${people[who].userId}`, name: who,
    });

  const withFiles = (value: Any) => {
    const text = JSON.stringify(value ?? null).replace(
      /https:\/\/some-deployment\.convex\.cloud\/api\/storage\/([^"?]+)/g,
      (_, sha: string) => files.get(sha) ?? "missing:",
    );
    return JSON.parse(text);
  };
  const call = (kind: "query" | "mutation", who: Who, name: string, args: Any) =>
    inLine(async () => {
      try {
        const value = await as(who)[kind](name as Any, args);
        calls[who].add(name);
        if (who === "guest") {
          for (const mark of JSON.stringify(value ?? null).matchAll(/\[C\d+ P\d+\]|PDF page \d+/g)) seen.guest.add(mark[0]);
        }
        return { value: name.includes("UploadUrl") ? value : withFiles(value) };
      } catch (error) {
        return { error: String((error as Any)?.data ?? (error as Error)?.message ?? error) };
      }
    });

  return {
    sessionId, people, seen, calls,
    query: (who: Who, name: string, args: Any) => call("query", who, name, args),
    mutation: async (who: Who, name: string, args: Any) => {
      const result = await call("mutation", who, name, args);
      changed();
      return result;
    },
    upload: (data: ArrayBuffer, type: string) =>
      inLine(async () => {
        const blob = new Blob([new Uint8Array(data)], { type });
        const storageId = await t.run(async (ctx: Any) => {
          const id = await ctx.storage.store(blob);
          await ctx.db.patch(id, { contentType: type });
          const file = await ctx.db.system.get(id);
          files.set(file.sha256, URL.createObjectURL(blob));
          return id;
        });
        return { storageId };
      }),
    queue: () =>
      inLine(async () =>
        t.run(async (ctx: Any) => {
          const items = await ctx.db.query("queueItems").collect();
          return items.sort((a: Any, b: Any) => a.position - b.position).map((item: Any) => ({
            userId: item.userId,
            name: item.userId === people.host.profileId ? "Host Hale" : "Guest Gale",
            status: item.status, isSkipped: Boolean(item.isSkipped), position: item.position,
          }));
        }),
      ),
    line: async () => {
      await inLine(async () =>
        t.run(async (ctx: Any) => {
          for (const old of await ctx.db.query("queueItems").collect()) await ctx.db.delete(old._id);
          const order: Who[] = ["guest", "host", "guest", "host"];
          for (const [position, who] of order.slice(0, 2).entries()) {
            await ctx.db.insert("queueItems", { sessionId, userId: people[who].profileId, position, status: "waiting", joinedAt: position + 1 });
          }
        }),
      );
      changed();
    },
    leave: async () => {
      await inLine(async () =>
        t.run(async (ctx: Any) => {
          for (const row of await ctx.db.query("participants").collect()) if (row.role === "reader") await ctx.db.delete(row._id);
        }),
      );
      changed();
    },
    counts: () =>
      inLine(async () =>
        t.run(async (ctx: Any) => ({
          pieces: (await ctx.db.query("roomBookPieces").collect()).length,
          images: (await ctx.db.query("roomBookImages").collect()).length,
          window: await ctx.db.query("roomBookWindows").first(),
          passage: (await ctx.db.get(sessionId)).passage,
        })),
      ),
    onChange: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
export type Backend = Awaited<ReturnType<typeof startBackend>>;
