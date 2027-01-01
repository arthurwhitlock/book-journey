import { cn } from "@/lib/utils";
import type { ComponentProps, CSSProperties, ReactNode } from "react";

import styles from "./table.module.css";

/** The wooden table, dim, with a second lit picture over it that shows where the light falls. */
export function TableScene({
  as: Tag = "section",
  className,
  light,
  children,
  ...rest
}: {
  as?: "section" | "main" | "header";
  className?: string;
  /** Where the light falls, from the left and from the top. */
  light?: readonly [string, string];
  children: ReactNode;
} & Omit<ComponentProps<"section">, "style">) {
  const style = light ? ({ "--lx": light[0], "--ly": light[1] } as CSSProperties) : undefined;
  return (
    <Tag {...rest} className={cn(styles.table, className)} style={style}>
      <div className={styles.dim} aria-hidden="true" />
      <div className={styles.lit} aria-hidden="true" />
      {children}
    </Tag>
  );
}
