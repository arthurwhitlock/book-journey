"use client";

import { ConvexAuthProvider } from "@convex-dev/auth/react";
import type { ReactNode } from "react";

import { convex } from "@/features/db/convexClient";
import { AuthSessionGuard } from "@/features/auth/ui/AuthSessionGuard";
import { PlusRoomSync } from "@/features/plus/ui/PlusRoomSync";

type ConvexClientProviderProps = {
  children: ReactNode;
};

export function ConvexClientProvider({ children }: ConvexClientProviderProps) {
  return (
    <ConvexAuthProvider client={convex}>
      <PlusRoomSync />
      <AuthSessionGuard>{children}</AuthSessionGuard>
    </ConvexAuthProvider>
  );
}
