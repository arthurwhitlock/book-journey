import { canReadNext } from "../../../../convex/lib/turnOrder";

type Seat = {
  userId: string;
  name: string;
  status: "waiting" | "reading" | "done";
  isSkipped?: boolean;
  isAway?: boolean;
};

/**
 * What stands on each card, from a queue in turn order: who reads, who is next, and how many
 * others read before the rest. Those who have read and have no turn left get no card.
 */
export function seatCards<T extends Seat>(queue: readonly T[], viewerUserId?: string | null) {
  let before = 0;
  return queue
    .filter((item) => item.status !== "done")
    .map((item) => {
      const isViewer = item.userId === viewerUserId;
      let status: string;
      if (item.status === "reading") status = isViewer ? "You're reading" : "Reading now";
      else if (!canReadNext(item)) status = "Sitting out";
      else {
        status =
          before === 0 ? (isViewer ? "You're next" : "Next") : `After ${before} ${before === 1 ? "other" : "others"}`;
        before += 1;
      }
      return { item, status, isReading: item.status === "reading" };
    });
}
