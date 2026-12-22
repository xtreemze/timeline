import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { chooseLabelSlot } from "../src/layout/world-label-clearance.ts";

const VIEWPORT = Object.freeze({ width: 410, height: 533 });
const FOOTPRINT = Object.freeze({ width: 120, height: 14 });
const SLOTS = Object.freeze([
  [70, 0],
  [-70, 0],
  [0, -24],
  [0, 24],
]);
const base = {
  footprint: FOOTPRINT,
  slots: SLOTS,
  viewport: VIEWPORT,
  obstacles: [],
  placed: [],
};

test("the preferred slot is used when it is clear", () => {
  const choice = chooseLabelSlot({ ...base, anchor: { x: 200, y: 300 } });
  assert.deepEqual(choice?.slot, [70, 0]);
});

test("a slot that would be clipped by the screen edge is skipped, never shown cut off", () => {
  const choice = chooseLabelSlot({ ...base, anchor: { x: 330, y: 300 } });
  assert.deepEqual(choice?.slot, [-70, 0], "the slot on the right would run off the screen");
  const none = chooseLabelSlot({ ...base, slots: [[70, 0]], anchor: { x: 330, y: 300 } });
  assert.equal(none, null);
});

test("a place name follows the same rule: a clear slot, or hidden", () => {
  const ring = { x: 270, y: 300, r: 40 };
  const name = chooseLabelSlot({ ...base, anchor: { x: 200, y: 300 }, obstacles: [ring] });
  assert.deepEqual(name?.slot, [-70, 0], "a place name dodges a marker or group ring");
  const hidden = chooseLabelSlot({
    ...base,
    slots: [[70, 0]],
    anchor: { x: 200, y: 300 },
    obstacles: [ring],
  });
  assert.equal(hidden, null, "with no clear slot it stays hidden");
  const clipped = chooseLabelSlot({ ...base, slots: [[70, 0]], anchor: { x: 330, y: 300 } });
  assert.equal(clipped, null, "and it is never clipped by the edge");
});

test("an ordinary label never covers a marker or a group ring", () => {
  const ring = { x: 270, y: 300, r: 40 };
  const choice = chooseLabelSlot({ ...base, anchor: { x: 200, y: 300 }, obstacles: [ring] });
  assert.deepEqual(choice?.slot, [-70, 0]);
  const own = chooseLabelSlot({
    ...base,
    anchor: { x: 200, y: 300 },
    obstacles: [{ ...ring, ignore: true }],
  });
  assert.deepEqual(own?.slot, [70, 0], "the label's own marker never blocks it");
});

test("a label does not collide with one already placed", () => {
  const placed = [{ left: 210, right: 330, top: 293, bottom: 307 }];
  const choice = chooseLabelSlot({ ...base, anchor: { x: 200, y: 300 }, placed });
  assert.deepEqual(choice?.slot, [-70, 0]);
});

test("nothing fits: the label stays hidden", () => {
  const choice = chooseLabelSlot({
    ...base,
    anchor: { x: 200, y: 300 },
    obstacles: [{ x: 200, y: 300, r: 400 }],
  });
  assert.equal(choice, null);
});

test("a label keeps a small margin from the screen edge instead of touching it", () => {
  const touching = chooseLabelSlot({
    ...base,
    slots: [[0, 0]],
    anchor: { x: 64, y: 300 },
  });
  assert.equal(touching, null, "60px half-width leaves 4px, less than the margin");
  const clear = chooseLabelSlot({ ...base, slots: [[0, 0]], anchor: { x: 70, y: 300 } });
  assert.ok(clear, "10px from the edge is allowed");
});

test("a label whose marker is on screen never escapes to a slot wholly off the screen", () => {
  const choice = chooseLabelSlot({
    ...base,
    anchor: { x: 30, y: 300 },
    slots: [
      [-100, 0],
      [70, 0],
    ],
    obstacles: [{ x: 100, y: 300, r: 20 }],
  });
  assert.equal(choice, null);
  const away = chooseLabelSlot({ ...base, slots: [[-100, 0]], anchor: { x: -80, y: 300 } });
  assert.equal(away?.box, null, "a marker that is itself off screen keeps its label for later");
});
