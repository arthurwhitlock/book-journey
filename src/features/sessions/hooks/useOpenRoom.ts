"use client";

import { useAction, useConvex, useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

import { useGuestAccount } from "@/features/auth/hooks/useGuestAccount";
import { gutenbergCover } from "@/features/freeBooks/gutendex";
import { buildSessionPathFromSessionId } from "@/features/sessions/lib/inviteLinks";
import { leaveForRoom } from "@/features/sessions/lib/justOpened";
import { openRoom, type RoomPlan } from "@/features/sessions/lib/openRoom";
import { userErrorMessage } from "@/lib/errorMessage";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** One press from the home page to a room with the book in it. */
export function useOpenRoom() {
  const router = useRouter();
  const convex = useConvex();
  const becomeGuest = useGuestAccount();
  const addFreeBook = useAction(api.freeBooksAction.addFreeBookServer);
  const createRoom = useMutation(api.rooms.createRoomServer);
  const createSession = useMutation(api.sessions.createSessionServer);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = useCallback(
    async (plan: RoomPlan, name: string) => {
      setOpening(true);
      setError(null);
      try {
        await becomeGuest(name);
        const { sessionId, bookId } = await openRoom<Id<"rooms">, Id<"sessions">>(plan, {
          addFreeBook: ({ gutenbergId, title, authorName }) =>
            addFreeBook({ gutenbergId, title, authorName, coverUrl: gutenbergCover(gutenbergId) }),
          listRooms: () => convex.query(api.rooms.listMyRoomsServer, {}),
          createRoom: (roomName) => createRoom({ name: roomName }),
          createSession: ({ gutenbergId, ...session }) =>
            createSession({ ...session, bookCoverUrl: gutenbergId ? gutenbergCover(gutenbergId) : undefined }),
        });
        leaveForRoom(sessionId, { bookId, passcode: plan.access === "passcode" ? plan.passcode : undefined });
        // It stays "opening" until the room takes this page's place.
        router.push(buildSessionPathFromSessionId(sessionId));
      } catch (cause) {
        setError(userErrorMessage(cause, "The room couldn't be opened just now. Try again in a moment."));
        setOpening(false);
      }
    },
    [addFreeBook, becomeGuest, convex, createRoom, createSession, router],
  );

  return { open, opening, error };
}
