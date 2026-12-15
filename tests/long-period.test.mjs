import assert from "node:assert/strict";
import test from "node:test";

import { LONG_PERIOD_MS, isLongPeriod } from "../src/application/long-period.ts";

const day = 86_400_000;

test("a range of a year or more is a long period", () => {
  assert.equal(LONG_PERIOD_MS, 365 * day);
  assert.equal(isLongPeriod({ start: 0, end: 365 * day }), true);
  assert.equal(isLongPeriod({ start: 0, end: 3 * 365 * day }), true);
});

test("shorter ranges, points and unresolved ends are not long periods", () => {
  assert.equal(isLongPeriod({ start: 0, end: 364 * day }), false);
  assert.equal(isLongPeriod({ start: 0, end: 0 }), false);
  assert.equal(isLongPeriod({ start: 0, end: null }), false);
  assert.equal(isLongPeriod({ start: Number.NaN, end: 5 * 365 * day }), false);
});

test("reversed bounds are measured by their distance", () => {
  assert.equal(isLongPeriod({ start: 2 * 365 * day, end: 0 }), true);
});
