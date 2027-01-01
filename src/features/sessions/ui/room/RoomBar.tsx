import { ArrowLeft, Armchair, Bookmark, BookOpen } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import styles from "@/components/table/room.module.css";

export type RoomSheetName = "words" | "book" | "room";

const SHEETS = [
  { name: "words", label: "Words", Icon: Bookmark },
  { name: "book", label: "Book", Icon: BookOpen },
  { name: "room", label: "Room", Icon: Armchair },
] as const;

/** Above the table: the way out, what is read, and the three sheets with everything else. */
export function RoomBar({
  title,
  subtitle,
  sheet,
  onSheet,
  children,
}: {
  title: string;
  subtitle?: string;
  sheet: RoomSheetName | null;
  onSheet: (sheet: RoomSheetName) => void;
  /** At the far end, such as the notifications. */
  children?: ReactNode;
}) {
  return (
    <header className={styles.bar}>
      <Link href="/dashboard" className={styles.tool}>
        <ArrowLeft aria-hidden="true" />
        <span>Dashboard</span>
      </Link>
      <div className={styles.title}>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      <div className={styles.tools}>
        {SHEETS.map(({ name, label, Icon }) => (
          <button
            key={name}
            type="button"
            className={styles.tool}
            aria-expanded={sheet === name}
            data-sheet-button={name}
            data-tour={name === "words" ? "session-words" : undefined}
            title={name === "room" ? "Room (Shift+Q)" : label}
            onClick={() => onSheet(name)}
          >
            <Icon aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
        {children}
      </div>
    </header>
  );
}
