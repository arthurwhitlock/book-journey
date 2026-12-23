"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { afterSessionText, type StreakAfterSession } from "../lib/streakText";

/** Shown above an ended session: what it did to your reading streak in this group. */
export function SessionStreakNote({ sessionId }: { sessionId: Id<"sessions"> }) {
  const { isAuthenticated } = useConvexAuth();
  const after = useQuery(api.streaks.getStreakAfterSessionServer, isAuthenticated ? { sessionId } : "skip");
  const [closed, setClosed] = useState(false);
  if (!after || closed) return null;
  return <StreakNote after={after} onClose={() => setClosed(true)} />;
}

export function StreakNote({ after, onClose }: { after: StreakAfterSession; onClose: () => void }) {
  const { title, lines } = afterSessionText(after);
  return (
    <section
      aria-label="Your reading streak"
      className="flex shrink-0 items-start gap-3 rounded-md border border-border bg-card/92 px-4 py-3 shadow-sm animate-in fade-in slide-in-from-top-2 duration-300"
    >
      {after.count >= 2 ? (
        <span aria-hidden="true" className="text-2xl leading-none">
          🔥
        </span>
      ) : null}
      <div className="min-w-0 flex-1" role="status">
        <p className="font-display text-lg leading-tight font-medium text-foreground">{title}</p>
        <p className="mt-1.5 text-sm text-muted-foreground">{lines.join(" ")}</p>
      </div>
      <p className="shrink-0 text-right text-xs leading-5 text-muted-foreground tabular-nums">
        Best {after.best}
        {after.shields > 0 ? (
          <span className="block">
            <span aria-hidden="true">🛡️ </span>
            {after.shields} {after.shields === 1 ? "shield" : "shields"}
          </span>
        ) : null}
      </p>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="-mr-2 shrink-0 text-muted-foreground"
        onClick={onClose}
        aria-label="Close the streak note"
      >
        <X className="size-4" />
      </Button>
    </section>
  );
}
