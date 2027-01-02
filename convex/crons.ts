import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "cleanup-expired-sessions",
  { hours: 24 },
  internal.sessions.cleanupExpiredSessions,
);

crons.interval(
  "close-left-open-sessions",
  { minutes: 15 },
  internal.sessions.closeLeftOpenSessions,
);

crons.interval(
  "cleanup-inactive-accounts",
  { hours: 24 },
  internal.users.cleanupInactiveAccounts,
);

crons.interval(
  "cleanup-expired-guest-links",
  { hours: 24 },
  internal.guestLink.cleanupExpiredGuestLinks,
);

crons.interval(
  "discord-book-events",
  { minutes: 15 },
  internal.discordEvents.scan,
);

crons.interval(
  "cleanup-discord-book-events",
  { hours: 24 },
  internal.discordEvents.cleanupInternal,
);

crons.interval(
  "cleanup-reading-days",
  { hours: 24 },
  internal.readingDays.cleanupInternal,
);

export default crons;
