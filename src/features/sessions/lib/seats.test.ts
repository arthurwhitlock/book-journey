import { expect, test } from "vitest";

import { seatCards } from "./seats";

type Seat = Parameters<typeof seatCards>[0][number];

const seat = (userId: string, status: Seat["status"] = "waiting", more: Partial<Seat> = {}): Seat => ({
  userId,
  name: userId,
  status,
  ...more,
});
const said = (queue: Seat[], viewer?: string) =>
  seatCards(queue, viewer).map(({ item, status }) => `${item.userId}: ${status}`);

test("cards say who reads, who is next and how many come first", () => {
  expect(said([seat("ada", "reading"), seat("bo"), seat("cy"), seat("di")])).toEqual([
    "ada: Reading now",
    "bo: Next",
    "cy: After 1 other",
    "di: After 2 others",
  ]);
});

test("the viewer's own card speaks to them", () => {
  expect(said([seat("ada", "reading"), seat("bo")], "ada")).toEqual(["ada: You're reading", "bo: Next"]);
  expect(said([seat("ada", "reading"), seat("bo")], "bo")).toEqual(["ada: Reading now", "bo: You're next"]);
});

test("someone sitting out keeps a card but no place in the count", () => {
  expect(said([seat("ada", "reading"), seat("bo", "waiting", { isSkipped: true }), seat("cy"), seat("di")])).toEqual([
    "ada: Reading now",
    "bo: Sitting out",
    "cy: Next",
    "di: After 1 other",
  ]);
});

test("those who are done have no card", () => {
  expect(said([seat("ada", "done"), seat("bo")])).toEqual(["bo: Next"]);
});
