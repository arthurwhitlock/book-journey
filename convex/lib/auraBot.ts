/**
 * Talking to the Aura bot (aurafocus.life), which reads Discord voice channels
 * and posts BookJourney's queue in their chat.
 *
 * Env (Convex): AURA_BOT_SECRET (same value as BOOKJOURNEY_BOT_SECRET on the
 * Aura site). Optional: AURA_BOT_URL (default https://aurafocus.life). Session
 * links use SITE_URL. Without the secret nothing is asked.
 */
export function botConfig() {
  const secret = process.env.AURA_BOT_SECRET?.trim();
  if (!secret) return null;
  const base = (process.env.AURA_BOT_URL?.trim() || "https://aurafocus.life").replace(/\/+$/, "");
  return { secret, base, site: siteUrl() };
}

export function siteUrl() {
  return (process.env.SITE_URL?.trim() || "https://bookreading.space").replace(/\/+$/, "");
}

export async function callBot(path: string, secret: string, body: unknown): Promise<unknown> {
  const response = await fetch(path, {
    method: "POST",
    headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Aura bot answered ${response.status}`);
  return response.json();
}
