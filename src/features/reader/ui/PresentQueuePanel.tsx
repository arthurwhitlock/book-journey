"use client";

import { BookOpen } from "lucide-react";

import { cn } from "@/lib/utils";

export type PresentQueueEntry = {
  userId: string;
  name: string;
  status: "waiting" | "reading" | "done";
  isSkipped?: boolean;
  isAway?: boolean;
  position: number;
};

/**
 * The turn queue in screen share view: who reads now, then everyone after them in
 * turn order. Read-only, sized for a shared screen; the host moves turns from the
 * bar above the page.
 */
export function PresentQueuePanel({
  queue,
  viewerUserId,
}: {
  queue: PresentQueueEntry[];
  viewerUserId?: string | null;
}) {
  const current = queue.find((item) => item.status === "reading") ?? null;
  const waiting = queue
    .filter((item) => item.status === "waiting" && !item.isAway)
    .sort((a, b) => a.position - b.position);
  // Turn order starts after the reader now and wraps to the top of the list.
  const afterCurrent = current ? waiting.filter((item) => item.position > current.position) : waiting;
  const beforeCurrent = current ? waiting.filter((item) => item.position < current.position) : [];
  const upNext = [...afterCurrent, ...beforeCurrent];
  const active = upNext.filter((item) => !item.isSkipped);
  const skipped = upNext.filter((item) => item.isSkipped);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto overscroll-contain p-4">
      <section aria-label="Reading now">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide opacity-70">Reading now</p>
        {current ? (
          <p className="flex items-center gap-2 rounded-md bg-[#ffd24a] px-3 py-2.5 text-lg font-bold text-black">
            <BookOpen className="size-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">{current.name}</span>
            {current.userId === viewerUserId ? (
              <span className="ml-auto shrink-0 text-xs font-semibold uppercase">You</span>
            ) : null}
          </p>
        ) : (
          <p className="rounded-md border border-current/20 px-3 py-2.5 text-base opacity-80">No one is reading yet</p>
        )}
      </section>

      <section aria-label="Up next" className="min-h-0">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide opacity-70">
          Up next{active.length > 0 ? ` · ${active.length}` : ""}
        </p>
        {active.length === 0 ? (
          <p className="text-base opacity-70">No one is waiting.</p>
        ) : (
          <ol className="space-y-1.5">
            {active.map((item, index) => (
              <li
                key={item.userId}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-base",
                  index === 0 ? "bg-current/15 font-semibold" : "bg-current/5",
                )}
              >
                <span className="w-6 shrink-0 text-right tabular-nums opacity-70">{index + 1}</span>
                <span className="min-w-0 truncate">{item.name}</span>
                {item.userId === viewerUserId ? (
                  <span className="ml-auto shrink-0 text-xs font-semibold uppercase opacity-80">You</span>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>

      {skipped.length > 0 ? (
        <section aria-label="Skipped">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide opacity-70">Skipped</p>
          <ul className="space-y-1">
            {skipped.map((item) => (
              <li key={item.userId} className="truncate px-3 text-sm opacity-60">
                {item.name}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
