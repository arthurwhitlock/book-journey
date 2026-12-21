import Link from "next/link";
import type { ReactNode } from "react";

/** The shared frame of the policy pages: back link, title, date and the footer links. */
export function LegalPage({
  title,
  updated,
  children,
}: {
  title: string;
  updated?: string;
  children: ReactNode;
}) {
  return (
    <div className="relative min-h-screen overflow-hidden text-foreground">
      <main className="relative z-10 mx-auto w-full max-w-2xl px-4 py-10 sm:px-6 sm:py-14">
        <Link
          href="/"
          className="mb-6 inline-flex text-sm text-slate-600 underline underline-offset-4 hover:text-slate-800 dark:text-white/70 dark:hover:text-white/70"
        >
          &larr; Back to home
        </Link>

        <div className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <h1 className="mb-2 font-display text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {title}
          </h1>
          {updated ? (
            <p className="mb-8 text-sm text-slate-600 dark:text-white/70">Last updated: {updated}</p>
          ) : (
            <div className="mb-8" />
          )}

          <div className="space-y-8 text-sm leading-relaxed text-slate-700 dark:text-white/70">{children}</div>

          <div className="mt-12 border-t border-border pt-6 text-xs text-slate-600 dark:text-white/50">
            <LegalLinks />
          </div>
        </div>
      </main>
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

const LINKS = [
  { href: "/pricing", label: "Pricing" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/refunds", label: "Refund Policy" },
  { href: "/privacy", label: "Privacy Policy" },
];

/** Links to the pricing and policy pages, for footers. */
export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Policies" className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
      {LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

export const legalLinkClass =
  "underline underline-offset-4 hover:text-slate-700 dark:hover:text-white/60";
