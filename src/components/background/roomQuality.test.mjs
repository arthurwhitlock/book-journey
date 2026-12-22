// Run with `npm test` (Node 22.18 or newer, no packages needed).
import assert from "node:assert/strict";
import test from "node:test";

import {
  chooseStep,
  dprForStep,
  isSoftwareRenderer,
  looksJerky,
  parseMeasured,
  ROOM_STEPS,
  startingStep,
  stepForLevel,
  typicalCost,
} from "./roomQuality.ts";

/** Runs Auto on a pretend computer whose frame time at each step is given. */
function settle(costs, software = false) {
  let state = { step: startingStep(software), ceiling: ROOM_STEPS.length - 1, settled: false, hopeless: false };
  let rounds = 0;
  while (!state.settled) {
    rounds += 1;
    assert.ok(rounds < 10, "Auto must settle");
    state = chooseStep({ ...state, cost: costs[state.step], mayGrow: true });
  }
  return { level: ROOM_STEPS[state.step].level, ...state };
}

test("a strong graphics card gets the full room", () => {
  assert.equal(settle([0.5, 0.8, 1.5, 3]).level, "full");
});

test("a mid graphics card keeps the balanced room", () => {
  assert.equal(settle([1, 2, 7, 16]).level, "balanced");
});

test("a card that only just misses full comes back to balanced and stays", () => {
  const result = settle([0.8, 1.2, 4, 13]);
  assert.equal(result.level, "balanced");
  assert.equal(result.ceiling, 2);
});

test("weak built-in graphics get the light room", () => {
  assert.equal(settle([4, 8, 25, 60]).step, 1);
});

test("built-in graphics keep the light room sharp while it stays above 30 frames a second", () => {
  // Measured on Intel Iris Xe at 1440x900 and 1920x1080, at the pace of a 60 Hz screen and busier.
  assert.equal(settle([12, 16.7, 27, 45]).step, 1);
  assert.equal(settle([21, 31, 40, 70]).step, 1);
  assert.equal(settle([24, 40, 80, 150]).step, 0);
});

test("no graphics card: light, in a smaller picture when needed", () => {
  assert.equal(settle([20, 35, 200, 500], true).step, 0);
  assert.equal(settle([20, 35, 200, 500], true).hopeless, false);
  assert.equal(settle([120, 200, 900, 2000], true).hopeless, true);
});

test("a processor that keeps up can still climb", () => {
  assert.equal(settle([1, 2, 6, 20], true).level, "balanced");
});

test("a coarse clock changes nothing", () => {
  assert.equal(settle([null, null, null, null]).level, "balanced");
  assert.equal(typicalCost([0, 0, 0]), null);
  assert.equal(typicalCost([]), null);
});

test("once settled, Auto only goes down", () => {
  assert.equal(chooseStep({ step: 1, ceiling: 3, cost: 0.5, mayGrow: false }).step, 1);
  assert.equal(chooseStep({ step: 3, ceiling: 3, cost: 20, mayGrow: false }).step, 2);
});

test("the slowest sample is left out", () => {
  assert.equal(typicalCost([4, 4, 40]), 4);
  assert.equal(typicalCost([9]), 9);
});

test("jerky means a slow middle, not one hitch", () => {
  assert.equal(looksJerky([16, 16, 200, 17, 16]), false);
  assert.equal(looksJerky([50, 60, 16, 55, 70]), true);
  assert.equal(looksJerky([]), false);
});

test("canvas pixels per level", () => {
  assert.equal(dprForStep(0, 2), 0.7);
  assert.equal(dprForStep(stepForLevel("light"), 2), 1);
  assert.equal(dprForStep(stepForLevel("balanced"), 1), 1);
  assert.equal(dprForStep(stepForLevel("balanced"), 2), 1.5);
  assert.equal(dprForStep(stepForLevel("full"), 1), 1.5);
  assert.equal(dprForStep(stepForLevel("full"), 3), 2);
});

test("software renderers are known by name", () => {
  assert.ok(isSoftwareRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 16.0.0)), SwiftShader driver)"));
  assert.ok(isSoftwareRenderer("llvmpipe (LLVM 19.1.7, 256 bits)"));
  assert.ok(isSoftwareRenderer("ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)"));
  assert.ok(!isSoftwareRenderer("ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU)"));
  assert.ok(!isSoftwareRenderer("Mesa Intel(R) UHD Graphics 620 (KBL GT2)"));
});

test("a saved measurement counts only for the same setup, for a week", () => {
  const now = 1_000_000_000_000;
  const raw = JSON.stringify({ step: 1, hopeless: false, key: "a", at: now - 1000 });
  assert.deepEqual(parseMeasured(raw, "a", now), { step: 1, hopeless: false });
  assert.equal(parseMeasured(raw, "b", now), null);
  assert.equal(parseMeasured(raw, "a", now + 8 * 24 * 3600 * 1000), null);
  assert.equal(parseMeasured("{broken", "a", now), null);
  assert.equal(parseMeasured("null", "a", now), null);
  assert.equal(parseMeasured(JSON.stringify({ step: 9, key: "a", at: now }), "a", now), null);
  assert.equal(parseMeasured(null, "a", now), null);
});
