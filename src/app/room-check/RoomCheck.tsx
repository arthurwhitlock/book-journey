"use client";

import { ConvexProvider, type ConvexReactClient } from "convex/react";
import { getFunctionName } from "convex/server";
import { Component, type ReactNode, useEffect, useMemo, useState } from "react";

import { SessionReader } from "@/features/reader/ui/SessionReader";
import type { Backend, Who } from "./backend";

type Any = any;

export function RoomCheck() {
  const who = new URLSearchParams(location.search).get("as") as Who | null;
  return who ? <Side who={who} /> : <Both />;
}

function Both() {
  const [backend, setBackend] = useState<Backend | null>(null);
  const [note, setNote] = useState("starting");
  useEffect(() => {
    void import("./backend").then((m) => m.startBackend()).then((made) => {
      (window as Any).roomCheck = made;
      setBackend(made);
      setNote("ready");
    }, (error) => setNote(String(error?.stack ?? error)));
  }, []);
  const report = async () => {
    if (!backend) return;
    setNote(JSON.stringify({ ...(await backend.counts()), guestGot: [...backend.seen.guest], guestCalls: [...backend.calls.guest] }));
  };
  return (
    <div style={{ padding: 8 }}>
      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={() => void backend?.line()}>Line up</button>
        <button onClick={() => void backend?.leave()}>Guest leaves</button>
        <button onClick={() => void report()}>Report</button>
      </div>
      <pre id="note" style={{ whiteSpace: "pre-wrap", fontSize: 11 }}>{note}</pre>
      {backend ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <iframe title="Host side" src="/room-check?as=host" style={{ width: "100%", height: 860 }} />
          <iframe title="Guest side" src="/room-check?as=guest" style={{ width: "100%", height: 860 }} />
        </div>
      ) : null}
    </div>
  );
}

/** Gives the reader a file the way its own file chooser does, without one. */
async function openTestBook(name: string) {
  const data = await (await fetch(`/room-check/${name}`)).blob();
  const files = new DataTransfer();
  files.items.add(new File([data], name, { type: name.endsWith("pdf") ? "application/pdf" : "application/epub+zip" }));
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  input.files = files.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

class ShowError extends Component<{ children: ReactNode }, { error: Error | null; where: string }> {
  state = { error: null as Error | null, where: "" };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(_: Error, info: { componentStack?: string | null }) {
    this.setState({ where: info.componentStack ?? "" });
  }
  render() {
    const { error, where } = this.state;
    return error ? <pre style={{ whiteSpace: "pre-wrap" }}>{`CRASH ${error.stack}\n${where.slice(0, 1500)}`}</pre> : this.props.children;
  }
}

function fakeClient(backend: Backend, who: Who) {
  const cache = new Map<string, { value: Any; listeners: Set<() => void>; loaded: boolean; name: string; args: Any }>();
  const load = async (entry: Any) => {
    const result = (await backend.query(who, entry.name, entry.args)) as Any;
    if (result.error) console.error(entry.name, result.error);
    const before = JSON.stringify(entry.value);
    entry.value = result.error ? null : result.value;
    if (!entry.loaded || before !== JSON.stringify(entry.value)) {
      entry.loaded = true;
      entry.listeners.forEach((listener: () => void) => listener());
    }
  };
  backend.onChange(() => cache.forEach((entry) => entry.listeners.size > 0 && void load(entry)));
  const upload = window.fetch.bind(window);
  window.fetch = async (input: Any, init?: Any) => {
    if (typeof input === "string" && input.startsWith("https://some-deployment.convex.cloud/")) {
      const blob = init.body as Blob;
      return new Response(JSON.stringify(await backend.upload(await blob.arrayBuffer(), blob.type)));
    }
    return upload(input, init);
  };
  return {
    watchQuery(ref: Any, args: Any) {
      const name = getFunctionName(ref);
      const key = `${name}:${JSON.stringify(args)}`;
      let entry = cache.get(key);
      if (!entry) cache.set(key, (entry = { value: undefined, listeners: new Set(), loaded: false, name, args }));
      const own = entry;
      return {
        onUpdate(listener: () => void) {
          own.listeners.add(listener);
          void load(own);
          return () => void own.listeners.delete(listener);
        },
        localQueryResult: () => own.value,
        journal: () => undefined,
      };
    },
    async mutation(ref: Any, args: Any) {
      const result = (await backend.mutation(who, getFunctionName(ref), args)) as Any;
      if (result.error) throw new Error(`Uncaught Error: ${result.error}`);
      return result.value;
    },
    async query(ref: Any, args: Any) {
      const result = (await backend.query(who, getFunctionName(ref), args)) as Any;
      if (result.error) throw new Error(result.error);
      return result.value;
    },
  } as unknown as ConvexReactClient;
}

function Side({ who }: { who: Who }) {
  const backend = (window.parent as Any).roomCheck as Backend;
  const client = useMemo(() => fakeClient(backend, who), [backend, who]);
  const [queue, setQueue] = useState<Any[]>([]);
  useEffect(() => {
    const load = () => void backend.queue().then(setQueue);
    load();
    return backend.onChange(load);
  }, [backend]);
  // The two sides share this browser's storage; on the guest's own device the book isn't there.
  useMemo(() => {
    if (who === "guest") Object.defineProperty(window, "indexedDB", { value: undefined, configurable: true });
  }, [who]);
  return (
    <ConvexProvider client={client}>
      <p style={{ padding: 4 }}>
        {who} <button onClick={() => void openTestBook("room-test.epub")}>Test EPUB</button>{" "}
        <button onClick={() => void openTestBook("room-test.pdf")}>Test PDF</button>
      </p>
      <ShowError>
      <div style={{ height: 800 }}>
      <SessionReader
        className="h-full"
        sessionId={backend.sessionId}
        viewerUserId={backend.people[who].profileId}
        isHostOrMod={who === "host"}
        isParticipant
        isSessionEnded={false}
        queue={queue}
      />
      </div>
      </ShowError>
    </ConvexProvider>
  );
}
