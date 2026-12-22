/** Where a streak stands, as convex/lib/streaks.ts sends it. */
export type StreakStanding = {
  count: number;
  lost: number;
  best: number;
  shields: number;
  maxShields: number;
  missed: number;
  toNextShield: number | null;
};

/** The same, just after a session of the group ended. */
export type StreakAfterSession = StreakStanding & {
  read: boolean;
  shieldsUsed: number;
  shieldEarned: boolean;
  newBest: boolean;
  endedStreak: number;
};

function sessions(n: number) {
  return `${n} ${n === 1 ? "session" : "sessions"}`;
}

export function streakHeadline({ count, lost }: StreakStanding): string {
  if (count >= 2) return `${sessions(count)} in a row`;
  if (count === 1) return "1 session so far";
  return lost >= 2 ? `Your streak of ${sessions(lost)} ended` : "No streak right now";
}

/** What reading in the next sessions does for them. */
function nextStep({ count, missed, shields, maxShields, toNextShield }: StreakStanding): string {
  if (count === 0) return "Read a turn in the next session to start again.";
  if (missed > 0 && shields === 0) return "Read a turn in the next session to keep your streak.";
  if (count === 1) return "Read a turn in the next session too and your streak begins.";
  if (toNextShield === null) return `You hold ${maxShields} shields, the most you can have.`;
  return `Read in ${toNextShield} more ${toNextShield === 1 ? "session" : "sessions in a row"} to earn a shield.`;
}

/** Shields are covering sessions they missed, so the streak still stands. */
function covered({ count, missed }: StreakStanding): string | null {
  if (count === 0 || missed === 0) return null;
  return missed === 1
    ? "A shield is covering the session you missed."
    : `${missed} shields are covering the ${sessions(missed)} you missed.`;
}

/** The lines under a streak on the dashboard. */
export function streakLines(streak: StreakStanding): string[] {
  return [covered(streak), nextStep(streak)].filter((line) => line !== null);
}

/** The note a reader sees when a session ends: a headline and the lines under it. */
export function afterSessionText(after: StreakAfterSession): { title: string; lines: string[] } {
  if (!after.read) {
    return {
      title: after.count > 0 ? `Your streak still stands: ${streakHeadline(after)}` : streakHeadline(after),
      lines: ["You didn't read a turn this time.", ...streakLines(after)],
    };
  }
  const lines: string[] = [];
  if (after.shieldsUsed > 0) {
    lines.push(
      after.shieldsUsed === 1
        ? "A shield covered the session you missed, so your streak kept going."
        : `${after.shieldsUsed} shields covered the ${sessions(after.shieldsUsed)} you missed, so your streak kept going.`,
    );
  }
  if (after.endedStreak >= 2) {
    lines.push(`Your earlier streak of ${sessions(after.endedStreak)} ended after sessions you missed.`);
  }
  if (after.shieldEarned) lines.push("You earned a streak shield. It covers one session you miss.");
  lines.push(nextStep(after));
  return {
    title: after.newBest && after.count >= 2 ? `${streakHeadline(after)}, your best yet` : streakHeadline(after),
    lines,
  };
}
