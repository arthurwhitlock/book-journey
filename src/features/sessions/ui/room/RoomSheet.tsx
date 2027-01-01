"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef } from "react";

import styles from "@/components/table/room.module.css";

/** A sheet of paper laid beside the book, or from below on a phone. Escape or the cross puts it away. */
export function RoomSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const sheet = ref.current;
    sheet?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      // A menu or dialog opened from the sheet takes its own Escape first.
      if (event.key !== "Escape" || event.defaultPrevented) return;
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <aside ref={ref} tabIndex={-1} data-paper="" aria-labelledby={titleId} className={styles.sheet}>
      <div className={styles.sheetHead}>
        <h2 id={titleId}>{title}</h2>
        <button type="button" aria-label={`Close ${title}`} onClick={onClose}>
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
      {children}
    </aside>
  );
}
