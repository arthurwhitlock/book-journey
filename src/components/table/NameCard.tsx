import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";
import { handFor } from "./hand";
import styles from "./table.module.css";

/** The class that writes a name by hand. Give a hand and ink, or let the name choose. */
export function handClass(name: string, hand?: number, ink?: number) {
  const own = handFor(name);
  return cn(styles.name, styles[`hand${hand ?? own.hand}`], styles[`ink${ink ?? own.ink}`]);
}

/** A library card with someone's name on it. The lit one is whoever is reading. */
export function NameCard({
  as = "div",
  name,
  hand,
  ink,
  status,
  on = false,
  children,
  ...rest
}: {
  /** A button where a press on the card opens something. */
  as?: "div" | "button";
  name: string;
  hand?: number;
  ink?: number;
  status: string;
  on?: boolean;
  /** In place of the written name, such as a field to write it in. */
  children?: ReactNode;
} & Omit<ComponentProps<"button">, "name">) {
  const Tag = as as "button";
  return (
    <Tag {...rest} type={as === "button" ? "button" : undefined} className={styles.card} data-on={on}>
      {children ?? <span className={handClass(name, hand, ink)}>{name}</span>}
      <span className={styles.status}>
        <span>{status}</span>
        {on ? <Wave /> : null}
      </span>
    </Tag>
  );
}

function Wave() {
  return (
    <svg className={styles.wave} viewBox="0 0 34 14" aria-hidden="true">
      <path d="M1 7c2-8 4-8 5 0s3 8 5 0 3-5 5 0 3 9 5 0 3-6 5 0 3 4 6 0" />
    </svg>
  );
}
