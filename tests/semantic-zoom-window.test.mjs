import assert from "node:assert/strict";
import { test } from "vite-plus/test";

import { semanticZoomWindow } from "../src/application/semantic-zoom-window.ts";

const DAY = 86_400_000;
const targets = {
  all: { start: 0, end: 4000 * DAY },
  context: { start: 1500 * DAY, end: 1600 * DAY },
  isolated: { start: 1540 * DAY, end: 1550 * DAY },
};

test("zooming in keeps the window centred on the current focus, not the story's first event", () => {
  const center = 3000 * DAY;
  for (const value of [10, 30, 50, 70, 100]) {
    const next = semanticZoomWindow(value, targets, center);
    assert.equal((next.start + next.end) / 2, center, `value ${value} moved the focus`);
  }
});

test("span shrinks monotonically as the slider moves toward isolation", () => {
  const center = 3000 * DAY;
  let previous = Infinity;
  for (const value of [1, 10, 25, 50, 75, 100]) {
    const next = semanticZoomWindow(value, targets, center);
    const span = next.end - next.start;
    assert.ok(span < previous, `span at ${value} must be smaller than before`);
    previous = span;
  }
});

test("whole-context value covers the whole context without moving off the current focus", () => {
  const centre = 3000 * DAY;
  const next = semanticZoomWindow(0, targets, centre);
  assert.equal((next.start + next.end) / 2, centre, "the focus must stay at the centre");
  assert.ok(next.start <= targets.all.start && next.end >= targets.all.end, "whole context stays visible");
});

test("whole-context value is exactly the whole context when the focus is already central", () => {
  const centre = (targets.all.start + targets.all.end) / 2;
  assert.deepEqual(semanticZoomWindow(0, targets, centre), targets.all);
});
