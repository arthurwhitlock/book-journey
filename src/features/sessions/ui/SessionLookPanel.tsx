"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { Palette } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { BACKGROUND_THEMES } from "@/components/background/themes";
import { useBackgroundTheme } from "@/components/background/BackgroundProvider";
import { PanelSection } from "@/components/ui/panel-section";
import { userErrorMessage } from "@/lib/errorMessage";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/**
 * Shows the room the session's Plus host picked to everyone on the session
 * page, over their own choice, and gives it back when they leave the page.
 */
export function SessionLookSync({ themeId }: { themeId: string | null }) {
  const { setSessionThemeId } = useBackgroundTheme();
  useEffect(() => {
    setSessionThemeId(themeId);
  }, [themeId, setSessionThemeId]);
  useEffect(() => () => setSessionThemeId(null), [setSessionThemeId]);
  return null;
}

/**
 * For the host: the room everyone in this session sees, which also colors its
 * Discord message. A Book Journey Plus feature; without Plus it links to /plus.
 */
export function SessionLookPanel({ sessionId, themeId }: { sessionId: Id<"sessions">; themeId: string | null }) {
  const { isAuthenticated } = useConvexAuth();
  const plus = useQuery(api.plus.getMyPlus, isAuthenticated ? {} : "skip");
  const setLook = useMutation(api.sessions.setSessionLookServer);
  const [saving, setSaving] = useState<string | null>(null);

  async function pick(next: string | null) {
    setSaving(next ?? "none");
    try {
      await setLook({ sessionId, themeId: next });
    } catch (error) {
      toast.error(userErrorMessage(error, "Couldn't change the room."));
    } finally {
      setSaving(null);
    }
  }

  return (
    <PanelSection className="space-y-2 text-sm">
      <div className="flex items-center gap-2">
        <Palette className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <p className="font-medium">
          Session look <span className="text-xs font-normal text-muted-foreground">✦ Plus</span>
        </p>
      </div>
      {plus?.active ? (
        <>
          <p className="text-xs leading-snug text-muted-foreground">
            Everyone here sees the room you pick, and the Discord message takes its color.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {BACKGROUND_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                disabled={saving !== null}
                onClick={() => void pick(theme.id === themeId ? null : theme.id)}
                aria-pressed={theme.id === themeId}
                className={cn(
                  "flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                  theme.id === themeId ? "border-primary bg-primary/10 text-foreground" : "border-border hover:bg-muted",
                )}
              >
                <span className="size-2.5 rounded-full" style={{ backgroundColor: theme.orb1 }} aria-hidden />
                {theme.name}
              </button>
            ))}
          </div>
          {themeId ? (
            <p className="text-xs text-muted-foreground">Press the picked room again to go back to everyone&apos;s own.</p>
          ) : null}
        </>
      ) : (
        <p className="text-xs leading-snug text-muted-foreground">
          With Book Journey Plus you can pick the room everyone in your session sees and color its Discord message.{" "}
          <Link href="/plus" className="font-medium text-foreground underline underline-offset-2">
            See Plus
          </Link>
        </p>
      )}
    </PanelSection>
  );
}
