// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import { inTurnOrder, nextInTurn } from "../../../../convex/lib/turnOrder.ts";

const item = (name, position, status = "waiting", extra = {}) => ({ name, position, status, ...extra });
const names = (queue) => inTurnOrder(queue).map(({ name }) => name).join(" ");

test("whoever reads now is first, wherever their row is stored", () => {
  assert.equal(names([item("Cem", 0), item("Dee", 1), item("Ana", 2, "reading"), item("Bo", 3)]), "Ana Cem Dee Bo");
});

test("the turn goes to the top of the list, not to the row under the reader", () => {
  assert.equal(nextInTurn([item("Cem", 0), item("Dee", 1), item("Ana", 2, "reading"), item("Bo", 3)]).name, "Cem");
});

test("people who are away or sit out are passed over and keep their place", () => {
  const queue = [
    item("Ana", 0, "reading"),
    item("Bo", 1, "waiting", { awaySince: 5 }),
    item("Cem", 2, "waiting", { isSkipped: true }),
    item("Dee", 3, "waiting", { isAway: true }),
    item("Eva", 4),
  ];
  assert.equal(nextInTurn(queue).name, "Eva");
  assert.equal(names(queue), "Ana Bo Cem Dee Eva");
});

test("people who are done come last, and nobody is next when nobody can read", () => {
  const queue = [item("Ana", 0, "done"), item("Bo", 1, "reading"), item("Cem", 2, "waiting", { isSkipped: true })];
  assert.equal(names(queue), "Bo Cem Ana");
  assert.equal(nextInTurn(queue), null);
});
