import type { CSSProperties } from "react";

import cover0 from "./img/cover0.webp";
import cover1 from "./img/cover1.webp";
import cover2 from "./img/cover2.webp";
import cover3 from "./img/cover3.webp";
import cover4 from "./img/cover4.webp";
import cover5 from "./img/cover5.webp";
import { cn } from "@/lib/utils";
import styles from "./table.module.css";

const COVERS = [cover0, cover1, cover2, cover3, cover4, cover5];
/** The ochre cloth is too light for gold letters. */
const PALE = 3;

export const coverStyle = (cloth: number): CSSProperties => ({ backgroundImage: `url(${COVERS[cloth]!.src})` });
export const coverClass = (cloth: number) => cn(styles.cover, cloth === PALE && styles.pale);

/** A cloth cover for a book whose own cover isn't known: the same title always gets the same cloth. */
export function clothFor(title: string) {
  let sum = 0;
  for (const char of title) sum = (sum * 31 + char.codePointAt(0)!) >>> 0;
  return sum % COVERS.length;
}

export function CoverText({ title, author }: { title: string; author?: string }) {
  return (
    <span className={styles.coverText}>
      {title}
      {author ? <small>{author}</small> : <small />}
    </span>
  );
}
