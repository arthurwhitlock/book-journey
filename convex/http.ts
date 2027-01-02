import { httpRouter } from "convex/server";

import { auraShelf } from "./auraShelf";
import { auth } from "./auth";
import { discordQueueBuried } from "./discordBoard";
import { discordQueueHost } from "./discordHost";
import { discordQueueJoin, discordQueueLeave, discordQueueSkip, discordQueueSkipCycles } from "./discordQueue";
import { discordWebhook } from "./discordWebhook";
import { revenueCatWebhook } from "./plus";
import { auraPages } from "./readingDays";

const http = httpRouter();

auth.addHttpRoutes(http);
http.route({
  path: "/webhooks/discord",
  method: "POST",
  handler: discordWebhook,
});

// RevenueCat's webhook for Book Journey Plus.
http.route({
  path: "/webhooks/revenuecat",
  method: "POST",
  handler: revenueCatWebhook,
});

// The Aura bot's "Join the queue" button in Discord.
http.route({
  path: "/bot/queue/join",
  method: "POST",
  handler: discordQueueJoin,
});
// Its "Leave the queue" button.
http.route({
  path: "/bot/queue/leave",
  method: "POST",
  handler: discordQueueLeave,
});
// Its "Skip me" button: the current reader passes their own turn on.
http.route({
  path: "/bot/queue/skip",
  method: "POST",
  handler: discordQueueSkip,
});
// Its "Skip next cycles" button: passes over the presser's upcoming turns too.
http.route({
  path: "/bot/queue/skip-cycles",
  method: "POST",
  handler: discordQueueSkipCycles,
});
// Its Host controls, which only the session's host can use.
http.route({
  path: "/bot/queue/host",
  method: "POST",
  handler: discordQueueHost,
});
// The chat has buried its queue message: bring it back to the bottom now.
http.route({
  path: "/bot/queue/buried",
  method: "POST",
  handler: discordQueueBuried,
});

// A person's books, for a to-do in the Aura app.
http.route({
  path: "/aura/shelf",
  method: "POST",
  handler: auraShelf,
});

// How many pages they read of them, which fills in that to-do.
http.route({
  path: "/aura/pages",
  method: "POST",
  handler: auraPages,
});

export default http;
