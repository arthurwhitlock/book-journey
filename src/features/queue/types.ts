export type QueueItem = {
  queueItemId: string;
  userId: string;
  name: string;
  image?: string;
  position: number;
  status: "waiting" | "reading" | "done";
  isSkipped?: boolean;
  /** Left the voice channel: hidden and skipped, but their record is kept. */
  isAway?: boolean;
  skipReason?: string;
  joinedAt: number;
  /** Where they joined: the site, the Discord button, or (older entries) the host's voice channel. */
  joinedVia?: "website" | "discord" | "voice" | null;
  /** Sessions of this reading group in a row they read in, counting this one once they read. */
  streak?: number;
  /** Streak protection: missed sessions their streak can still survive. */
  streakShields?: number;
  /** A Book Journey Plus member. */
  plus?: boolean;
};
