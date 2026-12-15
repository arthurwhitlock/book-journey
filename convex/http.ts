import { httpRouter } from "convex/server";

import { auth } from "./auth";
import { discordQueueJoin } from "./discordQueue";
import { discordWebhook } from "./discordWebhook";

const http = httpRouter();

auth.addHttpRoutes(http);
http.route({
  path: "/webhooks/discord",
  method: "POST",
  handler: discordWebhook,
});

// The Aura bot's "Join the queue" button in Discord.
http.route({
  path: "/bot/queue/join",
  method: "POST",
  handler: discordQueueJoin,
});

export default http;
