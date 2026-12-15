import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { laneStackOrder } from "../src/application/lane-stacking.ts";

test("cards nearer the rail stack above cards and cluster tiles farther out", () => {
  assert.ok(laneStackOrder(0) > laneStackOrder(1));
  assert.ok(laneStackOrder(1) > laneStackOrder(2));
});

test("stack order stays positive and ordered however many lanes a view uses", () => {
  assert.ok(laneStackOrder(500) >= 1);
  assert.ok(laneStackOrder(40) > laneStackOrder(41));
  assert.equal(laneStackOrder(-3), laneStackOrder(0));
  assert.equal(laneStackOrder(Number.NaN), laneStackOrder(0));
});
