"use client";

import { useQuery } from "convex/react";
import { ArrowRight, BookOpen, Lock, Users } from "lucide-react";
import Link from "next/link";

import { Card } from "@/components/ui/card";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import { api } from "../../../convex/_generated/api";

/** Rooms that are reading right now. Nothing at all while there are none. */
export function LiveSessionsSection() {
  const sessions = useQuery(api.sessions.listPublicSessionsServer);

  if (!sessions || sessions.length === 0) return null;

  return (
    <section aria-labelledby="live-title" className="mt-16 sm:mt-24">
      <h2 id="live-title" className="flex items-baseline gap-3 font-display text-3xl font-medium tracking-tight sm:text-4xl">
        Reading right now
        <span className="font-sans text-sm font-normal tracking-normal text-muted-foreground tabular-nums">
          {sessions.length} {sessions.length === 1 ? "room" : "rooms"} open
        </span>
      </h2>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sessions.slice(0, 6).map((session) => (
          <li key={session.id}>
            <Link href={buildSessionPathFromSessionId(session.id)} className="group block h-full rounded-md">
              <Card className="h-full flex-row gap-4 bg-card/95 p-4 transition-colors group-hover:border-foreground/30">
                <span
                  aria-hidden="true"
                  className="flex h-28 w-19 shrink-0 items-center justify-center rounded-[3px] border border-border bg-muted bg-cover bg-center text-muted-foreground"
                  style={session.bookCoverUrl ? { backgroundImage: `url(${JSON.stringify(session.bookCoverUrl)})` } : undefined}
                >
                  {session.bookCoverUrl ? null : <BookOpen className="size-5" />}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="line-clamp-2 font-display text-lg leading-tight font-medium text-foreground">
                    {session.title ?? session.bookTitle}
                  </span>
                  <span className="mt-1 line-clamp-1 text-sm text-muted-foreground">
                    {session.authorName ? `by ${session.authorName}` : session.bookTitle}
                  </span>
                  <span className="mt-auto flex items-center gap-3 pt-3 text-xs text-muted-foreground">
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <Users className="size-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {session.memberCount} with {session.hostName}
                      </span>
                    </span>
                    {session.isPasscodeProtected ? (
                      <Lock className="size-3.5 shrink-0" aria-label="Needs a passcode" />
                    ) : null}
                    <span className="ml-auto inline-flex shrink-0 items-center gap-1 font-medium text-foreground">
                      Join
                      <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </span>
                  </span>
                </span>
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
