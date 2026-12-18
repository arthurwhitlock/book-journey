import "server-only";

import { ConvexHttpClient } from "convex/browser";
import { cache } from "react";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

// The page and its metadata both ask for the same session while one request is
// rendered. `cache` sends that question to the server once per request.
export const resolveSessionInvitePublic = cache(async (inviteCode: string) => {
  return convex.query(api.sessions.resolveSessionInvitePublic, {
    inviteCode,
  });
});

export const getSessionMetadataPublic = cache(async (sessionId: string) => {
  return convex.query(api.sessions.getSessionMetadataPublic, {
    sessionId: sessionId as Id<"sessions">,
  });
});
