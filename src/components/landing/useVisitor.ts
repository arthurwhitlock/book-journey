"use client";

import { useConvexAuth, useQuery } from "convex/react";

import { useCardName } from "@/components/table/useCardName";
import { api } from "../../../convex/_generated/api";

/** Who is looking at the page: someone signed in, with their own name, or a visitor who can write one on a card. */
export function useVisitor() {
  const { isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.getCurrentUser, isAuthenticated ? {} : "skip");
  const [written, write] = useCardName();
  const ownName = me ? me.displayName?.trim() || me.name : "";
  return { isSignedIn: isAuthenticated, name: isAuthenticated ? ownName : written, write };
}
