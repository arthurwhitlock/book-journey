"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";

import styles from "@/components/table/table.module.css";
import { cn } from "@/lib/utils";
import { useVisitor } from "./useVisitor";

export function HomeTopBar() {
  const { isSignedIn } = useVisitor();

  return (
    <div className={styles.top}>
      <Logo />
      <nav aria-label="Site">
        {/* On phones these two stay in the footer, so Pricing and Sign in fit here. */}
        <Link href="/books" className={cn(styles.navLink, styles.wide)}>
          Free books
        </Link>
        <Link href="/read" className={cn(styles.navLink, styles.wide)}>
          Reader
        </Link>
        <Link href="/pricing" className={styles.navLink}>
          Pricing
        </Link>
        <Link href={isSignedIn ? "/dashboard" : "/auth"} className={styles.navLink}>
          {isSignedIn ? "Your shelves" : "Sign in"}
        </Link>
        <LightSwitch />
      </nav>
    </div>
  );
}

export function Logo() {
  return (
    <p className={styles.logo}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/bookjourney-icon.svg" alt="" width={30} height={30} />
      BookJourney
    </p>
  );
}

/** Lamp or daylight: the site's dark and light theme. */
function LightSwitch() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button
      type="button"
      aria-label="Switch between dark and light"
      className={styles.navLink}
      onClick={() => setTheme(resolvedTheme === "light" ? "dark" : "light")}
    >
      <Sun className="hidden size-[1.15rem] dark:block" aria-hidden="true" />
      <Moon className="block size-[1.15rem] dark:hidden" aria-hidden="true" />
    </button>
  );
}
