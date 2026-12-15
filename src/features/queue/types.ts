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
};
