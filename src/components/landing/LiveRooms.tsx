"use client";

import { useQuery } from "convex/react";
import Link from "next/link";

import { clothFor, coverStyle } from "@/components/table/BookCover";
import styles from "@/components/table/table.module.css";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import { api } from "../../../convex/_generated/api";

/** Rooms that are reading right now. Nothing at all while there are none. */
export function LiveRooms() {
  const sessions = useQuery(api.sessions.listPublicSessionsServer);
  if (!sessions || sessions.length === 0) return null;

  return (
    <section aria-labelledby="live-title" className={styles.live}>
      <div className={styles.wrap}>
        <div className={styles.liveHead}>
          <h2 id="live-title">Reading right now</h2>
          <span>
            {sessions.length} {sessions.length === 1 ? "room" : "rooms"} open
          </span>
        </div>
        <ul className={styles.liveList}>
          {sessions.slice(0, 6).map((session) => (
            <li key={session.id}>
              <Link href={buildSessionPathFromSessionId(session.id)} className={styles.liveRoom}>
                <span
                  aria-hidden="true"
                  className={styles.liveCover}
                  style={
                    session.bookCoverUrl
                      ? { backgroundImage: `url(${JSON.stringify(session.bookCoverUrl)})` }
                      : coverStyle(clothFor(session.bookTitle))
                  }
                />
                <span className="flex flex-1 flex-col">
                  <b>{session.title ?? session.bookTitle}</b>
                  {session.authorName ? (
                    <small>by {session.authorName}</small>
                  ) : session.title ? (
                    <small>{session.bookTitle}</small>
                  ) : null}
                  <span className={styles.liveWho}>
                    {session.memberCount} with {session.hostName}
                    {session.isPasscodeProtected ? ", needs a passcode" : null}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
