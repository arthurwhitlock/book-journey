"use client";

import { useMutation } from "convex/react";
import Link from "next/link";
import { type FormEvent, useState } from "react";

import styles from "@/components/table/table.module.css";
import { cn } from "@/lib/utils";
import { api } from "../../../convex/_generated/api";
import { Logo } from "./HomeTopBar";

const LINKS = [
  { href: "/pricing", label: "Pricing" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/refunds", label: "Refund Policy" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/books", label: "Free books" },
  { href: "/read", label: "Reader" },
];

export function HomeFooter() {
  return (
    <footer className={styles.foot}>
      <div className={cn(styles.wrap, styles.footGrid)}>
        <div>
          <Logo />
          <ul>
            {LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={styles.link}>
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <a
                href="https://github.com/quetrea/book-journey"
                target="_blank"
                rel="noopener noreferrer"
                className={styles.link}
              >
                GitHub
              </a>
            </li>
          </ul>
        </div>
        <LeaveNote />
      </div>
    </footer>
  );
}

function LeaveNote() {
  const submitFeedback = useMutation(api.feedback.submitFeedback);
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [state, setState] = useState<"writing" | "sending" | "sent" | "failed">("writing");
  const sending = state === "sending";

  async function send(event: FormEvent) {
    event.preventDefault();
    if (sending || message.trim().length < 4) return;
    setState("sending");
    try {
      await submitFeedback({ message: message.trim(), name: name.trim() || undefined });
      setMessage("");
      setName("");
      setState("sent");
    } catch {
      setState("failed");
    }
  }

  if (state === "sent") {
    return (
      <div role="status">
        <h3>Your note is in. Thank you.</h3>
        <button type="button" className={cn(styles.btn, styles.lineBtn, "mt-4")} onClick={() => setState("writing")}>
          Leave another
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void send(event)}>
      <h3>Leave a note</h3>
      <div className={styles.note}>
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          aria-label="Your note"
          placeholder="Something broken, missing or good"
          maxLength={2000}
          disabled={sending}
        />
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-label="Your name (optional)"
          placeholder="Your name (optional)"
          maxLength={80}
          disabled={sending}
        />
        <button
          type="submit"
          className={cn(styles.btn, styles.lineBtn)}
          disabled={sending || message.trim().length < 4}
        >
          {sending ? "Sending…" : "Send"}
        </button>
      </div>
      {state === "failed" ? (
        <p role="alert" className={styles.problem}>
          Your note wasn’t sent. Try again.
        </p>
      ) : null}
    </form>
  );
}
