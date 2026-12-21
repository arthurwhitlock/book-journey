"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { PLUS_MONTHLY_PRICE, PLUS_YEARLY_PRICE } from "@/lib/legal";

const FREE = [
  "Host and join live reading sessions",
  "The reading queue, on the site and in Discord",
  "4 reading rooms and reading streaks with up to 2 shields",
  "Your bookshelf and the reader",
];

const PLUS = [
  "Everything in Free",
  "Read aloud: words you read out loud are marked as you go, with pages and time saved",
  "4 more rooms to customize your library: Midnight, Rosewood, Sage and Ember",
  "Session looks: the room everyone in your session sees, and the color of its Discord message",
  "Up to 4 streak shields instead of 2",
  "A ✦ Plus mark next to your name in the queue",
  "The same ✦ mark in the Discord queue message",
];

function priceNumber(price: string) {
  return Number(price.replace(/[^0-9.]/g, ""));
}

const monthly = priceNumber(PLUS_MONTHLY_PRICE);
const yearly = priceNumber(PLUS_YEARLY_PRICE);
const yearlyPerMonth = `$${(yearly / 12).toFixed(2)}`;
const yearlySaving = Math.round((1 - yearly / (monthly * 12)) * 100);

function Feature({ children }: { children: string }) {
  return (
    <li className="flex gap-2">
      <Check className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

/** Free and Plus side by side, with a monthly or yearly switch for Plus. */
export function PlanCards() {
  const [period, setPeriod] = useState<"monthly" | "yearly">("yearly");

  return (
    <section id="plans" className="scroll-mt-8 space-y-5">
      <div className="flex flex-col items-center gap-3 text-center">
        <h2 className="font-display text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">
          Plans
        </h2>
        <div
          role="radiogroup"
          aria-label="Billing period"
          className="inline-flex rounded-full border border-border bg-card p-1 text-sm shadow-sm"
        >
          {(["monthly", "yearly"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={period === value}
              onClick={() => setPeriod(value)}
              className={`rounded-full px-4 py-1.5 font-medium transition-colors ${
                period === value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {value === "monthly" ? "Monthly" : `Yearly · save ${yearlySaving}%`}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex flex-col rounded-2xl border border-border bg-card p-6 shadow-sm">
          <p className="text-lg font-semibold text-slate-900 dark:text-white">Free</p>
          <p className="mt-3 flex items-baseline gap-1">
            <span className="font-display text-4xl font-bold text-slate-900 dark:text-white">$0</span>
            <span className="text-sm text-muted-foreground">forever</span>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">Everything you need to read together.</p>
          <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-700 dark:text-white/75">
            {FREE.map((item) => (
              <Feature key={item}>{item}</Feature>
            ))}
          </ul>
          <Button asChild variant="outline" className="mt-6">
            <Link href="/auth">Start reading</Link>
          </Button>
        </div>

        <div className="relative flex flex-col rounded-2xl border-2 border-violet-500/60 bg-card p-6 shadow-md">
          <span className="absolute -top-3 right-6 rounded-full bg-violet-600 px-3 py-0.5 text-xs font-semibold text-white">
            ✦ Plus
          </span>
          <p className="text-lg font-semibold text-slate-900 dark:text-white">Book Journey Plus</p>
          <p className="mt-3 flex items-baseline gap-1">
            <span className="font-display text-4xl font-bold text-slate-900 dark:text-white">
              {period === "monthly" ? PLUS_MONTHLY_PRICE : PLUS_YEARLY_PRICE}
            </span>
            <span className="text-sm text-muted-foreground">{period === "monthly" ? "a month" : "a year"}</span>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {period === "monthly"
              ? "Billed every month. Cancel any time."
              : `That's ${yearlyPerMonth} a month, billed once a year.`}
          </p>
          <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-700 dark:text-white/75">
            {PLUS.map((item) => (
              <Feature key={item}>{item}</Feature>
            ))}
          </ul>
          <Button asChild className="mt-6">
            <Link href="/plus">Get Plus</Link>
          </Button>
        </div>
      </div>
      <p className="text-center text-xs text-muted-foreground">
        Prices are in US dollars. Sales tax or VAT may be added at checkout depending on where you live.
      </p>
    </section>
  );
}
