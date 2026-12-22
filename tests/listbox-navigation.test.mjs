import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import {
  clampIndex,
  firstEnabledIndex,
  lastEnabledIndex,
  moveActiveIndex,
  wheelStep,
  wrapIndex,
} from "../site/components/reusable/listbox-navigation.ts";

const rows = (...flags) => flags.map((disabled) => ({ disabled }));

test("wrap and clamp handle empty lists and negative indexes", () => {
  assert.equal(wrapIndex(-1, 4), 3);
  assert.equal(wrapIndex(4, 4), 0);
  assert.equal(wrapIndex(2, 0), 0);
  assert.equal(clampIndex(-3, 4), 0);
  assert.equal(clampIndex(9, 4), 3);
  assert.equal(clampIndex(1, 0), 0);
});

test("moving skips disabled options and wraps in both directions", () => {
  const options = rows(false, true, false);
  assert.equal(moveActiveIndex(options, 0, 1), 2);
  assert.equal(moveActiveIndex(options, 2, 1), 0);
  assert.equal(moveActiveIndex(options, 0, -1), 2);
});

test("moving with nothing enabled keeps the active index", () => {
  assert.equal(moveActiveIndex(rows(true, true), 1, 1), 1);
  assert.equal(moveActiveIndex([], 0, 1), 0);
});

test("home and end pick the first and last enabled option", () => {
  const options = rows(true, false, false, true);
  assert.equal(firstEnabledIndex(options), 1);
  assert.equal(lastEnabledIndex(options), 2);
  assert.equal(firstEnabledIndex(rows(true)), 0);
  assert.equal(lastEnabledIndex(rows(true)), 0);
});

test("wheel steps ignore zoom and horizontal gestures and throttle bursts", () => {
  const base = { deltaX: 0, deltaY: 40, ctrlKey: false, timeStamp: 1000 };
  assert.deepEqual(wheelStep({ ...base, ctrlKey: true }, 0), { handled: false });
  assert.deepEqual(wheelStep({ ...base, deltaX: 40 }, 0), { handled: false });
  assert.deepEqual(wheelStep({ ...base, deltaY: 0 }, 0), { handled: false });
  assert.deepEqual(wheelStep(base, 0), { handled: true, step: 1, stepAt: 1000 });
  assert.deepEqual(wheelStep({ ...base, deltaY: -40, timeStamp: 1010 }, 1000), {
    handled: true,
    step: 0,
    stepAt: 1000,
  });
  assert.deepEqual(wheelStep({ ...base, deltaY: -40, timeStamp: 1100 }, 1000), {
    handled: true,
    step: -1,
    stepAt: 1100,
  });
});
