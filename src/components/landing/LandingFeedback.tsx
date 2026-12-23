"use client";

import { useMutation } from "convex/react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "../../../convex/_generated/api";

export function LandingFeedback() {
  const submitFeedback = useMutation(api.feedback.submitFeedback);

  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim() || message.trim().length < 4) return;
    setIsSubmitting(true);
    setError(null);
    try {
      await submitFeedback({
        message: message.trim(),
        name: name.trim() || undefined,
      });
      setSubmitted(true);
      setMessage("");
      setName("");
    } catch {
      setError("Your message wasn't sent. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="feedback-title" className="mt-16 sm:mt-24">
      <Card className="grid gap-6 bg-card/95 p-6 sm:p-10 md:grid-cols-[1fr_1.4fr] md:gap-12">
        <div>
          <h2 id="feedback-title" className="font-display text-3xl font-medium tracking-tight">
            Tell us what&apos;s missing
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            A bug, an idea, or something you&apos;d like to see here.
          </p>
        </div>

        {submitted ? (
          <div role="status" className="flex flex-col items-start justify-center gap-3">
            <p className="text-base font-medium text-foreground">Your message is sent. Thank you.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setSubmitted(false)}>
              Send another
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            <Textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              aria-label="Your feedback"
              placeholder="Your feedback"
              rows={4}
              maxLength={2000}
              className="resize-none"
              disabled={isSubmitting}
            />
            <div className="flex items-center gap-2">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="Your name (optional)"
                placeholder="Your name (optional)"
                maxLength={80}
                className="flex-1"
                disabled={isSubmitting}
              />
              <Button type="submit" disabled={isSubmitting || message.trim().length < 4} className="shrink-0">
                {isSubmitting ? "Sending..." : "Send"}
              </Button>
            </div>
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </form>
        )}
      </Card>
    </section>
  );
}
