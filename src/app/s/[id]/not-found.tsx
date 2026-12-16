import { SearchX } from "lucide-react";

import { SessionStatePage } from "@/features/sessions/ui/SessionStatePage";

export default function SessionNotFound() {
  return (
    <SessionStatePage
      icon={<SearchX />}
      tone="warning"
      eyebrow="Session not found"
      title="This session isn't here"
      description="It may have been deleted, or the link is missing a part. Ask the host for a fresh link, or start your own session."
      actions={[
        { label: "Go to dashboard", href: "/dashboard", primary: true },
        { label: "Home", href: "/" },
      ]}
    />
  );
}
