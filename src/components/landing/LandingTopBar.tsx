"use client";

import Link from "next/link";

import { ThemePicker } from "@/components/background/ThemePicker";
import { ThemeToggle } from "@/features/dashboard/ui/ThemeToggle";

const LINKS = [
  { href: "/books", label: "Free books" },
  { href: "/read", label: "Reader" },
  { href: "/pricing", label: "Pricing" },
];

export function LandingTopBar() {
  return (
    <header className="bj-paper bj-paper-bar bj-drop flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 sm:px-4">
      <p className="flex items-center gap-2 font-display text-lg font-medium tracking-tight">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/bookjourney-icon.svg" alt="" aria-hidden="true" width={28} height={28} className="size-7" />
        BookJourney
      </p>
      <div className="flex items-center gap-0.5">
        <nav aria-label="Site" className="hidden items-center gap-0.5 sm:flex">
          <SiteLinks />
        </nav>
        <span className="bj-bar-rule hidden sm:block" aria-hidden="true" />
        <ThemePicker />
        <ThemeToggle />
      </div>
      {/* On phones the links get their own row, so none of them has to hide. */}
      <nav aria-label="Site" className="-mx-1 flex w-full items-center sm:hidden">
        <SiteLinks />
      </nav>
    </header>
  );
}

function SiteLinks() {
  return LINKS.map((link) => (
    <Link key={link.href} href={link.href} className="bj-tool inline-flex h-9 items-center px-3 text-sm whitespace-nowrap">
      {link.label}
    </Link>
  ));
}
