"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";

import { SessionStatePage } from "@/features/sessions/ui/SessionStatePage";

export default function SessionError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <SessionStatePage
      icon={<TriangleAlert />}
      tone="danger"
      eyebrow="Something went wrong"
      title="The session couldn't open"
      description="This is usually a dropped connection. Try again, and if it keeps happening, go back to the dashboard and open the session from there."
      actions={[
        { label: "Try again", onClick: reset, primary: true },
        { label: "Go to dashboard", href: "/dashboard" },
      ]}
    />
  );
}
