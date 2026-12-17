"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { userErrorMessage } from "@/lib/errorMessage";

type SkipTurnButtonProps = {
  canSkip: boolean;
  onSkip: () => Promise<void>;
};

export function SkipTurnButton({ canSkip, onSkip }: SkipTurnButtonProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!canSkip) {
    return null;
  }

  async function handleSkip() {
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await onSkip();
    } catch (error) {
      const message = userErrorMessage(error, "Failed to skip turn.");
      setErrorMessage(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          void handleSkip();
        }}
        disabled={isSubmitting}
      >
        {isSubmitting ? "Skipping..." : "Skip my turn"}
      </Button>
      {errorMessage ? <p className="text-xs text-red-500">{errorMessage}</p> : null}
    </div>
  );
}
