"use client";

import { useMutation, useQuery } from "convex/react";
import { Headphones, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { PanelSection } from "@/components/ui/panel-section";
import { getInitials } from "@/lib/formatters";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { userErrorMessage } from "@/lib/errorMessage";

const STATUS_TEXT: Record<string, string> = {
  looking: "Looking at your Discord voice channel…",
  not_in_voice: "You weren't in a Discord voice channel with the Aura bot. Join one, then add them.",
  unavailable: "The Aura bot couldn't see voice channels just now. Try again in a minute.",
};

/**
 * For hosts who signed in with Discord: the Aura bot adds the people in their
 * voice channel to the queue when the session starts. This shows how that went,
 * who still has to sign in, and lets the host ask again.
 */
export function VoiceRoomPanel({ sessionId }: { sessionId: Id<"sessions"> }) {
  const voice = useQuery(api.voiceRoom.getVoiceRoomServer, { sessionId });
  const refresh = useMutation(api.voiceRoom.refreshVoiceRoomServer);
  const ensureBoard = useMutation(api.discordBoard.ensureBoardServer);
  const [isAsking, setIsAsking] = useState(false);

  // When the host is in a Discord voice channel, the bot posts the live queue
  // there on its own. Asked on opening the page and each minute until it's up.
  const needsBoard = Boolean(voice?.hostHasDiscord && !voice.boardPosted);
  useEffect(() => {
    if (!needsBoard) return;
    const ask = () => {
      ensureBoard({ sessionId }).catch(() => undefined);
    };
    ask();
    const timer = window.setInterval(ask, 60_000);
    return () => window.clearInterval(timer);
  }, [needsBoard, ensureBoard, sessionId]);

  if (!voice?.hostHasDiscord) return null;

  const status = voice.status;
  const summary =
    status?.status === "added"
      ? `Added ${status.added} from your voice channel${status.notOnBookJourney ? `, ${status.notOnBookJourney} not on BookJourney yet` : ""}.`
      : status
        ? STATUS_TEXT[status.status]
        : "Add the people in your Discord voice channel to the queue.";

  return (
    <PanelSection className="text-sm">
      <div className="flex items-center gap-2.5">
        <Headphones className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs leading-snug text-muted-foreground">{summary}</p>
          {voice.guests.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                They join the queue once they sign in with Discord and open this session:
              </p>
              <ul className="flex flex-wrap gap-2">
                {voice.guests.map((guest, index) => (
                  <li key={`${guest.name}-${index}`} className="flex items-center gap-1.5 rounded-full bg-background/70 py-0.5 pl-0.5 pr-2.5">
                    <Avatar className="size-5">
                      {guest.avatarUrl ? <AvatarImage src={guest.avatarUrl} alt="" /> : null}
                      <AvatarFallback className="text-[10px]">{getInitials(guest.name)}</AvatarFallback>
                    </Avatar>
                    <span className="text-xs">{guest.name}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 shrink-0 px-2 text-xs"
          disabled={isAsking || status?.status === "looking"}
          onClick={async () => {
            setIsAsking(true);
            try {
              await refresh({ sessionId });
            } catch (error) {
              toast.error(userErrorMessage(error, "Couldn't ask the Aura bot."));
            } finally {
              setIsAsking(false);
            }
          }}
        >
          <RefreshCw className="mr-1 size-3" aria-hidden />
          Add from voice
        </Button>
      </div>
    </PanelSection>
  );
}
