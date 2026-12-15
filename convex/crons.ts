import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "cleanup-expired-sessions",
  { hours: 24 },
  internal.sessions.cleanupExpiredSessions,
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

export default crons;
