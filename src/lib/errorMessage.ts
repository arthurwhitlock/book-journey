import { ConvexError } from "convex/values";

/**
 * Text for a toast or a form when a call fails. Messages the server meant for
 * people (ConvexError) are shown as they are; a crash in production only says
 * "[CONVEX ...] [Request ID ...] Server Error", so that becomes the fallback.
 */
export function userErrorMessage(error: unknown, fallback: string) {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (typeof data === "string" && data.trim()) return data;
    if (data && typeof data === "object" && "message" in data && typeof data.message === "string") {
      return data.message;
    }
    return fallback;
  }
  if (error instanceof Error && error.message) {
    const message = error.message;
    if (!message.includes("[CONVEX") && !message.includes("[Request ID")) return message;
    // In development the server's own words are still in there.
    const uncaught = message.match(/Uncaught (?:Convex)?Error: ([^\n]+)/);
    if (uncaught?.[1] && !uncaught[1].includes("Server Error")) return uncaught[1].trim();
  }
  return fallback;
}
