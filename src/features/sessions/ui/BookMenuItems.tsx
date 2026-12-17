import { BookOpen, BookPlus } from "lucide-react";
import Link from "next/link";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { buildSoloReadPathFromSessionId } from "@/features/sessions/lib/inviteLinks";

/** What you can do with a session's book, the same as on its cover in the shelf view. */
export function BookMenuItems({
  sessionId,
  onNewSession,
}: {
  sessionId: string;
  onNewSession: () => void;
}) {
  return (
    <>
      <DropdownMenuItem onSelect={onNewSession}>
        <BookPlus className="size-4" aria-hidden="true" />
        New session with this book
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <Link href={buildSoloReadPathFromSessionId(sessionId)}>
          <BookOpen className="size-4" aria-hidden="true" />
          Read by myself
        </Link>
      </DropdownMenuItem>
    </>
  );
}
